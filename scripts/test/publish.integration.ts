import { execFile, execFileSync } from "child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { tmpdir } from "os";
import { join, resolve } from "path";

const root = resolve(__dirname, "../..");
const token = "test-token";
const success = { succeeded: true, output: expect.any(String) };
const failure = { succeeded: false, output: expect.any(String) };

interface IPackument {
    readonly name: string;
    readonly versions: { readonly [version: string]: { readonly gitHead: string } };
    readonly _attachments: { readonly [file: string]: { readonly data: string } };
}

class MockRegistry {
    readonly published: string[] = [];
    rejectedPackage?: string;

    private readonly packuments = new Map<string, IPackument>();
    private readonly server: Server;

    constructor() {
        this.server = createServer(async (req, res) => {
            const respond = (status: number, body: object) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
            const name = decodeURIComponent(req.url!.slice(1));

            if (req.method === "GET" && name !== "-/whoami") {
                const packument = this.packuments.get(name);
                return packument ? respond(200, packument) : respond(404, {});
            }

            if (req.headers.authorization !== `Bearer ${token}`) {
                return respond(401, {});
            }

            if (req.method === "GET") {
                return respond(200, { username: "test" });
            }

            const chunks: Buffer[] = [];
            for await (const chunk of req) {
                chunks.push(chunk);
            }

            if (name === this.rejectedPackage) {
                return respond(404, {});
            }

            this.add(JSON.parse(Buffer.concat(chunks).toString()));
            return respond(201, {});
        });
    }

