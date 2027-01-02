const base = require("../../jest.config.base.js");
const pack = require("./package");

// In this package's script, --runInBand ends the list after --projects, so the name of a test file can follow.
module.exports = {
    ...base,
    displayName: pack.name
};