import { IService, IServiceCollection } from "@shrub/core";
import { createContext, useContext } from "react";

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

/** Gets a service from the nearest ServicesContext. */
export function useService<T>(service: IService<T>): T {
    return useServices().get(service);
}
