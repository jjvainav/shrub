import { IModule, IModuleConfigurator } from "@shrub/core";
import { defineComponent, ref } from "vue";
import { IShellConfiguration, ShellModule } from "./shell";

const NotesPanel = defineComponent({
    setup: () => {
        const note = ref("The spare key is with the neighbors.");

        return () => (
            <textarea
                aria-label="Note"
                class="note"
                rows={3}
                value={note.value}
                onInput={event => note.value = (event.target as HTMLTextAreaElement).value} />
        );
    }
});

export class NotesModule implements IModule {
    readonly name = "notes";
    readonly dependencies = [ShellModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IShellConfiguration).addPanel({ module: this.name, title: "Notes", component: NotesPanel });
    }
}
