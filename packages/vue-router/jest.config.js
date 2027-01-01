const base = require("../../jest.config.base.js");
const pack = require("./package");

// Jest can't require an ES module, and Vue Router 5 loads one, so these tests run as ES modules.
// That needs Node's --experimental-vm-modules flag, which the test scripts pass.
module.exports = {
    ...base,
    displayName: pack.name,
    extensionsToTreatAsEsm: [".ts"],
    testEnvironment: "jsdom",
    // jsdom selects Vue's browser build, an ES module that Jest can't load as CommonJS.
    testEnvironmentOptions: { customExportConditions: ["node"] },
    transform: {
        "^.+\\.ts$": ["ts-jest", {
            tsconfig: "<rootDir>/test/tsconfig.json",
            useESM: true
        }]
    }
};
