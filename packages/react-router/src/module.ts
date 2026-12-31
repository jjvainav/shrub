import { createConfig, createService, IModule, IModuleConfigurator, IModuleInitializer, IServiceRegistration } from "@shrub/core";
import { ReactModule } from "@shrub/react";
import { createBrowserRouter, DataRouter, RouteObject } from "react-router";

export interface IReactRouterConfiguration {
    /** Adds a route. Its id has to be unique, and is what child routes are added to. */
    addRoute(route: RouteObject & { id: string }): void;
    /** Adds a route inside one from addRoute, which can be added before or after this one. */
    addChildRoute(parentId: string, route: RouteObject): void;
}

export interface IReactRouterModuleSettings {
    /** The path the app is served from; the default is /. */
    readonly basename?: string;
}

export interface IReactRouterService {
    /** The router for the current application. It is available to components, and once the modules have loaded. */
    readonly router: DataRouter;
}

export const IReactRouterConfiguration = createConfig<IReactRouterConfiguration>();
export const IReactRouterService = createService<IReactRouterService>("react-router-service");

export class ReactRouterModule implements IModule {
    private readonly routes = new Map<string, RouteObject>();
    private readonly childRoutes: { readonly parentId: string, readonly route: RouteObject }[] = [];
    private router?: DataRouter;

    readonly dependencies = [ReactModule];
    readonly name = "react-router";

    initialize({ config }: IModuleInitializer): void {
        config(IReactRouterConfiguration).register(() => ({
            addRoute: route => {
                this.ensureRouterNotCreated();

                if (!route.id) {
                    throw new Error(`A route needs an id to be added with addRoute (path: ${route.path}).`);
                }

                if (this.routes.has(route.id)) {
                    throw new Error(`A route with id (${route.id}) has already been added.`);
                }

                this.routes.set(route.id, route);
            },
            addChildRoute: (parentId, route) => {
                this.ensureRouterNotCreated();
                this.childRoutes.push({ parentId, route });
            }
        }));
    }

    configureServices(registration: IServiceRegistration): void {
        const self = this;
        registration.registerInstance(IReactRouterService, {
            get router() {
                if (!self.router) {
                    throw new Error("The router is created after every module has been configured. Use it in a component, or once the modules have loaded.");
                }

                return self.router;
            }
        });
    }

    async configure({ next, settings }: IModuleConfigurator): Promise<void> {
        await next();

        const { basename } = <IReactRouterModuleSettings>settings;
        this.router = createBrowserRouter(this.buildRoutes(), {
            // React Router shows nothing at /app when the basename is /app/
            basename: basename?.replace(/\/+$/, "")
        });
    }

    dispose(): void {
        this.router?.dispose();
    }

    private buildRoutes(): RouteObject[] {
        for (const { parentId, route } of this.childRoutes) {
            const parent = this.routes.get(parentId);

            if (!parent) {
                throw new Error(`Parent route with id (${parentId}) not found for the child route (path: ${route.path}). A parent has to be added with addRoute.`);
            }

            if (parent.index) {
                throw new Error(`Route with id (${parentId}) is an index route, so the child route (path: ${route.path}) can't be added to it.`);
            }

            this.routes.set(parentId, { ...parent, children: [...parent.children ?? [], route] });
        }

        if (!this.routes.size) {
            throw new Error("The react-router module is loaded, but no module added a route.");
        }

        return [...this.routes.values()];
    }

    private ensureRouterNotCreated(): void {
        if (this.router) {
            throw new Error("Routes can't be added after the router has been created. Add them while the modules are being configured, before awaiting next.");
        }
    }
}
