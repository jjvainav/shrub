import { IModule, IModuleCollection, IModuleConfigurator, IModuleSettingsCollection, ModuleLoader } from "@shrub/core";
import { IReactConfiguration } from "@shrub/react";
import { act, createElement } from "react";
import { Outlet } from "react-router";

import { AppRouter, IReactRouterConfiguration, IReactRouterService, ReactRouterModule } from "../src";

function Shell() {
    return createElement("main", null, "Shell ", createElement(Outlet));
}

function createModule(name: string, configure: (configurator: IModuleConfigurator) => void | Promise<void>): IModule {
    return { name, dependencies: [ReactRouterModule], configure };
}

const app = createModule("app", ({ config }) => config.get(IReactConfiguration).render(createElement(AppRouter)));

const shell = createModule("shell", ({ config }) => config.get(IReactRouterConfiguration).addRoute({
    id: "shell",
    path: "/",
    Component: Shell,
    children: [{ index: true, element: "Home" }]
}));

const about = createModule("about", ({ config }) => config.get(IReactRouterConfiguration).addChildRoute("shell", { path: "about", element: "About" }));

describe("ReactRouterModule", () => {
    let loaded: IModuleCollection | undefined;

    async function load(modules: IModule[], settings?: IModuleSettingsCollection): Promise<IModuleCollection> {
        return loaded = await act(() => ModuleLoader.load({ modules, settings }));
    }

    function getPage(): string | null {
        return document.getElementById("root")!.textContent;
    }

    beforeEach(() => {
        document.body.innerHTML = '<div id="root"></div>';
        window.history.replaceState(null, "", "/");
    });

    afterEach(async () => {
        await act(async () => loaded?.dispose());
        loaded = undefined;
    });

    test("shows the route for the address, and moves to another", async () => {
        const { services } = await load([app, shell, about]);

        expect(getPage()).toBe("Shell Home");

        await act(() => services.get(IReactRouterService).router.navigate("/about"));

        expect(getPage()).toBe("Shell About");
        expect(window.location.pathname).toBe("/about");
    });

    test("follows the address when the browser changes it", async () => {
        await load([app, shell, about]);

        window.history.pushState(null, "", "/about");
        await act(async () => window.dispatchEvent(new PopStateEvent("popstate")));

        expect(getPage()).toBe("Shell About");
    });

    test.each([
        ["after", [app, shell, about]],
        ["before", [about, shell, app]]
    ])("shows a child route from a module listed %s the module with its parent", async (_, modules) => {
        window.history.replaceState(null, "", "/about");

        await load(modules);

        expect(getPage()).toBe("Shell About");
    });

    test("leaves the added route as it was", async () => {
        const route = { id: "shell", path: "/", Component: Shell, children: [] };

        await load([app, about, createModule("shell", ({ config }) => config.get(IReactRouterConfiguration).addRoute(route))]);

        expect(route.children).toEqual([]);
    });

    test.each([
        ["/app", "/app"],
        ["/app", "/app/"],
        ["/app/", "/app"],
        ["/app/", "/app/"],
        ["/", "/"]
    ])("with the basename %s, shows the first page at %s", async (basename, address) => {
        window.history.replaceState(null, "", address);

        await load([app, shell], { "react-router": { basename } });

        expect(getPage()).toBe("Shell Home");
    });

    describe("fails", () => {
        function addRoutes(add: (routes: IReactRouterConfiguration) => void): Promise<IModuleCollection> {
            return load([app, createModule("routes", ({ config }) => add(config.get(IReactRouterConfiguration)))]);
        }

        test("when no module added a route", async () => {
            await expect(load([app])).rejects.toThrow("no module added a route");
        });

        test("when a route has an empty id", async () => {
            await expect(addRoutes(routes => routes.addRoute({ id: "", path: "/about" }))).rejects.toThrow("A route with path (/about) needs an id to be added with addRoute.");
        });

        test("when an id is already used by another route", async () => {
            await expect(load([app, shell, createModule("other", ({ config }) => config.get(IReactRouterConfiguration).addRoute({ id: "shell", path: "/other" }))]))
                .rejects.toThrow("A route with id (shell) has already been added.");
        });

        test("when an id is already used by a child route", async () => {
            await expect(addRoutes(routes => {
                routes.addRoute({ id: "shell", path: "/" });
                routes.addChildRoute("shell", { id: "about", path: "about" });
                routes.addChildRoute("shell", { id: "about", path: "team" });
            })).rejects.toThrow('Found a route id collision on id "about".');
        });

        test("when the parent of a child route is missing", async () => {
            await expect(load([app, about])).rejects.toThrow("Parent route with id (shell) not found for the child route with path (about). A parent has to be added with addRoute.");
        });

        test("when the parent of a child route is a child route", async () => {
            await expect(addRoutes(routes => {
                routes.addRoute({ id: "shell", path: "/" });
                routes.addChildRoute("shell", { id: "about", path: "about" });
                routes.addChildRoute("about", { path: "team" });
            })).rejects.toThrow("Parent route with id (about) not found for the child route with path (team). A parent has to be added with addRoute.");
        });

        test.each<[string, (routes: IReactRouterConfiguration) => void]>([
            ["route", routes => routes.addRoute({ id: "late", path: "/late" })],
            ["child route", routes => routes.addChildRoute("shell", { path: "late" })]
        ])("when a %s is added after the router is created", async (_, add) => {
            // without dependencies and listed first, it carries on after every other module is done
            const late: IModule = {
                name: "late",
                configure: async ({ config, next }) => {
                    await next();
                    add(config.get(IReactRouterConfiguration));
                }
            };

            await expect(load([late, app, shell])).rejects.toThrow("after the router has been created");
        });

        test("when no module rendered an app", async () => {
            await expect(load([shell])).rejects.toThrow("no module rendered an app");
        });
    });

    test("gives the router once the modules have loaded, and an error before that", async () => {
        const errors: unknown[] = [];
        const early = createModule("early", async ({ next, services }) => {
            const readRouter = () => {
                try {
                    services.get(IReactRouterService).router;
                }
                catch (error) {
                    errors.push(error);
                }
            };

            readRouter();
            await next();
            readRouter();
        });

        const { services } = await load([app, early, shell]);

        const error = expect.objectContaining({ message: expect.stringContaining("The router is created after every module has been configured.") });
        expect(errors).toEqual([error, error]);
        expect(services.get(IReactRouterService).router.state.location.pathname).toBe("/");
    });

    test("stops following the address when disposed", async () => {
        const modules = await load([app, shell, about]);
        const { router } = modules.services.get(IReactRouterService);

        await act(() => modules.dispose());
        window.history.pushState(null, "", "/about");
        await act(async () => window.dispatchEvent(new PopStateEvent("popstate")));

        expect(getPage()).toBe("");
        expect(router.state.location.pathname).toBe("/");
    });
});

describe("AppRouter", () => {
    test("shows a page at once when navigating with flushSync", async () => {
        document.body.innerHTML = '<div id="root"></div>';
        const { services } = await act(() => ModuleLoader.load([app, shell, about]));

        // act would show the page even without flushSync, and React warns about an update outside act unless this is off
        Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });

        try {
            await services.get(IReactRouterService).router.navigate("/about", { flushSync: true });
            expect(document.body.textContent).toBe("Shell About");
        }
        finally {
            Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
        }
    });
});