    get url() {
        return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/`;
    }

    start() {
        return new Promise<void>(done => this.server.listen(0, "127.0.0.1", done));
    }

    stop() {
        this.server.closeAllConnections();
        return new Promise(done => this.server.close(done));
    }

    getCommit(name: string, version: string) {
        return this.packuments.get(name)!.versions[version].gitHead;
    }

    getFiles(name: string) {
        const [{ data }] = Object.values(this.packuments.get(name)!._attachments);
        return execFileSync("tar", ["-tzf", "-"], { encoding: "utf8", input: Buffer.from(data, "base64") }).trim().split("\n");
    }

    private add(packument: IPackument) {
        const versions = { ...this.packuments.get(packument.name)?.versions, ...packument.versions };
        this.packuments.set(packument.name, { ...packument, versions });
        this.published.push(...Object.keys(packument.versions).map(version => `${packument.name}@${version}`));
    }
}

jest.setTimeout(60000);

describe("publish", () => {
    let directory: string;
    let registry: MockRegistry;

    beforeEach(async () => {
        registry = new MockRegistry();
        await registry.start();

        directory = mkdtempSync(join(tmpdir(), "shrub-publish-"));
        mkdirSync(path("repository"));
        execFileSync("git", ["init", "--quiet", "--bare", path("remote.git")]);
        git("init", "--quiet", "--initial-branch=master");
        git("config", "user.name", "Test");
        git("config", "user.email", "test@example.com");
        git("config", "commit.gpgsign", "false");
        git("config", "tag.gpgsign", "false");
        git("remote", "add", "origin", path("remote.git"));

        copyFileSync(join(root, ".gitignore"), path("repository/.gitignore"));
        copyFileSync(join(root, ".yarnrc.yml"), path("repository/.yarnrc.yml"));
        mkdirSync(path("repository/.yarn"));
        symlinkSync(join(root, ".yarn/releases"), path("repository/.yarn/releases"));
        symlinkSync(join(root, "node_modules"), path("repository/node_modules"));
        write("LICENSE", "MIT");
        write("lerna.json", { version: "1.0.0", npmClient: "yarn" });
        write("nx.json", { neverConnectToCloud: true, useDaemonProcess: false });
        write("package.json", { name: "test", private: true, workspaces: ["packages/*"], scripts: {
            build: "sh -c 'for package in packages/*; do mkdir -p $package/dist && touch $package/dist/index.js; done'",
            "build:esm": "sh -c 'for package in packages/*; do mkdir -p $package/dist/esm && touch $package/dist/esm/index.js; done'",
            clean: "sh -c 'rm -rf packages/*/dist'"
        } });
        writePackage("app", "1.0.0", { "@test/library": "1.0.0" });
        writePackage("library", "1.0.0");
        updateLockfile();
        commit("first version");
        git("tag", "--annotate", "v1.0.0", "--message", "v1.0.0");
        git("push", "--quiet", "--follow-tags", "--set-upstream", "origin", "master");

        signIn();
        expect(await publishByHand("library")).toEqual(success);
        expect(await publishByHand("app")).toEqual(success);
        registry.published.length = 0;
        commit("a fix");
    });

    afterEach(async () => {
        await registry.stop();
        rmSync(directory, { recursive: true, force: true });
    });

    function path(name: string) {
        return join(directory, name);
    }

    function write(name: string, content: string | object) {
        writeFileSync(path(`repository/${name}`), typeof content === "string" ? content : JSON.stringify(content));
    }

    function writePackage(name: string, version: string, dependencies = {}) {
        mkdirSync(path(`repository/packages/${name}`), { recursive: true });
        write(`packages/${name}/package.json`, { name: `@test/${name}`, version, dependencies, files: ["dist"], publishConfig: { access: "public" } });
    }

    function updateLockfile() {
        // Without the installation itself, which would change shrub's own node_modules
        execFileSync("yarn", ["install", "--mode=update-lockfile"], { cwd: path("repository"), stdio: "pipe" });
    }

    function git(...args: string[]) {
        return execFileSync("git", args, { cwd: path("repository"), encoding: "utf8", stdio: "pipe" }).trim();
    }

    function commit(message: string) {
        git("add", "--all");
        git("commit", "--quiet", "--allow-empty", "--message", message);
    }

    function signIn() {
        writeFileSync(path("npmrc"), `${registry.url.replace("http:", "")}:_authToken=${token}`);
    }

    function signOut() {
        writeFileSync(path("npmrc"), "");
    }

    function execute(command: string, args: string[], cwd: string) {
        const env = { ...process.env, NPM_CONFIG_USERCONFIG: path("npmrc"), NPM_CONFIG_CACHE: path("cache") };
        return new Promise<{ succeeded: boolean, output: string }>(done => execFile(command, args, { cwd, env }, (error, stdout, stderr) => done({
            succeeded: !error,
            output: stdout + stderr
        })));
    }

    function publishByHand(name: string) {
        return execute("npm", ["publish", `--registry=${registry.url}`], path(`repository/packages/${name}`));
    }

    function publish() {
        return execute("node", [resolve(__dirname, "../publish.js"), registry.url, "patch", "--yes"], path("repository"));
    }

    function getRemoteTags() {
        return git("ls-remote", "--tags", "--refs", "origin").split("\n").map(line => line.split("refs/tags/")[1]);
    }

    function expectPushed() {
        expect(getRemoteTags()).toEqual(["v1.0.0", "v1.0.1"]);
        expect(git("ls-remote", "origin", "refs/heads/master")).toContain(git("rev-parse", "v1.0.1^{commit}"));
    }

    function expectLockfileUpToDate() {
        updateLockfile();
        expect(git("status", "--porcelain", "yarn.lock")).toBe("");
    }

    function addFailingHook(name: string, script = "exit 1") {
        const hook = path(name);
        writeFileSync(hook, `#!/bin/sh\n${script}`, { mode: 0o755 });
        return hook;
    }

    test("a new version, dependencies first", async () => {
        mkdirSync(path("repository/packages/app/dist"));
        write("packages/app/dist/removed.js", "");

        const result = await publish();

        expect(result).toEqual(success);
        expect(registry.published).toEqual(["@test/library@1.0.1", "@test/app@1.0.1"]);
        expect(registry.getFiles("@test/app").sort()).toEqual(["package/LICENSE", "package/dist/esm/index.js", "package/dist/index.js", "package/package.json"]);
        expect(registry.getCommit("@test/app", "1.0.1")).toBe(git("rev-parse", "HEAD"));
        expectPushed();
        expectLockfileUpToDate();
        expect(git("status", "--porcelain")).toBe("");
    });

    test("when signed out", async () => {
        const head = git("rev-parse", "HEAD");
        signOut();

        const result = await publish();

        expect(result).toEqual({ ...failure, output: expect.stringContaining(`npm login --registry=${registry.url}`) });
        expect(registry.published).toEqual([]);
        expect(getRemoteTags()).toEqual(["v1.0.0"]);
        expect(git("rev-parse", "HEAD")).toBe(head);
        expect(git("status", "--porcelain")).toBe("");
    });

