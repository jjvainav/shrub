import { IModule, IModuleConfigurator } from "@shrub/core";
import { useService } from "@shrub/vue-3";
import { defineComponent } from "vue";
import { IShellConfiguration, ShellModule } from "./shell";
import { ITasksService, TasksModule } from "./tasks";

const SummaryPanel = defineComponent({
    setup: () => {
        const service = useService(ITasksService);

        return () => {
            const finished = service.tasks.filter(task => task.isFinished).length;

            return (
                <dl class="summary">
                    <div><dt>Open</dt><dd>{service.tasks.length - finished}</dd></div>
                    <div><dt>Finished</dt><dd>{finished}</dd></div>
                </dl>
            );
        };
    }
});

export class SummaryModule implements IModule {
    readonly name = "summary";
    readonly dependencies = [ShellModule, TasksModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IShellConfiguration).addPanel({ module: this.name, title: "Summary", component: SummaryPanel });
    }
}
