import { createService, IModule, IModuleCollection, IModuleSettingsCollection, ModuleLoader } from "@shrub/core";
import { act, createElement, ReactNode } from "react";
import { IReactConfiguration, ReactModule, useService } from "../src";

const IGreetingService = createService<IGreetingService>("greeting-service");
interface IGreetingService {
    greet(): string;
}

function Greeting() {
    return createElement("p", null, useService(IGreetingService).greet());
}

function createShell(app: ReactNode): IModule {
    return {
        name: "shell",
        dependencies: [ReactModule],
        configureServices: registration => registration.registerInstance(IGreetingService, { greet: () => "Hello" }),
        configure: ({ config }) => config.get(IReactConfiguration).render(app)
    };
}

describe("ReactModule", () => {
    let loaded: IModuleCollection | undefined;

    async function load(modules: IModule[], settings?: IModuleSettingsCollection): Promise<IModuleCollection> {
        return loaded = await act(() => ModuleLoader.load({ modules, settings }));
    }

    beforeEach(() => {
        document.body.innerHTML = '<div id="root"></div><div id="main"></div>';
    });

    afterEach(async () => {
        await act(async () => loaded?.dispose());
        loaded = undefined;
    });

    test("renders an app with components that use services", async () => {
        await load([createShell(createElement(Greeting))]);

        expect(document.getElementById("root")!.innerHTML).toBe("<p>Hello</p>");
    });

    test.each(["main", "#main"])("renders into the element from the setting %s", async el => {
        await load([createShell("Hello")], { react: { el } });

        expect(document.getElementById("main")!.textContent).toBe("Hello");
        expect(document.getElementById("root")!.textContent).toBe("");
    });

    test("renders once every module has been configured", async () => {
        let textWhenConfigured: string | null | undefined;

        await load([createShell("Hello"), {
            name: "last",
            dependencies: [ReactModule],
            configure: async () => {
                await Promise.resolve();
                textWhenConfigured = document.getElementById("root")!.textContent;
            }
        }]);

        expect(textWhenConfigured).toBe("");
        expect(document.getElementById("root")!.textContent).toBe("Hello");
    });

    test("accepts null as an app", async () => {
        await load([createShell(null)]);

        expect(document.getElementById("root")!.innerHTML).toBe("");
    });

    test.each(["First", null])("refuses a second app when the first is %s", async first => {
        const second: IModule = {
            name: "second",
            dependencies: [ReactModule],
            configure: ({ config }) => config.get(IReactConfiguration).render("Second")
        };

        await expect(load([createShell(first), second])).rejects.toThrow("already been rendered");
    });

    test("fails when no module rendered an app, also when the element is missing", async () => {
        document.body.innerHTML = "";

        await expect(load([new ReactModule()])).rejects.toThrow("no module rendered a React app");
    });

    test("fails when the element is missing", async () => {
        await expect(load([createShell("Hello")], { react: { el: "#missing" } })).rejects.toThrow("Element with id (missing) not found.");
    });

    test("takes the app off the page when disposed", async () => {
        const modules = await load([createShell(createElement(Greeting))]);

        await act(() => modules.dispose());

        expect(document.getElementById("root")!.innerHTML).toBe("");
    });
});
