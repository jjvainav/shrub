import { copyFileSync, mkdirSync, symlinkSync } from "fs";
import { join, resolve } from "path";

export const root = resolve(__dirname, "../..");

export function addYarnOfShrub(directory: string) {
    copyFileSync(join(root, ".yarnrc.yml"), join(directory, ".yarnrc.yml"));
    mkdirSync(join(directory, ".yarn"));
    symlinkSync(join(root, ".yarn/releases"), join(directory, ".yarn/releases"));
    // .yarnrc.yml loads scripts/check-node.js, which reads "engines" in the project's package.json
    symlinkSync(join(root, "scripts"), join(directory, "scripts"));
}
