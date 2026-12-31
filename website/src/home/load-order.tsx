import { defineComponent, PropType } from "vue";
import { HomeModel } from "./home-model";
import { exampleModules, listNames } from "./modules";

export const LoadOrder = defineComponent({
    props: {
        model: { type: Object as PropType<HomeModel>, required: true }
    },
    setup: ({ model }) => () => (
        <section class="load-order">
            <h2>Loaded in this order</h2>
            <ol>
                {exampleModules.map(({ dependencies, canSwitchOff, name }) => {
                    const isOn = model.isOn(name);
                    return (
                        <li key={name} class={{ off: !isOn }}>
                            <span class="place">{model.getPlace(name)}</span>
                            <span class="name">{name}</span>
                            <span class="needs">needs {listNames(dependencies)}</span>
                            {canSwitchOff
                                ? <button role="switch" aria-checked={isOn} aria-label={name} onClick={() => isOn ? model.switchOff(name) : model.switchOn(name)} />
                                : <span class="always-on">Always on</span>}
                        </li>
                    );
                })}
            </ol>
        </section>
    )
});
