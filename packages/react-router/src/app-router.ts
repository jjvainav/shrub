import { useService } from "@shrub/react";
import { createElement, ReactElement } from "react";
import { RouterProvider } from "react-router/dom";

import { IReactRouterService } from "./module";

/** Shows the route for the current address. */
export function AppRouter(): ReactElement {
    return createElement(RouterProvider, { router: useService(IReactRouterService).router });
}
