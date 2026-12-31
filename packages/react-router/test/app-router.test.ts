import { IModule, ModuleLoader } from "@shrub/core";
import { IReactConfiguration } from "@shrub/react";
import { act, createElement } from "react";

import { AppRouter, IReactRouterConfiguration, IReactRouterService, ReactRouterModule } from "../src";

const app: IModule = {
    name: "app",
    dependencies: [ReactRouterModule],
    configure: ({ config }) => {
        config.get(IReactRouterConfiguration).addRoute({ id: "home", path: "/", element: "Home" });
        config.get(IReactRouterConfiguration).addRoute({ id: "about", path: "/about", element: "About" });
        config.get(IReactConfiguration).render(createElement(AppRouter));
    }
};

describe("AppRouter", () => {
    test("shows a page at once when navigating with flushSync", async () => {
        document.body.innerHTML = '<div id="root"></div>';
        const { services } = await act(() => ModuleLoader.load([app]));

        // act would show the page even without flushSync, and React warns about an update outside act unless this is off
        Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
        await services.get(IReactRouterService).router.navigate("/about", { flushSync: true });

        expect(document.body.textContent).toBe("About");
    });
});
