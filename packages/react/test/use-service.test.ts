import { createService, IServiceCollection, ServiceMap } from "@shrub/core";
import { createElement, ReactNode } from "react";

import { ServicesContext, useService, useServices } from "../src";
import { render } from "./render";

const INameService = createService<INameService>("name-service");
interface INameService {
    readonly name: string;
}

function createServices(name: string): IServiceCollection {
    const services = new ServiceMap();
    services.registerInstance(INameService, { name });
    return services;
}

function provide(services: IServiceCollection, ...children: ReactNode[]): ReactNode {
    return createElement(ServicesContext.Provider, { value: services }, ...children);
}

function Name() {
    return useService(INameService).name;
}

describe("useService", () => {
    test("gets the service", () => {
        expect(render(provide(createServices("Ada"), createElement(Name))).text).toBe("Ada");
    });

    test("uses the services provided closest to the component", () => {
        const app = provide(createServices("Ada"), createElement(Name), provide(createServices("Grace"), createElement(Name)));

        expect(render(app).text).toBe("AdaGrace");
    });

    test("fails when there are no services", () => {
        expect(() => render(createElement(Name))).toThrow("There are no services here.");
    });
});

describe("useServices", () => {
    test("gets the service collection", () => {
        const services = createServices("Ada");
        let used: IServiceCollection | undefined;

        render(provide(services, createElement(() => {
            used = useServices();
            return null;
        })));

        expect(used).toBe(services);
    });
});
