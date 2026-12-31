// Kept the same as scripts/publish.js in sprig, apart from the ES module build.
const { execFile, execFileSync } = require("child_process");
const { copyFileSync, readFileSync } = require("fs");
const { join, relative } = require("path");
const { promisify } = require("util");

const lerna = "./node_modules/.bin/lerna";
const [registry, ...versionArguments] = process.argv.slice(2);

function run(command, args, options) {
    execFileSync(command, args, { stdio: "inherit", ...options });
}

function read(command, args) {
    return execFileSync(command, args, { encoding: "utf8", stdio: "pipe" }).trim();
}

function succeeds(command, args) {
    try {
        read(command, args);
        return true;
    }
    catch {
        return false;
    }
}

function getReleaseTag() {
    return `v${JSON.parse(readFileSync("lerna.json", "utf8")).version}`;
}

function getPackages() {
    return JSON.parse(read(lerna, ["ls", "--toposort", "--json"]));
}

function checkRegistry() {
    if (!URL.canParse(registry)) {
        throw new Error("The first argument has to be the address of the npm registry to publish to.");
    }
}

function checkSignIn() {
    try {
        run("npm", ["whoami", `--registry=${registry}`]);
    }
    catch {
        throw new Error(`npm could not confirm who you are, so nothing was changed. To sign in, run: npm login --registry=${registry}`);
    }
}

function checkNothingUncommitted() {
    if (read("git", ["status", "--porcelain"])) {
        throw new Error("There are uncommitted changes, and a release holds only what is committed. Commit or undo them first.");
    }
}

function hasTag(tag) {
    return succeeds("git", ["rev-parse", "--verify", `refs/tags/${tag}`]);
}

function checkHasTag(tag) {
    if (!hasTag(tag)) {
        throw new Error(`This clone doesn't have the tag ${tag}, which shows what the last release holds. To get it, run: git fetch --tags`);
    }
}

async function isOnNpm({ name, version }) {
    try {
        await promisify(execFile)("npm", ["view", `${name}@${version}`, "version", "--json", `--registry=${registry}`]);
        return true;
    }
    catch (error) {
        if (error.stdout?.includes("\"E404\"")) {
            return false;
        }
        throw error;
    }
}

async function getUnpublishedPackages(tag) {
    const packagesInTag = getPackages().filter(({ location }) => succeeds("git", ["cat-file", "-e", `${tag}:${relative(".", location)}/package.json`]));
    const onNpm = await Promise.all(packagesInTag.map(isOnNpm));
    return packagesInTag.filter((_, index) => !onNpm[index]);
}

function getCommit(reference) {
    return read("git", ["rev-parse", `${reference}^{commit}`]);
}

function isCheckedOut(tag) {
    return hasTag(tag) && getCommit(`refs/tags/${tag}`) === getCommit("HEAD");
}

function checkIsCheckedOut(tag) {
    if (!isCheckedOut(tag)) {
        throw new Error(`${tag} is not finished, and it is not what is checked out. To finish it, run "git checkout ${tag}" and then "yarn run publish".`);
    }
}

function createNotFinishedError(tag, error) {
    return new Error(`${error.message}\n${tag} is not finished. To finish it, wait a few minutes, because npm can be slow to show an upload, and run "yarn run publish" again.`);
}

function createNotTaggedError(tag, error) {
    const nextStep = hasTag(tag)
        ? `${tag} is already on another commit. If an earlier try left it there, run: git tag --delete ${tag}\nOtherwise, choose another version next time.`
        : "Before you try again, put right what kept Git from creating the tag.";

    return new Error(`${error.message}\n${tag} was committed but not tagged. To undo the commit, run: git reset --keep HEAD~1\n${nextStep}`);
}

function createRelease(lastTag) {
    const lastCommit = getCommit("HEAD");

    try {
        run(lerna, ["version", "--force-publish", "--exact", "-m", "chore(release): publish %s", ...versionArguments]);
    }
    catch (error) {
        const tag = getReleaseTag();

        if (tag === lastTag) {
            throw error;
        }

        if (getCommit("HEAD") === lastCommit) {
            throw new Error(`${error.message}\n${tag} was not created. To undo the changed files, run: git restore --staged --worktree .`);
        }

        throw isCheckedOut(tag) ? createNotFinishedError(tag, error) : createNotTaggedError(tag, error);
    }
}

function getBranch() {
    return read("git", ["branch", "--show-current"]);
}

function pushRelease(tag) {
    if (!read("git", ["ls-remote", "origin", `refs/tags/${tag}`])) {
        const branch = getBranch();
        run("git", ["push", "--atomic", "origin", `refs/tags/${tag}`, ...(branch ? [branch] : [])]);
    }
}

function publishPackage({ location }) {
    copyFileSync("LICENSE", join(location, "LICENSE"));
    // npm refuses a prerelease without a tag
    run("npm", ["publish", "--auth-type=web", "--tag=latest", `--registry=${registry}`], { cwd: location });
}

function finishRelease(tag, packages) {
    try {
        pushRelease(tag);
        packages.forEach(publishPackage);
    }
    catch (error) {
        throw createNotFinishedError(tag, error);
    }

    if (!getBranch()) {
        console.log(`\n${tag} is finished and still checked out. To go back to your branch, run: git switch -\nThen run "git push", in case the release commit isn't on GitHub yet.`);
    }
}

async function publish() {
    checkRegistry();
    checkSignIn();
    checkNothingUncommitted();

    const lastTag = getReleaseTag();
    checkHasTag(lastTag);
    const unpublished = await getUnpublishedPackages(lastTag);

    if (unpublished.length) {
        checkIsCheckedOut(lastTag);
        console.log(`Finishing ${lastTag} before a new version can be chosen. Packages that npm doesn't have yet: ${unpublished.length}`);
    }

    run("yarn", ["run", "clean"]);
    run("yarn", ["run", "build"]);
    run("yarn", ["run", "build:esm"]);

    if (unpublished.length) {
        finishRelease(lastTag, unpublished);
        return;
    }

    createRelease(lastTag);
    const tag = getReleaseTag();

    if (tag !== lastTag) {
        finishRelease(tag, getPackages());
    }
}

publish().catch(error => {
    console.error(`\n${error.message}`);
    process.exitCode = 1;
});