    test("again after an upload failed", async () => {
        registry.rejectedPackage = "@test/app";
        expect(await publish()).toEqual({ ...failure, output: expect.stringContaining("v1.0.1 is not finished") });
        registry.rejectedPackage = undefined;

        const result = await publish();

        expect(result).toEqual(success);
        expect(registry.published).toEqual(["@test/library@1.0.1", "@test/app@1.0.1"]);
        expect(getRemoteTags()).toEqual(["v1.0.0", "v1.0.1"]);
    });

    test("again after the push failed", async () => {
        const hook = addFailingHook("remote.git/hooks/pre-receive");
        expect(await publish()).toEqual({ ...failure, output: expect.stringContaining("v1.0.1 is not finished") });
        expect(registry.published).toEqual([]);
        rmSync(hook);

        const result = await publish();

        expect(result).toEqual(success);
        expect(registry.published).toEqual(["@test/library@1.0.1", "@test/app@1.0.1"]);
        expectPushed();
    });

    test("again after an upload failed and newer commits were made", async () => {
        registry.rejectedPackage = "@test/app";
        expect(await publish()).toEqual(failure);
        registry.rejectedPackage = undefined;
        commit("newer");

        expect(await publish()).toEqual({ ...failure, output: expect.stringContaining("git checkout v1.0.1") });
        expect(registry.published).toEqual(["@test/library@1.0.1"]);

        git("checkout", "--quiet", "v1.0.1");
        expect(await publish()).toEqual(success);
        expect(registry.published).toEqual(["@test/library@1.0.1", "@test/app@1.0.1"]);
    });

    test("again after the push failed and newer commits were made", async () => {
        const hook = addFailingHook("remote.git/hooks/pre-receive");
        expect(await publish()).toEqual(failure);
        rmSync(hook);
        commit("newer");

        git("checkout", "--quiet", "v1.0.1");
        const result = await publish();

        expect(result).toEqual({ ...success, output: expect.stringContaining("git switch -") });
        expect(registry.published).toEqual(["@test/library@1.0.1", "@test/app@1.0.1"]);
        expect(getRemoteTags()).toEqual(["v1.0.0", "v1.0.1"]);
    });

    test("again after the commit failed", async () => {
        const hook = addFailingHook("repository/.git/hooks/pre-commit");
        expect(await publish()).toEqual({ ...failure, output: expect.stringContaining("git restore --staged --worktree .") });
        rmSync(hook);

        git("restore", "--staged", "--worktree", ".");
        const result = await publish();

        expect(result).toEqual(success);
        expect(registry.published).toEqual(["@test/library@1.0.1", "@test/app@1.0.1"]);
        expectPushed();
    });

    test("again after the tag couldn't be created", async () => {
        const hook = addFailingHook("repository/.git/hooks/reference-transaction", "! grep --quiet refs/tags/");
        expect(await publish()).toEqual({ ...failure, output: expect.stringContaining("git reset --keep HEAD~1") });
        rmSync(hook);

        git("reset", "--keep", "HEAD~1");
        const result = await publish();

        expect(result).toEqual(success);
        expect(registry.published).toEqual(["@test/library@1.0.1", "@test/app@1.0.1"]);
        expectPushed();
    });

    test("again after the tag was already on another commit", async () => {
        git("tag", "--annotate", "v1.0.1", "--message", "v1.0.1");
        commit("newer");
        const result = await publish();
        expect(result).toEqual({ ...failure, output: expect.stringContaining("git reset --keep HEAD~1") });
        expect(result.output).toContain("git tag --delete v1.0.1");

        git("reset", "--keep", "HEAD~1");
        git("tag", "--delete", "v1.0.1");

        expect(await publish()).toEqual(success);
        expect(registry.published).toEqual(["@test/library@1.0.1", "@test/app@1.0.1"]);
        expectPushed();
    });

    test("a package added since the last version", async () => {
        writePackage("added", "1.0.0");
        updateLockfile();
        commit("add a package");

        const result = await publish();

        expect(result).toEqual(success);
        expect(registry.published.sort()).toEqual(["@test/added@1.0.1", "@test/app@1.0.1", "@test/library@1.0.1"]);
    });

    test("with uncommitted changes", async () => {
        write("packages/library/index.js", "");

        const result = await publish();

        expect(result).toEqual({ ...failure, output: expect.stringContaining("uncommitted changes") });
        expect(registry.published).toEqual([]);
        expect(getRemoteTags()).toEqual(["v1.0.0"]);
    });
});
