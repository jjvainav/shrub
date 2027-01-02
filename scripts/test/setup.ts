import { execFile, ExecFileOptions } from "child_process";
import { copyFileSync, mkdirSync, symlinkSync, writeFileSync } from "fs";
import { join, resolve } from "path";

export const root = resolve(__dirname, "../..");

export interface IExecuteResult {
    readonly succeeded: boolean;
    readonly output: string;
}

export function execute(command: string, args: string[], options: ExecFileOptions) {
    return new Promise<IExecuteResult>(done => execFile(command, args, options, (error, stdout, stderr) => done({
        succeeded: !error,
        output: `${stdout}${stderr}`
    })));
}

export async function run(command: string, args: string[], options: ExecFileOptions) {
    const { succeeded, output } = await execute(command, args, options);

    if (!succeeded) {
        throw new Error(output);
    }
}

export function addYarnOfShrub(directory: string) {
    copyFileSync(join(root, ".yarnrc.yml"), join(directory, ".yarnrc.yml"));
    mkdirSync(join(directory, ".yarn"));
    symlinkSync(join(root, ".yarn/releases"), join(directory, ".yarn/releases"));
    // .yarnrc.yml loads scripts/check-node.js, which reads "engines" in the project's package.json
    symlinkSync(join(root, "scripts"), join(directory, "scripts"));
}

export function writeManifest(directory: string, manifest: object) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "package.json"), JSON.stringify(manifest));
}

export function writeRootManifest(directory: string) {
    writeManifest(directory, { name: "test", private: true, workspaces: ["packages/*"], engines: { node: process.version } });
}
