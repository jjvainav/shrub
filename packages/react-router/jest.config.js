const base = require("../../jest.config.base.js");
const pack = require("./package");

// Jest can't require an ES module, and React Router is only published as one, so these tests run as ES modules.
// That needs Node's --experimental-vm-modules flag, which the test scripts pass.
module.exports = {
    ...base,
    displayName: pack.name,
    extensionsToTreatAsEsm: [".ts"],
    globals: { IS_REACT_ACT_ENVIRONMENT: true },
    testEnvironment: "<rootDir>/test/environment.js",
    transform: {
        "^.+\\.ts$": ["ts-jest", {
            tsconfig: "<rootDir>/test/tsconfig.json",
            useESM: true
        }]
    }
};
