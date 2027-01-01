const { execFile, execFileSync } = require("child_process");
const { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("fs");
const { createServer } = require("http");
const { tmpdir } = require("os");
const { delimiter, join } = require("path");
const { promisify } = require("util");

const lerna = "./node_modules/.bin/lerna";
const npmRegistry = "https://registry.npmjs.org";
const loadSeconds = 60;
// Without the settings of whoever runs this, which could turn off npm's check of the Node.js version, or give Node.js
// packages that aren't installed
const cleanEnvironment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(npm_config_.*|node_options|node_path)$/i.test(name)));
const runQuietly = promisify(execFile);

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
        const packageOfTarball = packed.find(({ filename }) => path === `-/${filename}`);
        const packageOfMetadata = packed.find(({ name }) => path === name);

        if (packageOfTarball) {
            createReadStream(join(directory, packageOfTarball.filename)).pipe(response);
        }
        else if (packageOfMetadata) {
            const { name, manifest, filename, integrity } = packageOfMetadata;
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

    await runQuietly("curl", ["--fail", "--silent", "--show-error", "--location", "--retry", "3", "--output", archive, `https://nodejs.org/dist/v${version}/${release}.tar.gz`]);
    await runQuietly("tar", ["-xzf", archive, "-C", directory]);

    return join(directory, release, "bin");
}

// Returns what went wrong, or nothing when the package can be installed and loaded
async function installAndLoad({ name, manifest }, binDirectory, registry, directory) {
    const project = mkdtempSync(join(directory, "project-"));
    writeFileSync(join(project, "package.json"), JSON.stringify({ private: true }));
    const options = { cwd: project, env: { ...cleanEnvironment, PATH: binDirectory + delimiter + process.env.PATH } };

    try {
        // With npm, because Yarn 4 doesn't run on the oldest versions
        await runQuietly("npm", ["install", `${name}@${manifest.version}`, "--engine-strict", "--no-audit", "--no-fund", "--registry", registry, "--userconfig", "/dev/null", "--cache", join(directory, "cache")], options);
    }
    catch (error) {
        return { summary: "can't be installed", output: error.stdout + error.stderr };
    }

    try {
        const load = "if (!Object.keys(require(process.argv[1])).length) { throw new Error(process.argv[1] + ' exports nothing'); }";
        await runQuietly("node", ["-e", load, name], { ...options, timeout: loadSeconds * 1000 });
    }
    catch (error) {
        const output = error.killed ? `Loading it took longer than ${loadSeconds} seconds, so it was stopped.\n${error.stderr}` : error.stderr || error.message;
        return { summary: "can't be loaded", output };
    }
}

async function checkEach(toCheck, binDirectories, registry, directory) {
    for (const packedPackage of toCheck) {
        const failure = await installAndLoad(packedPackage, binDirectories.get(packedPackage.oldest), registry, directory);

        if (failure) {
            console.log(`::error::${packedPackage.name} ${failure.summary} on Node.js ${packedPackage.oldest}\n${failure.output}`);
            process.exitCode = 1;
        }
        else {
            console.log(`${packedPackage.name} can be installed and loaded on Node.js ${packedPackage.oldest}`);
        }
    }
}

async function check() {
    const directory = mkdtempSync(join(tmpdir(), "shrub-oldest-node-"));

    try {
        const packed = pack(directory);
        const toCheck = packed
            .filter(({ manifest }) => manifest.engines?.node)
            .map(packedPackage => ({ ...packedPackage, oldest: getOldestVersion(packedPackage.name, packedPackage.manifest.engines.node) }));

        if (!toCheck.length) {
            throw new Error("No package names a Node.js version, so there is nothing to check.");
        }

        const binDirectories = new Map();

        for (const version of new Set(toCheck.map(({ oldest }) => oldest))) {
            binDirectories.set(version, await downloadNode(version, directory));
        }

        const registry = await startRegistry(packed, directory);

        try {
            await checkEach(toCheck, binDirectories, registry.url, directory);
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
