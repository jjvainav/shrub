import { IModule, IModuleCollection, ModuleLoader } from "@shrub/core";
import { defineComponent, h } from "vue";
import { IVueAppService, IVueConfiguration, IVueModuleSettings, VueModule } from "../src";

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
    afterEach(() => jest.restoreAllMocks());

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

    test("takes the app off the page when disposed", async () => {
        const modules = await load({}, mountingModule);

        await modules.dispose();

        expect(document.body.textContent).toBe("");
    });

    test("leaves the next app on the page when disposing an app that was already unmounted", async () => {
        const warn = jest.spyOn(console, "warn");
        const modules = await load({}, mountingModule);
        modules.services.get(IVueAppService).app.unmount();
        await load({}, mountingModule);

        await modules.dispose();

        expect(document.body.textContent).toBe("mounted");
        expect(warn).not.toHaveBeenCalled();
    });

    test("disposes on the server without a warning", async () => {
        const warn = jest.spyOn(console, "warn");
        const modules = await load({ ssr: true, isServer: true }, mountingModule);

        await modules.dispose();

        expect(warn).not.toHaveBeenCalled();
    });
});
