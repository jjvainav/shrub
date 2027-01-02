import { createConfig, IModule, IModuleConfigurator, IModuleInitializer, IService, IServiceCollection } from "@shrub/core";
import { createContext, createElement, ReactNode, useCallback, useContext, useState, useSyncExternalStore } from "react";
import { createRoot, Root } from "react-dom/client";

export interface IReactConfiguration {
    /** Renders the app into the page once every module has been configured. Only one app can be rendered. */
    render(app: ReactNode): void;
}

export interface IReactModuleSettings {
    /** The id of the element to render into, with or without a #; the default is root. */
    readonly el?: string;
}

/** Stops the calls that onChanged started. */
export interface IValueListener {
    remove(): void;
}

/** A value that says when it changes. */
export interface IObservableValue<T> {
    /** The same object or array until it changes, and a new one when it does, since React only compares which one it is. */
    readonly value: T;
    /** Calls back each time value has changed. */
    onChanged(callback: () => void): IValueListener;
}

export const IReactConfiguration = createConfig<IReactConfiguration>();

/** Tells an app that is null apart from no app. */
interface IRenderedApp {
    readonly node: ReactNode;
}

/** Holds the services that components use. The React module provides it, and a test or a part of an app can provide its own. */
export const ServicesContext = createContext<IServiceCollection | undefined>(undefined);

/** Gets the services from the nearest ServicesContext. */
export function useServices(): IServiceCollection {
    const services = useContext(ServicesContext);

    if (!services) {
        throw new Error("There are no services here. Render the app with the React module, or wrap the component in a ServicesContext.Provider.");
    }

    return services;
}

/** Gets a service from the nearest ServicesContext. The component keeps the same one each time it renders, also when the service is transient. */
export function useService<T>(service: IService<T>): T {
    const services = useServices();
    const getService = () => ({ services, service, instance: services.get(service) });
    const [held, setHeld] = useState(getService);

    if (held.services === services && held.service === service) {
        return held.instance;
    }

    const next = getService();
    setHeld(next);
    return next.instance;
}

/** Gets the current value, and renders the component again each time it changes. */
export function useObservableValue<T>(observable: IObservableValue<T>): T {
    const subscribe = useCallback((notify: () => void) => {
        const listener = observable.onChanged(notify);
        return () => listener.remove();
    }, [observable]);

    return useSyncExternalStore(subscribe, () => observable.value);
}

export class ReactModule implements IModule {
    private app?: IRenderedApp;
    private root?: Root;

    readonly name = "react";

    initialize({ config }: IModuleInitializer): void {
        config(IReactConfiguration).register(() => ({
            render: node => {
                if (this.app) {
                    throw new Error("An app has already been rendered.");
                }

                this.app = { node };
            }
        }));
    }

    async configure({ next, services, settings }: IModuleConfigurator): Promise<void> {
        await next();

        if (!this.app) {
            throw new Error("ReactModule is loaded, but no module rendered an app. Call IReactConfiguration.render in a module's configure. If this isn't a React app, look for a module that depends on ReactModule and use the one for your framework.");
        }

        this.root = createRoot(this.getElement(settings));
        this.root.render(createElement(ServicesContext.Provider, { value: services }, this.app.node));
    }

    dispose(): void {
        this.root?.unmount();
    }

    private getElement({ el = "root" }: IReactModuleSettings): HTMLElement {
        const id = el.replace(/^#/, "");
        const element = document.getElementById(id);

        if (!element) {
            throw new Error(`Element with id (${id}) not found.`);
        }

        return element;
    }
}
