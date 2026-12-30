import { IModule, IModuleConfigurator } from "@shrub/core";
import { IVueConfiguration, VueModule } from "@shrub/vue-3";
import { defineComponent, h } from "vue";

const Home = defineComponent({
    render: () => h("main", [
        h("h1", "Shrub"),
        h("p", "Shrub is a TypeScript framework for building Node servers and Vue apps out of modules."),
        h("p", "Each module groups one part of an app. Shrub loads the modules in the right order and gives each class the services it asks for."),
        h("p", h("a", { href: "https://github.com/jjvainav/shrub" }, "See shrub on GitHub"))
    ])
});

/** Puts the home page on screen. */
export class HomeModule implements IModule {
    readonly name = "home";
    readonly dependencies = [VueModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IVueConfiguration).mount(Home);
    }
}
