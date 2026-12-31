import { defineComponent, PropType } from "vue";
import { HomeModel } from "./home-model";
import { exampleModules, getDependents } from "./modules";

const listNames = (names: ReadonlyArray<string>) => names.join(", ") || "nothing";

/** Describes the picked module. The descriptions overlap, so the height stays that of the longest. */
export const ModuleDetails = defineComponent({
    props: {
        model: { type: Object as PropType<HomeModel>, required: true }
    },
    setup: ({ model }) => () => (
        <div class="module-details">
            {exampleModules.map(({ dependencies, description, name, sourceUrl }) => (
                <section key={name} class={{ picked: model.picked === name }}>
                    <h2>{name}</h2>
                    <p>{description}</p>
                    <dl>
                        <div><dt>Needs</dt><dd>{listNames(dependencies)}</dd></div>
                        <div><dt>Needed by</dt><dd>{listNames(getDependents(name))}</dd></div>
                    </dl>
                    <a href={sourceUrl}>See the source of {name}</a>
                </section>
            ))}
        </div>
    )
});
