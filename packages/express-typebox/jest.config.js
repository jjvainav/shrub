const base = require("../../jest.config.base.js");
const pack = require("./package");

// typebox is only published as ES modules, so the tests have to run as ES modules too.
// Jest needs Node's --experimental-vm-modules flag for that.
module.exports = {
    ...base,
    displayName: pack.name,
    extensionsToTreatAsEsm: [".ts"],
    transform: {
        "^.+\\.ts$": ["ts-jest", {
            tsconfig: "<rootDir>/test/tsconfig.json",
            useESM: true
        }]
    }
};
