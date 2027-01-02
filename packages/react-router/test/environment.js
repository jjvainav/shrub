const { TestEnvironment } = require("jest-environment-jsdom");

// React Router needs these from the browser. jsdom has no Request or TextEncoder, and Node's Request only takes Node's own signals.
module.exports = class extends TestEnvironment {
    constructor(...args) {
        super(...args);
        Object.assign(this.global, { AbortController, AbortSignal, Request, TextEncoder });
    }
};
