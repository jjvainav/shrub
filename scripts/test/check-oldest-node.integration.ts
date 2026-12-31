import { execFile } from "child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";

jest.setTimeout(120000);

describe("check of the oldest Node.js version", () => {
    let directory: string;

    beforeEach(() => {
        directory = mkdtempSync(join(tmpdir(), "shrub-check-"));
        write("lerna.json", { version: "1.0.0", npmClient: "yarn" });
        write("nx.json", { neverConnectToCloud: true, useDaemonProcess: false });
        write("package.json", { name: "test", private: true, workspaces: ["packages/*"], scripts: {
            check: `node ${resolve(__dirname, "../check-oldest-node.js")}`
        } });
        symlinkSync(resolve(__dirname, "../../node_modules"), join(directory, "node_modules"));
    });

    afterEach(() => rmSync(directory, { recursive: true, force: true }));

    function write(name: string, content: string | object) {
        writeFileSync(join(directory, name), typeof content === "string" ? content : JSON.stringify(content));
    }

    function writePackage(name: string, { node, dependencies, code = "exports.value = 1;" }: { node?: string, dependencies?: object, code?: string } = {}) {
        mkdirSync(join(directory, `packages/${name}/dist`), { recursive: true });
        write(`packages/${name}/package.json`, { name: `@test/${name}`, version: "1.0.0", main: "dist/index.js", files: ["dist"], engines: node && { node }, dependencies });
        write(`packages/${name}/dist/index.js`, code);
    }

    function check(settings: NodeJS.ProcessEnv = {}, packageManager = "yarn") {
        const env = { ...process.env, ...settings };

        return new Promise<{ succeeded: boolean, output: string }>(done => execFile(packageManager, ["run", "check"], { cwd: directory, env }, (error, stdout, stderr) => done({
            succeeded: !error,
            output: stdout + stderr
        })));
    }

    test("when each package can be installed and loaded", async () => {
        writePackage("unversioned");
        writePackage("library", { node: ">=16", dependencies: { "@test/unversioned": "1.0.0", "url-join": "4.0.1" } });
        writePackage("newer", { node: ">=22.12.0 || ^20.19.0", code: "exports.value = class { static {} };" });

        const { succeeded, output } = await check();

        expect(output).toContain("@test/library can be installed and loaded on Node.js 16.0.0");
        expect(output).toContain("@test/newer can be installed and loaded on Node.js 20.19.0");
        expect(output).not.toContain("@test/unversioned");
        expect(succeeded).toBe(true);
    });

    test("when packages can't be installed or loaded", async () => {
        writePackage("library", { node: ">=16" });
        writePackage("newer", { node: ">=20" });
        writePackage("dependent", { node: ">=16", dependencies: { "@test/newer": "1.0.0" } });
        writePackage("syntax", { node: ">=16", code: "exports.value = class { static {} };" });
        writePackage("empty", { node: ">=16", code: "" });

        const { succeeded, output } = await check();

        expect(output).toContain("@test/library can be installed and loaded on Node.js 16.0.0");
        expect(output).toContain("::error::@test/dependent can't be installed on Node.js 16.0.0");
        expect(output).toContain("::error::@test/syntax can't be loaded on Node.js 16.0.0");
        expect(output).toContain("::error::@test/empty can't be loaded on Node.js 16.0.0");
        expect(succeeded).toBe(false);
    });

    test("when whoever runs it has turned off Yarn's check of the Node.js version", async () => {
        writePackage("newer", { node: ">=20" });
        writePackage("dependent", { node: ">=16", dependencies: { "@test/newer": "1.0.0" } });

        const { succeeded, output } = await check({ YARN_IGNORE_ENGINES: "true", npm_config_ignore_engines: "true" });

        expect(output).toContain("::error::@test/dependent can't be installed on Node.js 16.0.0");
        expect(succeeded).toBe(false);
    });

    test("when run with npm", async () => {
        writePackage("library", { node: ">=16" });

        const { succeeded, output } = await check({}, "npm");

        expect(output).toContain("Run this check with Yarn");
        expect(succeeded).toBe(false);
    });

    test("when whoever runs it lets Node.js find packages that aren't installed", async () => {
        writePackage("library", { node: ">=16", code: "exports.value = require('undeclared');" });
        mkdirSync(join(directory, "elsewhere/undeclared"), { recursive: true });
        write("elsewhere/undeclared/index.js", "module.exports = 1;");

        const { succeeded, output } = await check({ NODE_PATH: join(directory, "elsewhere") });

        expect(output).toContain("::error::@test/library can't be loaded on Node.js 16.0.0");
        expect(succeeded).toBe(false);
    });

    test("when no package names a Node.js version", async () => {
        writePackage("unversioned");

        const { succeeded, output } = await check();

        expect(output).toContain("No package names a Node.js version");
        expect(succeeded).toBe(false);
    });

    test("when a package isn't built", async () => {
        writePackage("library", { node: ">=16" });
        rmSync(join(directory, "packages/library/dist"), { recursive: true });

        const { succeeded, output } = await check();

        expect(output).toContain("@test/library has no dist/index.js to publish");
        expect(succeeded).toBe(false);
    });

    test("when a package names its versions in a way the check can't read", async () => {
        writePackage("library", { node: "<20" });

        const { succeeded, output } = await check();

        expect(output).toContain("@test/library names \"<20\"");
        expect(succeeded).toBe(false);
    });
});
