import { ModuleConstructor } from "@shrub/core";
import { VueModule } from "@shrub/vue-3";
import { NotesModule } from "../example-app/notes";
import { ShellModule } from "../example-app/shell";
import { SummaryModule } from "../example-app/summary";
import { TasksModule } from "../example-app/tasks";

/** A module of the example app, as the page shows it. */
export interface IExampleModule {
    readonly name: string;
    readonly type: ModuleConstructor;
    readonly dependencies: ReadonlyArray<string>;
    readonly description: string;
    /** Where the module is on the map, counted from the bottom left. */
    readonly position: { readonly column: number, readonly row: number };
    readonly canSwitchOff: boolean;
    /** What the page says when the module is picked while it is on. */
    readonly pickMessage: string;
    readonly sourceUrl: string;
}

export const repositoryUrl = "https://github.com/jjvainav/shrub";

function describeModule(type: ModuleConstructor, details: Pick<IExampleModule, "description" | "canSwitchOff" | "position"> & { readonly pickMessage?: string, readonly source: string }): IExampleModule {
    const { name, dependencies = [] } = new type();
    const { description, canSwitchOff, pickMessage = `${name} adds the outlined panel.`, position, source } = details;

    return {
        name,
        type,
        dependencies: dependencies.map(dependency => new (<ModuleConstructor>dependency)().name),
        description,
        position,
        canSwitchOff,
        pickMessage,
        sourceUrl: `${repositoryUrl}/blob/master/${source}`
    };
}

export const exampleModules: ReadonlyArray<IExampleModule> = [
    describeModule(VueModule, {
        description: "Runs the Vue app. It comes with shrub, in the @shrub/vue-3 package.",
        position: { column: 1, row: 0 },
        canSwitchOff: false,
        pickMessage: "vue runs the app and has no panel to outline.",
        source: "packages/vue-3/src/index.ts"
    }),
    describeModule(ShellModule, {
        description: "Lays out the app, and lets other modules add a panel to it. It doesn't know which modules do.",
        position: { column: 1, row: 1 },
        canSwitchOff: false,
        pickMessage: "shell lays out the whole app, which is outlined.",
        source: "website/src/example-app/shell.tsx"
    }),
    describeModule(TasksModule, {
        description: "Adds a task list, and keeps the tasks in a service that other modules can use.",
        position: { column: 0, row: 2 },
        canSwitchOff: true,
        source: "website/src/example-app/tasks.tsx"
    }),
    describeModule(SummaryModule, {
        description: "Counts open and finished tasks, which it reads from the service in tasks.",
        position: { column: 1, row: 3 },
        canSwitchOff: true,
        source: "website/src/example-app/summary.tsx"
    }),
    describeModule(NotesModule, {
        description: "Adds a quick note. It doesn't use tasks, so it works with or without it.",
        position: { column: 2, row: 2 },
        canSwitchOff: true,
        source: "website/src/example-app/notes.tsx"
    })
];

export function getModule(name: string): IExampleModule {
    const module = exampleModules.find(module => module.name === name);

    if (!module) {
        throw new Error(`The example app has no module named ${name}.`);
    }

    return module;
}

/** Lists the names in a sentence. */
export function listNames(names: ReadonlyArray<string>): string {
    return names.join(", ") || "nothing";
}

/** Gets the names of the modules that depend on the named one directly. */
export function getDependents(name: string): string[] {
    return exampleModules.filter(module => module.dependencies.includes(name)).map(module => module.name);
}
