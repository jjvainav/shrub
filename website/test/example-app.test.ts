import { IModuleCollection, ModuleConstructor, ModuleLoader } from "@shrub/core";
import { IVueAppService } from "@shrub/vue-3";
import { renderToString } from "vue/server-renderer";
import { NotesModule } from "../src/example-app/notes";
import { IShellService, ShellModule } from "../src/example-app/shell";
import { SummaryModule } from "../src/example-app/summary";
import { ITasksService, TasksModule } from "../src/example-app/tasks";

const load = (...modules: ModuleConstructor[]) => ModuleLoader.load({
    modules,
    settings: {
        shell: { getSourceUrl: (module: string) => `/source/${module}` },
        vue: { isServer: true }
    }
});

const render = (modules: IModuleCollection) => renderToString(modules.services.get(IVueAppService).app);
const getPanels = (modules: IModuleCollection) => modules.services.get(IShellService).panels.map(panel => panel.module);

describe("example app", () => {
    test("shows a panel for each feature, with a link to its source", async () => {
        const modules = await load(TasksModule, SummaryModule, NotesModule);
        const html = await render(modules);

        expect(getPanels(modules)).toEqual(["tasks", "summary", "notes"]);
        for (const module of ["shell", "tasks", "summary", "notes"]) {
            expect(html).toContain(`href="/source/${module}"`);
        }
    });

    test("says so when no module has added a panel", async () => {
        expect(await render(await load(ShellModule))).toContain("No module has added a panel.");
    });

    test("summary brings tasks with it", async () => {
        expect(getPanels(await load(SummaryModule))).toEqual(["tasks", "summary"]);
    });

    test("notes works without tasks", async () => {
        const modules = await load(NotesModule);

        expect(getPanels(modules)).toEqual(["notes"]);
        expect(await render(modules)).toContain("<textarea");
    });

    test("summary counts the tasks that were added and finished", async () => {
        const modules = await load(SummaryModule);
        const service = modules.services.get(ITasksService);
        const count = (isFinished: boolean) => service.tasks.filter(task => task.isFinished === isFinished).length;
        const [open, finished] = [count(false), count(true)];

        service.add("Water the plants");
        service.add("Buy bread");
        service.setFinished(service.tasks[service.tasks.length - 1], true);

        const html = await render(modules);
        expect(html).toContain(`<dt>Open</dt><dd>${open + 1}</dd>`);
        expect(html).toContain(`<dt>Finished</dt><dd>${finished + 1}</dd>`);
    });

    test("outlines the panel of a module, or the whole app for the shell", async () => {
        const modules = await load(TasksModule, NotesModule);
        const shell = modules.services.get(IShellService);

        shell.outline("notes");
        expect((await render(modules)).match(/<\w+ class="[^"]*outlined">.*?<\/h\d>/g)).toEqual([expect.stringContaining("Notes")]);

        shell.outline("shell");
        expect((await render(modules)).match(/<\w+ class="[^"]*outlined">.*?<\/h\d>/g)).toEqual([expect.stringContaining("Example app")]);
    });

    test("can't finish a task that isn't in the list", async () => {
        const service = (await load(TasksModule)).services.get(ITasksService);

        expect(() => service.setFinished({ title: "Buy bread", isFinished: false }, true)).toThrow("doesn't hold this task");
    });

    test("the shell needs to know where the source is", async () => {
        await expect(ModuleLoader.load({ modules: [ShellModule], settings: { vue: { isServer: true } } })).rejects.toThrow("getSourceUrl");
    });

    test("a task needs a title", async () => {
        const service = (await load(TasksModule)).services.get(ITasksService);

        expect(() => service.add("  ")).toThrow("A task needs a title.");
    });

    test("starts with its own data each time it is loaded", async () => {
        const first = (await load(TasksModule)).services.get(ITasksService);
        const count = first.tasks.length;
        first.add("Water the plants");

        const second = (await load(TasksModule)).services.get(ITasksService);
        expect(second.tasks).toHaveLength(count);
    });
});
