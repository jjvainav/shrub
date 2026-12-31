import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const packages = fileURLToPath(new URL("../packages/", import.meta.url));

export default defineConfig({
    base: "/shrub/",
    oxc: {
        jsx: { runtime: "automatic", importSource: "vue" }
    },
    resolve: {
        alias: [{ find: /^@shrub\/(.+)$/, replacement: `${packages}$1/src/index.ts` }],
        dedupe: ["vue"]
    }
});
