import { reactive } from "vue";
import { AppRunner } from "./app-runner";
import { exampleModules, getDependents, getModule } from "./modules";

const restartedMessage = "The app started again with its starting data.";

/** What the page shows about the example app, and what a visitor can do with it. */
export class HomeModel {
    private readonly state = reactive({
        loadOrder: <string[]>[],
        message: "",
        picked: "tasks"
    });

    constructor(private readonly app: AppRunner) {
    }

    /** Says what is outlined for the picked module, or what a switch just did. */
    get message(): string {
        return this.state.message;
    }

    get picked(): string {
        return this.state.picked;
    }

    async start(): Promise<void> {
        await this.load(exampleModules.map(module => module.name));
        this.pick(this.picked);
    }

    /** Gets the module's place in the load order, starting at 1; undefined if the module is off. */
    getPlace(name: string): number | undefined {
        return this.state.loadOrder.indexOf(name) + 1 || undefined;
    }

    isOn(name: string): boolean {
        return this.state.loadOrder.includes(name);
    }

    pick(name: string): void {
        this.state.picked = name;
        this.app.outline(name);
        this.state.message = this.isOn(name) ? getModule(name).pickMessage : `${name} is off, so it has no panel to outline.`;
    }

    /** Switches a module on, with the modules it needs. */
    async switchOn(name: string): Promise<void> {
        const added = this.withRelated(name, other => getModule(other).dependencies).filter(other => !this.isOn(other));
        await this.load([...this.state.loadOrder, ...added]);

        this.state.message = [
            `${name} is on.`,
            ...added.filter(other => other !== name).map(other => `${other} is on too, because ${name} needs it.`),
            ...getDependents(name).filter(other => !this.isOn(other)).map(other => `${other} is still off.`),
            restartedMessage
        ].join(" ");
    }

    /** Switches a module off, with the modules that need it. */
    async switchOff(name: string): Promise<void> {
        const removed = this.withRelated(name, getDependents).filter(other => this.isOn(other));
        await this.load(this.state.loadOrder.filter(other => !removed.includes(other)));

        this.state.message = [
            `${name} is off.`,
            ...removed.filter(other => other !== name).map(other => `${other} is off too, because it needs ${name}.`),
            restartedMessage
        ].join(" ");
    }

    private async load(names: ReadonlyArray<string>): Promise<void> {
        await this.app.start(exampleModules.filter(module => module.canSwitchOff && names.includes(module.name)).map(module => module.name));
        this.app.outline(this.picked);
        this.state.loadOrder = this.app.getLoadOrder();
    }

    /** Gets a module and every module reached from it by following a relationship. */
    private withRelated(name: string, getRelated: (name: string) => ReadonlyArray<string>): string[] {
        const names = new Set([name]);

        // a name added to the set while it is being read is read too
        for (const reached of names) {
            getRelated(reached).forEach(related => names.add(related));
        }

        return [...names];
    }
}
