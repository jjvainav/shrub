import { IModuleCollection, ModuleLoader } from "@shrub/core";
import { IVueAppService, IVueModuleSettings } from "@shrub/vue-3";
import { IShellModuleSettings, IShellService, ShellModule } from "../example-app/shell";
import { exampleModules, getModule } from "./modules";

/** Runs the example app with the modules the page asks for. */
export class AppRunner {
    private modules?: IModuleCollection;

    constructor(private readonly vueSettings: IVueModuleSettings) {
    }

    /** Starts the app with the named modules added to the shell. A running app starts again, because a loaded set of modules can't change. */
    async start(names: ReadonlyArray<string>): Promise<void> {
        if (this.modules) {
            this.modules.services.get(IVueAppService).app.unmount();
            await this.modules.dispose();
        }

        const shellSettings: IShellModuleSettings = { getSourceUrl: name => getModule(name).sourceUrl };
        this.modules = await ModuleLoader.load({
            modules: [ShellModule, ...names.map(name => getModule(name).type)],
            settings: { vue: this.vueSettings, shell: shellSettings }
        });
    }

    /** Gets the names of the loaded modules in the order they were configured. */
    getLoadOrder(): string[] {
        // the loader doesn't say what it loaded, but every feature adds a panel when it is configured
        const alwaysOn = exampleModules.filter(module => !module.canSwitchOff).map(module => module.name);
        return [...alwaysOn, ...this.shell.panels.map(panel => panel.module)];
    }

    outline(name: string): void {
        this.shell.outline(name);
    }

    private get shell(): IShellService {
        if (!this.modules) {
            throw new Error("The example app hasn't started.");
        }

        return this.modules.services.get(IShellService);
    }
}
