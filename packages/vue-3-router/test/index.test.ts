import { ModuleLoader } from "@shrub/core";
import { createMemoryHistory } from "vue-router";
import { IVueRouterConfiguration, IVueRouterService, VueRouterModule } from "../src";

describe("VueRouterModule", () => {
    test.each([false, true])("uses the configured history and scroll behavior (manual creation: %s)", async manual => {
        const history = createMemoryHistory("/app/");
        const scrollBehavior = () => ({ top: 0 });
        const { services } = await ModuleLoader.load([{
            name: "app",
            dependencies: [VueRouterModule],
            configure: ({ config }) => {
                const router = config.get(IVueRouterConfiguration);
                router.useHistory(history);
                router.useScrollBehavior(scrollBehavior);
                if (manual) {
                    router.createRouter();
                }
            }
        }]);

        const { options } = services.get(IVueRouterService).router;
        expect(options.history).toBe(history);
        expect(options.scrollBehavior).toBe(scrollBehavior);
    });

    test("defaults to memory history on the server", async () => {
        const { services } = await ModuleLoader
            .useSettings({ vue: { ssr: true, isServer: true } })
            .useModules([VueRouterModule])
            .load();

        const { options } = services.get(IVueRouterService).router;
        options.history.push("/next");
        expect(options.history.location).toBe("/next");
        expect(options.scrollBehavior).toBeUndefined();
    });
});
