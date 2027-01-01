import { IModule, ModuleLoader } from "@shrub/core";
import { IVueConfiguration, VueModule } from "@shrub/vue";
import { defineComponent, h } from "vue";
import { RouterView } from "vue-router";
import { IVueRouterConfiguration, IVueRouterService, VueRouterModule } from "../src";

const shellModule: IModule = {
    name: "shell",
    dependencies: [VueModule, VueRouterModule],
    configure: ({ config }) => {
        config.get(IVueConfiguration).mount(defineComponent({
            setup: () => () => h(RouterView)
        }));
    }
};

function createPageModule(name: string, path: string): IModule {
    return {
        name,
        dependencies: [VueRouterModule],
        configure: ({ config }) => {
            config.get(IVueRouterConfiguration).addRoute({ path, component: { setup: () => () => h("main", name) } });
        }
    };
}

describe("vue router module", () => {
    beforeEach(() => document.body.innerHTML = '<div id="app"></div>');

    test("shows the page of the route that is opened", async () => {
        const modules = await ModuleLoader.load([shellModule, createPageModule("home", "/"), createPageModule("about", "/about")]);
        const { router } = modules.services.get(IVueRouterService);

        await router.push("/about");

        expect(document.body.textContent).toBe("about");
    });
});
