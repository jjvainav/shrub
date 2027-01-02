// Kept the same as scripts/use-newest-versions.js in sprig, apart from the website.
const { execFileSync } = require("child_process");
const { readFileSync, writeFileSync } = require("fs");
const { join } = require("path");

function getManifestFiles() {
    const workspaces = execFileSync("yarn", ["workspaces", "list", "--json"], { encoding: "utf8" }).trim().split("\n");
    return workspaces.map(workspace => join(JSON.parse(workspace).location, "package.json"));
}

function replaceVersions(dependencies, ranges) {
    return dependencies && Object.fromEntries(Object.entries(dependencies).map(([name, version]) => [name, ranges[name] ?? version]));
}

// "yarn up -R" keeps to an exact version, so this puts the range from peerDependencies in its place. The website names an
// exact version of the same packages without a peer range, and has to move with the packages it shows.
function allowPeerRanges(files) {
    const manifests = files.map(file => JSON.parse(readFileSync(file, "utf8")));
    const ranges = Object.assign({}, ...manifests.map(({ peerDependencies }) => peerDependencies));

    manifests.forEach((manifest, index) => {
        const dependencies = replaceVersions(manifest.dependencies, ranges);
        const devDependencies = replaceVersions(manifest.devDependencies, ranges);
        writeFileSync(files[index], `${JSON.stringify({ ...manifest, dependencies, devDependencies }, undefined, 4)}\n`);
    });
}

allowPeerRanges(getManifestFiles());
execFileSync("yarn", ["up", "-R", "*"], { stdio: "inherit" });
