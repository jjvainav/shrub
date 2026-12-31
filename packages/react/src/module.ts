import { createConfig, IModule, IModuleConfigurator, IModuleInitializer } from "@shrub/core";
import { createElement, ReactNode } from "react";
import { createRoot, Root } from "react-dom/client";

import { ServicesContext } from "./use-service";

export interface IReactConfiguration {
    /** Renders the app into the page once every module has been configured. Only one app can be rendered. */
    render(app: ReactNode): void;
}

export interface IReactModuleSettings {
    /** The id of the element to render into, with or without a #; the default is root. */
    readonly el?: string;
}

export const IReactConfiguration = createConfig<IReactConfiguration>();

interface IRenderedApp {
    readonly node: ReactNode;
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
            throw new Error("The react module is loaded, but no module rendered a React app. A shell made with another framework needs the packages for that framework.");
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
