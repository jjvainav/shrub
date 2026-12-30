import { defineConfig } from "vite";

export default defineConfig({
    base: "/shrub/",
    optimizeDeps: { include: ["@shrub/core", "@shrub/vue-3"] },
    resolve: { dedupe: ["vue"] }
});
