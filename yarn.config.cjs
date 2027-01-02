// Kept the same as yarn.config.cjs in sprig, apart from packages that aren't published.
// The README says why each kind of dependency has the version it has

const exactVersion = /^(npm:.+@)?\d+\.\d+\.\d+(-[\w.-]+)?$/;
const caretRanges = /^\^\d+\.\d+\.\d+( \|\| \^\d+\.\d+\.\d+)*$/;

function getProblem(Yarn, { workspace, ident, range, type }) {
    if (type === "devDependencies" || workspace.manifest.private || Yarn.workspace({ ident })) {
        return !exactVersion.test(range) ? `needs an exact version in ${type}, such as 1.2.3, and has "${range}"` : undefined;
    }

    if (!caretRanges.test(range)) {
        return `needs a range in ${type} that starts with ^, such as ^1.2.3, and has "${range}"`;
    }

    if (type === "peerDependencies" && !Yarn.dependency({ workspace, ident, type: "devDependencies" })) {
        return "is in peerDependencies, and needs an exact version in devDependencies too";
    }

    return undefined;
}

module.exports = {
    async constraints({ Yarn }) {
        for (const dependency of Yarn.dependencies()) {
            const problem = getProblem(Yarn, dependency);

            if (problem) {
                dependency.error(`${dependency.workspace.cwd}/package.json: ${dependency.ident} ${problem}.`);
            }
        }
    }
};
