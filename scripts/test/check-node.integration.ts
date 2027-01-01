import { execFile } from "child_process";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { addYarnOfShrub } from "./setup";

jest.setTimeout(30000);

describe("check of the Node.js version", () => {
    let directory: string;

    beforeEach(() => {
        directory = mkdtempSync(join(tmpdir(), "shrub-check-node-"));
        addYarnOfShrub(directory);
    });

    afterEach(() => rmSync(directory, { recursive: true, force: true }));

    function install(node: string) {
        writeFileSync(join(directory, "package.json"), JSON.stringify({ name: "test", private: true, engines: { node } }));

        return new Promise<{ succeeded: boolean, output: string }>(done => execFile("yarn", ["install", "--no-immutable"], { cwd: directory }, (error, stdout, stderr) => done({
            succeeded: !error,
            output: stdout + stderr
        })));
    }

    test("when the package names it", async () => {
        const { succeeded } = await install(`1.x || ${process.version}`);

        expect(succeeded).toBe(true);
    });

    test("when the package doesn't name it", async () => {
        const { succeeded, output } = await install("1.x");

        expect(output).toContain(`Node.js 1.x is needed here, and this is ${process.version}.`);
        expect(succeeded).toBe(false);
    });
});
