const config = require("./jest.config.js");
const { version } = require("vue-router-4/package.json");

if (!version.startsWith("4.")) {
    throw new Error(`vue-router-4 has to be a release of Vue Router 4, but it is ${version}.`);
}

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
