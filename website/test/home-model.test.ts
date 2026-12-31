/** @jest-environment jsdom */
import { AppRunner } from "../src/home/app-runner";
import { HomeModel } from "../src/home/home-model";
import { exampleModules } from "../src/home/modules";

const names = exampleModules.map(module => module.name);
const getLoaded = (model: HomeModel) => names
    .filter(name => model.isOn(name))
    .sort((lhs, rhs) => model.getPlace(lhs)! - model.getPlace(rhs)!);

describe("home model", () => {
    let model: HomeModel;

    beforeEach(async () => {
        document.body.innerHTML = `<div id="example-app"></div>`;
        model = new HomeModel(new AppRunner({ el: "example-app" }));
        await model.start();
    });

    test("starts with every module on, in the order they were configured", () => {
        expect(getLoaded(model)).toEqual(["vue", "shell", "tasks", "summary", "notes"]);
        expect(names).toEqual(getLoaded(model));
        expect(model.getPlace("vue")).toBe(1);
        expect(model.message).toBe("tasks adds the outlined panel.");
    });

    test("switching a module off leaves the rest on and closes the gap in the order", async () => {
        await model.switchOff("summary");

        expect(getLoaded(model)).toEqual(["vue", "shell", "tasks", "notes"]);
        expect(model.getPlace("notes")).toBe(4);
        expect(model.getPlace("summary")).toBeUndefined();
        expect(model.message).toBe("summary is off. The app started again with its starting data.");
    });

    test("switching tasks off also switches off summary, which needs it", async () => {
        await model.switchOff("tasks");

        expect(getLoaded(model)).toEqual(["vue", "shell", "notes"]);
        expect(model.message).toContain("tasks is off. summary is off too, because it needs tasks.");
    });

    test("switching summary on brings tasks back", async () => {
        await model.switchOff("tasks");
        await model.switchOn("summary");

        expect(getLoaded(model)).toEqual(["vue", "shell", "tasks", "summary", "notes"]);
        expect(model.message).toContain("summary is on. tasks is on too, because summary needs it.");
    });

    test("switching tasks on leaves summary off", async () => {
        await model.switchOff("tasks");
        await model.switchOn("tasks");

        expect(getLoaded(model)).toEqual(["vue", "shell", "tasks", "notes"]);
        expect(model.message).toContain("tasks is on. summary is still off.");
    });

    test("every feature can be off", async () => {
        await model.switchOff("notes");
        await model.switchOff("tasks");

        expect(getLoaded(model)).toEqual(["vue", "shell"]);
    });

    test("picking a module says what is outlined", async () => {
        await model.switchOff("notes");

        model.pick("summary");
        expect(model.picked).toBe("summary");
        expect(model.message).toBe("summary adds the outlined panel.");

        model.pick("notes");
        expect(model.message).toBe("notes is off, so it has no panel to outline.");
    });
});
