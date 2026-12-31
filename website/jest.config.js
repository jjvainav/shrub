const base = require("../jest.config.base.js");
const pack = require("./package");

module.exports = {
    ...base,
    displayName: pack.name,
    moduleFileExtensions: [...base.moduleFileExtensions, "tsx"],
    // the packages would otherwise each load a copy of Vue of their own
    moduleNameMapper: {
        "^vue$": "<rootDir>/node_modules/vue"
    },
    // jsdom would otherwise select the browser builds, which are ES modules
    testEnvironmentOptions: { customExportConditions: ["node"] },
    transform: {
        "^.+\\.tsx?$": ["ts-jest", {
            // this version of Vue has no types for JSX that TypeScript compiles, so the test script checks the types
            isolatedModules: true,
            tsconfig: { esModuleInterop: true, experimentalDecorators: true, jsx: "react-jsx", jsxImportSource: "vue", module: "commonjs", moduleResolution: "node", target: "ESNext" }
        }]
    }
};
