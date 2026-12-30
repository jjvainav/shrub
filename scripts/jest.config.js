const base = require("../jest.config.base.js");

module.exports = {
    ...base,
    displayName: "scripts",
    testRegex: "\\.integration\\.ts$"
};
