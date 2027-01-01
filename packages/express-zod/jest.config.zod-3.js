const config = require("./jest.config.js");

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
