const base = require("../../jest.config.base.js");
const pack = require("./package");

module.exports = {
    ...base,
    displayName: pack.name,
    testEnvironment: "jsdom",
    // jsdom selects vue-i18n's browser build, an ES module that Jest can't load as CommonJS. Use its Node build.
    testEnvironmentOptions: { customExportConditions: ["node"] }
};