const config = require("./jest.config.js");

module.exports = {
    ...config,
    displayName: `${config.displayName} with Vue Router 4`,
    moduleNameMapper: {
        "^vue-router$": "vue-router-4"
    },
    transform: {
        "^.+\\.ts$": ["ts-jest", {
            tsconfig: "<rootDir>/test/tsconfig.vue-router-4.json",
            useESM: true
        }]
    }
};
