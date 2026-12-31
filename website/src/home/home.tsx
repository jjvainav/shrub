import { IModule, IModuleConfigurator } from "@shrub/core";
import { IVueConfiguration, VueModule } from "@shrub/vue-3";
import { defineComponent, onMounted } from "vue";
import { AppRunner } from "./app-runner";
import { HomeModel } from "./home-model";
import { LoadOrder } from "./load-order";
import { ModuleDetails } from "./module-details";
import { ModuleMap } from "./module-map";
import { repositoryUrl } from "./modules";

const Home = defineComponent({
    setup: () => {
        const model = new HomeModel(new AppRunner({ el: "example-app" }));

        onMounted(() => model.start());

        return () => <>
            <header class="page-header">
                <span>Shrub</span>
                <a href={repositoryUrl}>GitHub</a>
            </header>
            <div class="page">
                <main>
                    <h1>Build apps out of independent modules</h1>
                    <p>
                        Shrub is a TypeScript framework for Node servers and Vue apps. The app below is made of separate modules.
                        Switch some off and on, and see how the rest keeps working.
                    </p>
                    <p class="message" role="status">{model.message}</p>
                    <div id="example-app" />
                    <a class="get-started" href={`${repositoryUrl}#get-started`}>Get started</a>
                </main>
                <aside aria-label="Modules">
                    <ModuleMap model={model} />
                    <ModuleDetails model={model} />
                    <LoadOrder model={model} />
                </aside>
            </div>
        </>;
    }
});

/** Puts the home page on screen. */
export class HomeModule implements IModule {
    readonly name = "home";
    readonly dependencies = [VueModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IVueConfiguration).mount(Home);
    }
}
