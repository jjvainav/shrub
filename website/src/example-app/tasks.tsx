import { createService, IModule, IModuleConfigurator, IServiceRegistration, Singleton } from "@shrub/core";
import { useService } from "@shrub/vue-3";
import { defineComponent, reactive, ref } from "vue";
import { IShellConfiguration, ShellModule } from "./shell";

export interface ITask {
    readonly title: string;
    readonly isFinished: boolean;
}

export interface ITasksService {
    readonly tasks: ReadonlyArray<ITask>;
    add(title: string): void;
    setFinished(task: ITask, isFinished: boolean): void;
}

export const ITasksService = createService<ITasksService>("tasks-service");

@Singleton
class TasksService implements ITasksService {
    readonly tasks = reactive<ITask[]>([
        { title: "Water the plants", isFinished: true },
        { title: "Buy bread", isFinished: false },
        { title: "Return the library books", isFinished: false }
    ]);

    add(title: string): void {
        if (!title.trim()) {
            throw new Error("A task needs a title.");
        }

        this.tasks.push({ title: title.trim(), isFinished: false });
    }

    setFinished(task: ITask, isFinished: boolean): void {
        const index = this.tasks.indexOf(task);

        if (index < 0) {
            throw new Error(`The task list doesn't hold this task: ${task.title}.`);
        }

        this.tasks[index] = { ...task, isFinished };
    }
}

const TasksPanel = defineComponent({
    setup: () => {
        const service = useService(ITasksService);
        const title = ref("");

        const add = (event: Event) => {
            event.preventDefault();
            service.add(title.value);
            title.value = "";
        };

        return () => <>
            <ul class="tasks">
                {service.tasks.map((task, index) => (
                    <li key={index}>
                        <label>
                            <input type="checkbox" checked={task.isFinished} onChange={() => service.setFinished(task, !task.isFinished)} />
                            <span>{task.title}</span>
                        </label>
                    </li>
                ))}
            </ul>
            <form class="new-task" onSubmit={add}>
                <input
                    aria-label="New task"
                    placeholder="New task"
                    value={title.value}
                    onInput={event => title.value = (event.target as HTMLInputElement).value} />
                <button disabled={!title.value.trim()}>Add</button>
            </form>
        </>;
    }
});

export class TasksModule implements IModule {
    readonly name = "tasks";
    readonly dependencies = [ShellModule];

    configureServices(registration: IServiceRegistration): void {
        registration.register(ITasksService, TasksService);
    }

    configure({ config }: IModuleConfigurator): void {
        config.get(IShellConfiguration).addPanel({ module: this.name, title: "Tasks", component: TasksPanel });
    }
}
