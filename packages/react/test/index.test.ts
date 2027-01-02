import { createService, IModule, IModuleCollection, IModuleSettingsCollection, IService, IServiceCollection, ModuleLoader, ServiceMap } from "@shrub/core";
import { EventEmitter } from "@sprig/event-emitter";
import { act, createElement, Fragment, ReactElement, ReactNode, useEffect } from "react";
import { createRoot } from "react-dom/client";

import { IObservableValue, IReactConfiguration, ReactModule, ServicesContext, useObservableValue, useService, useServices } from "../src";

const IGreetingService = createService<IGreetingService>("greeting-service");
interface IGreetingService {
    greet(): string;
}

function Greeting(): ReactElement {
    return createElement("p", null, useService(IGreetingService).greet());
}

function createApp(node: ReactNode): IModule {
    return {
        name: "app",
        dependencies: [ReactModule],
        configureServices: registration => registration.registerInstance(IGreetingService, { greet: () => "Hello" }),
        configure: ({ config }) => config.get(IReactConfiguration).render(node)
    };
}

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

function Name(): string {
    return useService(INameService).name;
}

class ObservableName implements IObservableValue<string> {
    private readonly changed = new EventEmitter("name-changed");

    readonly onChanged = this.changed.event;

    constructor(public value: string) {
    }

    get listenerCount(): number {
        return this.changed.count;
    }

    set(value: string): void {
        this.value = value;
        this.changed.emit();
    }
}

interface INameProps {
    readonly name: IObservableValue<string>;
}

function ObservedName({ name }: INameProps): string {
    return useObservableValue(name);
}

interface IRendered {
    readonly text: string | null;
    rerender(node: ReactNode): void;
    unmount(): void;
}

function render(initialNode: ReactNode): IRendered {
    const element = document.createElement("div");
    const root = createRoot(element);
    const rerender = (node: ReactNode) => act(() => root.render(node));

    rerender(initialNode);

    return {
        get text() {
            return element.textContent;
        },
        rerender,
        unmount: () => act(() => root.unmount())
    };
}

describe("react module", () => {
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
        await load([createApp(createElement(Greeting))]);

        expect(document.getElementById("root")!.innerHTML).toBe("<p>Hello</p>");
    });

    test.each(["main", "#main"])("renders into the element from the setting %s", async el => {
        await load([createApp("Hello")], { react: { el } });

        expect(document.getElementById("main")!.textContent).toBe("Hello");
        expect(document.getElementById("root")!.textContent).toBe("");
    });

    test("renders once every module has been configured", async () => {
        let textWhenConfigured: string | null | undefined;

        await load([createApp("Hello"), {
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
        await load([createApp(null)]);

        expect(document.getElementById("root")!.innerHTML).toBe("");
    });

    test.each(["First", null])("refuses a second app when the first is %s", async first => {
        const second: IModule = {
            name: "second",
            dependencies: [ReactModule],
            configure: ({ config }) => config.get(IReactConfiguration).render("Second")
        };

        await expect(load([createApp(first), second])).rejects.toThrow("already been rendered");
    });

    test("fails when no module rendered an app, even when the element is missing too", async () => {
        document.body.innerHTML = "";

        await expect(load([new ReactModule()])).rejects.toThrow("no module rendered an app");
    });

    test("fails when the element is missing", async () => {
        await expect(load([createApp("Hello")], { react: { el: "#missing" } })).rejects.toThrow("Element with id (missing) not found.");
    });

    test("takes the app off the page when disposed", async () => {
        const modules = await load([createApp(createElement(Greeting))]);

        await act(() => modules.dispose());

        expect(document.getElementById("root")!.innerHTML).toBe("");
    });
});

interface INameFromProps {
    readonly service: IService<INameService>;
}

function NameFrom({ service }: INameFromProps): string {
    return useService(service).name;
}

describe("useService", () => {
    test("gets the service", () => {
        expect(render(provide(createServices("Ada"), createElement(Name))).text).toBe("Ada");
    });

    test("uses the services provided closest to the component", () => {
        const app = provide(createServices("Ada"), createElement(Name), provide(createServices("Grace"), createElement(Name)));

        expect(render(app).text).toBe("AdaGrace");
    });

    test("keeps the same transient service each time the component renders", () => {
        let created = 0;
        const services = new ServiceMap();
        services.registerTransient(INameService, { create: () => ({ name: `Name ${++created}` }) });
        const rendered = render(provide(services, createElement(Name)));

        rendered.rerender(provide(services, createElement(Name)));
        rendered.rerender(provide(services, createElement(Name)));

        expect(rendered.text).toBe("Name 1");
    });

    test("uses other services when they are provided", () => {
        const rendered = render(provide(createServices("Ada"), createElement(Name)));

        rendered.rerender(provide(createServices("Grace"), createElement(Name)));

        expect(rendered.text).toBe("Grace");
    });

    test("gets another service when the component asks for one", () => {
        const IOtherNameService = createService<INameService>("other-name-service");
        const services = new ServiceMap();
        services.registerInstance(INameService, { name: "Ada" });
        services.registerInstance(IOtherNameService, { name: "Grace" });
        const rendered = render(provide(services, createElement(NameFrom, { service: INameService })));

        rendered.rerender(provide(services, createElement(NameFrom, { service: IOtherNameService })));

        expect(rendered.text).toBe("Grace");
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

describe("useObservableValue", () => {
    test("shows the current value, and follows it as it changes", () => {
        const name = new ObservableName("Ada");
        const rendered = render(createElement(ObservedName, { name }));

        expect(rendered.text).toBe("Ada");

        act(() => name.set("Grace"));

        expect(rendered.text).toBe("Grace");
    });

    test("shows a value that changed before the component started listening", () => {
        const name = new ObservableName("Ada");
        function ChangeName(): null {
            useEffect(() => name.set("Grace"), []);
            return null;
        }

        const rendered = render(createElement(Fragment, null, createElement(ChangeName), createElement(ObservedName, { name })));

        expect(rendered.text).toBe("Grace");
    });

    test("follows another observable when it is given one", () => {
        const first = new ObservableName("Ada");
        const second = new ObservableName("Grace");
        const rendered = render(createElement(ObservedName, { name: first }));

        rendered.rerender(createElement(ObservedName, { name: second }));
        act(() => second.set("Edith"));

        expect(rendered.text).toBe("Edith");
        expect(first.listenerCount).toBe(0);
    });

    test("listens once, until the component is removed", () => {
        const name = new ObservableName("Ada");
        const rendered = render(createElement(ObservedName, { name }));

        rendered.rerender(createElement(ObservedName, { name }));
        expect(name.listenerCount).toBe(1);

        rendered.unmount();
        expect(name.listenerCount).toBe(0);
    });
});
