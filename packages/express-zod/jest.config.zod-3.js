const config = require("./jest.config.js");
const { version } = require("../../node_modules/zod-3/package.json");

// the lowest release that peerDependencies allows, so these tests show that it still works
if (version !== "3.21.4") {
    throw new Error(`zod-3 has to be 3.21.4, but it is ${version}.`);
}

module.exports = {
    ...config,
    displayName: `${config.displayName} with Zod 3`,
    moduleNameMapper: {
        "^zod$": "zod-3"
    },
    transform: {
        "^.+\\.ts$": ["ts-jest", {
            tsconfig: "<rootDir>/test/tsconfig.zod-3.json"
        }]
    }
};
