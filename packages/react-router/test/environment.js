const { TestEnvironment } = require("jest-environment-jsdom");

// React Router needs these from the browser, and jsdom doesn't have them
module.exports = class extends TestEnvironment {
    constructor(...args) {
        super(...args);
        Object.assign(this.global, { Request, TextEncoder });
    }
};
