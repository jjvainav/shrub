import { createConfig, createService, IModule, IModuleConfigurator, IModuleInitializer, IServiceRegistration } from "@shrub/core";
import { IVueConfiguration, useService, VueModule } from "@shrub/vue-3";
import { Component, defineComponent, h, PropType, shallowRef } from "vue";

export interface IPanel {
    /** The name of the module that adds the panel. */
    readonly module: string;
    readonly title: string;
    readonly component: Component;
}

/** Lets other modules add to the shell. */
export interface IShellConfiguration {
    addPanel(panel: IPanel): void;
}

export interface IShellModuleSettings {
    /** Gets the address of a module's source, which the shell links to. */
    readonly getSourceUrl: (module: string) => string;
}

export interface IShellService {
    /** The name of the module whose part of the app is outlined. */
    readonly outlined?: string;
    /** The panels in the order they were added. */
    readonly panels: ReadonlyArray<IPanel>;
    /** Outlines what a module shows: its panel, or the whole app for the shell itself. */
    outline(module: string): void;
}

export const IShellConfiguration = createConfig<IShellConfiguration>();
export const IShellService = createService<IShellService>("shell-service");

const shellName = "shell";

class ShellService implements IShellService {
    private readonly outlinedModule = shallowRef<string>();

    readonly panels: IPanel[] = [];

    get outlined(): string | undefined {
        return this.outlinedModule.value;
    }

    outline(module: string): void {
        this.outlinedModule.value = module;
    }
}

const ShellView = defineComponent({
    props: {
        getSourceUrl: { type: Function as PropType<IShellModuleSettings["getSourceUrl"]>, required: true }
    },
    setup: ({ getSourceUrl }) => {
        const shell = useService(IShellService);

        return () => (
            <div class={["shell", { outlined: shell.outlined === shellName }]}>
                <header>
                    <h2>Example app</h2>
                    <a href={getSourceUrl(shellName)}>Shell source</a>
                </header>
                <div class="panels">
                    {shell.panels.map(({ component, module, title }) => (
                        <section key={module} class={["panel", { outlined: shell.outlined === module }]}>
                            <header>
                                <h3>{title}</h3>
                                <a href={getSourceUrl(module)}>{title} source</a>
                            </header>
                            {h(component)}
                        </section>
                    ))}
                    {!shell.panels.length && <p>No module has added a panel.</p>}
                </div>
            </div>
        );
    }
});

export class ShellModule implements IModule {
    private readonly service = new ShellService();

    readonly name = shellName;
    readonly dependencies = [VueModule];

    initialize({ config }: IModuleInitializer): void {
        config(IShellConfiguration).register(() => ({
            addPanel: panel => this.service.panels.push(panel)
        }));
    }

    configureServices(registration: IServiceRegistration): void {
        registration.registerInstance(IShellService, this.service);
    }

    configure({ config, settings }: IModuleConfigurator): void {
        const { getSourceUrl } = settings as Partial<IShellModuleSettings>;

        if (!getSourceUrl) {
            throw new Error("The shell module needs the getSourceUrl setting.");
        }

        config.get(IVueConfiguration).mount(defineComponent({
            render: () => <ShellView getSourceUrl={getSourceUrl} />
        }));
    }
}
