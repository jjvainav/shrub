import { ModuleLoader } from "@shrub/core";
import { ITasksService, TasksModule } from "../src/example-app/tasks";

async function load(): Promise<ITasksService> {
    const modules = await ModuleLoader.load({
        modules: [TasksModule],
        settings: {
            shell: { getSourceUrl: (module: string) => `/source/${module}` },
            vue: { isServer: true }
        }
    });

    return modules.services.get(ITasksService);
}

describe("tasks service", () => {
    test("can't finish a task that isn't in the list", async () => {
        const service = await load();

        expect(() => service.setFinished({ title: "Buy bread", isFinished: false }, true)).toThrow("doesn't hold this task");
    });

    test("a task needs a title", async () => {
        const service = await load();

        expect(() => service.add("  ")).toThrow("A task needs a title.");
    });

    test("starts with its own data each time it is loaded", async () => {
        const first = await load();
        const count = first.tasks.length;
        first.add("Water the plants");

        const second = await load();
        expect(second.tasks).toHaveLength(count);
    });
});
