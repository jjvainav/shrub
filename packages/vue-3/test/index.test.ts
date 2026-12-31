import { IModule, IModuleCollection, ModuleLoader } from "@shrub/core";
import { defineComponent, h } from "vue";
import { IVueConfiguration, IVueModuleSettings, VueModule } from "../src";

const mountingModule: IModule = {
    name: "mounting",
    dependencies: [VueModule],
    configure: ({ config }) => {
        config.get(IVueConfiguration).mount(defineComponent({
            setup: () => () => h("div", "mounted")
        }));
    }
};

function load(settings: IVueModuleSettings, ...modules: IModule[]): Promise<IModuleCollection> {
    return ModuleLoader
        .useSettings({ vue: settings })
        .useModules([VueModule, ...modules])
        .load();
}

const nothingMountedError = "no module mounted a Vue component";

describe("vue module", () => {
    beforeEach(() => document.body.innerHTML = '<div id="app"></div>');

    test("mounts the component in the browser", async () => {
        await load({}, mountingModule);

        expect(document.body.textContent).toBe("mounted");
    });

    test("loads on the server without mounting to the page", async () => {
        await load({ ssr: true, isServer: true }, mountingModule);

        expect(document.body.textContent).toBe("");
    });

    test("fails to load in the browser when no module mounted a component", async () => {
        await expect(load({})).rejects.toThrow(nothingMountedError);
    });

    test("fails to load on the server when no module mounted a component", async () => {
        await expect(load({ ssr: true, isServer: true })).rejects.toThrow(nothingMountedError);
    });
});
