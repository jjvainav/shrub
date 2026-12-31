const { execFile, execFileSync } = require("child_process");
const { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("fs");
const { createServer } = require("http");
const { tmpdir } = require("os");
const { join } = require("path");
const { promisify } = require("util");

const lerna = "./node_modules/.bin/lerna";
const npmRegistry = "https://registry.npmjs.org";
// Yarn's own file, so that it can be run with another Node.js than the one on the PATH
const yarn = process.env.npm_execpath;
const run = promisify(execFile);

function pack(directory) {
    const packages = JSON.parse(execFileSync(lerna, ["ls", "--toposort", "--json"], { encoding: "utf8", stdio: "pipe" }));

    return packages.map(({ name, location }) => {
        const manifest = JSON.parse(readFileSync(join(location, "package.json"), "utf8"));

        if (!existsSync(join(location, manifest.main))) {
            throw new Error(`${name} has no ${manifest.main} to publish. Build the packages first.`);
        }

        const output = execFileSync("npm", ["pack", "--json", "--pack-destination", directory], { cwd: location, encoding: "utf8", stdio: "pipe" });
        // npm 12 gives an object by name, and earlier versions give a list
        const [{ filename, integrity }] = Object.values(JSON.parse(output));
        return { name, manifest, filename, integrity };
    });
}

// Answers for the packed packages, and sends every other request on to npm
async function startRegistry(packed, directory) {
    const server = createServer((request, response) => {
        const path = decodeURIComponent(request.url.slice(1));
        const tarball = packed.find(({ filename }) => path === `-/${filename}`);
        const found = packed.find(({ name }) => path === name);

        if (tarball) {
            createReadStream(join(directory, tarball.filename)).pipe(response);
        }
        else if (found) {
            const { name, manifest, filename, integrity } = found;
            const dist = { tarball: `${url}-/${filename}`, integrity };

            response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
                name,
                "dist-tags": { latest: manifest.version },
                versions: { [manifest.version]: { ...manifest, dist } }
            }));
        }
        else {
            response.writeHead(302, { Location: npmRegistry + request.url }).end();
        }
    });

    await new Promise(done => server.listen(0, "127.0.0.1", done));
    const url = `http://127.0.0.1:${server.address().port}/`;

    return {
        url,
        stop() {
            server.closeAllConnections();
            server.close();
        }
    };
}

// The oldest version a range allows, such as 20.19.0 for "^20.19.0 || >=22.12.0"
function getOldestVersion(name, range) {
    const versions = range.split("||").map(part => {
        const match = /^\s*(?:>=|\^)\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?\s*$/.exec(part);

        if (!match) {
            throw new Error(`${name} names "${range}" as its Node.js versions, and this check can only read ">=" and "^".`);
        }

        return match.slice(1).map(number => Number(number ?? 0));
    });

    const [oldest] = versions.sort(([major, minor, patch], [otherMajor, otherMinor, otherPatch]) => major - otherMajor || minor - otherMinor || patch - otherPatch);
    return oldest.join(".");
}

async function downloadNode(version, directory) {
    const release = `node-v${version}-${process.platform}-${process.arch}`;
    const archive = join(directory, `${release}.tar.gz`);

    await run("curl", ["--fail", "--silent", "--show-error", "--location", "--retry", "3", "--output", archive, `https://nodejs.org/dist/v${version}/${release}.tar.gz`]);
    await run("tar", ["-xzf", archive, "-C", directory]);

    return join(directory, release, "bin", "node");
}

// Returns what went wrong, or nothing when the package can be installed and loaded
async function installAndLoad({ name, manifest }, node, registry, directory) {
    const project = mkdtempSync(join(directory, "project-"));
    writeFileSync(join(project, "package.json"), JSON.stringify({ private: true }));

    try {
        // The settings of whoever runs this could turn off Yarn's check of the Node.js version
        await run(node, [yarn, "add", `${name}@${manifest.version}`, "--no-default-rc", "--non-interactive", "--registry", registry, "--cache-folder", join(directory, "cache")], { cwd: project });
    }
    catch (error) {
        return { failed: "installed", output: error.stdout + error.stderr };
    }

    try {
        const load = "if (!Object.keys(require(process.argv[1])).length) { throw new Error(process.argv[1] + ' exports nothing'); }";
        await run(node, ["-e", load, name], { cwd: project, timeout: 60000 });
    }
    catch (error) {
        return { failed: "loaded", output: error.stderr || error.message };
    }
}

async function check() {
    if (!yarn) {
        throw new Error("Run this check with Yarn: yarn check:oldest-node");
    }

    const directory = mkdtempSync(join(tmpdir(), "shrub-oldest-node-"));

    try {
        const packed = pack(directory);
        const named = packed
            .filter(({ manifest }) => manifest.engines?.node)
            .map(item => ({ ...item, oldest: getOldestVersion(item.name, item.manifest.engines.node) }));
        const nodes = new Map();

        for (const version of new Set(named.map(({ oldest }) => oldest))) {
            nodes.set(version, await downloadNode(version, directory));
        }

        const registry = await startRegistry(packed, directory);

        try {
            for (const item of named) {
                const problem = await installAndLoad(item, nodes.get(item.oldest), registry.url, directory);

                if (problem) {
                    console.log(`::error::${item.name} can't be ${problem.failed} on Node.js ${item.oldest}\n${problem.output}`);
                    process.exitCode = 1;
                }
                else {
                    console.log(`${item.name} can be installed and loaded on Node.js ${item.oldest}`);
                }
            }
        }
        finally {
            registry.stop();
        }
    }
    finally {
        rmSync(directory, { recursive: true, force: true });
    }
}

check().catch(error => {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
});
