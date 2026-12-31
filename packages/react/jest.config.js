const base = require("../../jest.config.base.js");
const pack = require("./package");

module.exports = {
    ...base,
    displayName: pack.name,
    globals: { IS_REACT_ACT_ENVIRONMENT: true },
    testEnvironment: "jsdom"
};
