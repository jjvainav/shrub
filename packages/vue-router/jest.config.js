const base = require("../../jest.config.base.js");
const pack = require("./package");

// Jest can't require an ES module, and Vue Router 5 loads one, so these tests run as ES modules.
// That needs Node's --experimental-vm-modules flag, which the test scripts pass.
// In this package's script, --runInBand ends the list after --projects, so the name of a test file can follow.
module.exports = {
    ...base,
    displayName: pack.name,
    extensionsToTreatAsEsm: [".ts"],
    testEnvironment: "jsdom",
    // jsdom selects Vue's browser build, an ES module that isn't marked as one, so Jest can't load it.
    testEnvironmentOptions: { customExportConditions: ["node"] },
    transform: {
        "^.+\\.ts$": ["ts-jest", {
            tsconfig: "<rootDir>/test/tsconfig.json",
            useESM: true
        }]
    }
};
