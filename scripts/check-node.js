// Yarn 4 doesn't check "engines" itself. It loads this to stop an install on a Node.js version that the root package.json doesn't name.
// Yarn hands the factory its own "require", and "semver" comes with Yarn.
module.exports = {
    name: "check-node",
    factory: require => ({
        hooks: {
            validateProject({ topLevelWorkspace }, { reportError }) {
                const { node } = topLevelWorkspace.manifest.raw.engines;

                if (!require("semver").satisfies(process.version, node)) {
                    reportError(0, `Node.js ${node} is needed here, and this is ${process.version}.`);
                }
            }
        }
    })
};
