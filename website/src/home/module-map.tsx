import { defineComponent, PropType } from "vue";
import { HomeModel } from "./home-model";
import { exampleModules, getModule, IExampleModule } from "./modules";

const columns = Math.max(...exampleModules.map(module => module.position.column)) + 1;
const rows = Math.max(...exampleModules.map(module => module.position.row)) + 1;

/** Gets the center of a module on the map, as percentages from the top left. */
function getCenter({ position }: IExampleModule): { readonly x: number, readonly y: number } {
    return {
        x: (position.column + 0.5) / columns * 100,
        y: (rows - position.row - 0.5) / rows * 100
    };
}

export const ModuleMap = defineComponent({
    props: {
        model: { type: Object as PropType<HomeModel>, required: true }
    },
    setup: ({ model }) => () => (
        <section class="module-map">
            <h2>Module map</h2>
            <p>Each module is joined to the ones below that it needs. Pick one to see what it does.</p>
            <div class="map">
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                    {exampleModules.flatMap(module => module.dependencies.map(dependency => {
                        const from = getCenter(module);
                        const to = getCenter(getModule(dependency));
                        return <line key={`${module.name}-${dependency}`} class={{ off: !model.isOn(module.name) }} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />;
                    }))}
                </svg>
                {exampleModules.map(module => {
                    const { x, y } = getCenter(module);
                    return (
                        <button
                            key={module.name}
                            class={{ off: !model.isOn(module.name) }}
                            style={{ left: `${x}%`, top: `${y}%` }}
                            aria-pressed={model.picked === module.name}
                            onClick={() => model.pick(module.name)}>
                            <span class="place">{model.getPlace(module.name) ?? "off"}</span> {module.name}
                        </button>
                    );
                })}
            </div>
        </section>
    )
});
