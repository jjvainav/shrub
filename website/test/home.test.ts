/** @jest-environment jsdom */
import { ModuleLoader } from "@shrub/core";
import { HomeModule } from "../src/home/home";

const getText = (selector: string) => Array.from(document.querySelectorAll(selector), element => element.textContent);

/** Waits until the example app has started and the page shows it. */
const waitForPage = () => new Promise(resolve => setTimeout(resolve));

async function click(selector: string, text = ""): Promise<void> {
    const elements = Array.from(document.querySelectorAll<HTMLElement>(selector));
    elements.find(element => element.textContent!.includes(text))!.click();
    await waitForPage();
}

describe("home page", () => {
    beforeEach(async () => {
        document.body.innerHTML = `<div id="app"></div>`;
        await ModuleLoader.load([HomeModule]);
        await waitForPage();
    });

    test("switching a module takes its panel away and brings it back", async () => {
        expect(getText(".panel h3")).toEqual(["Tasks", "Summary", "Notes"]);

        await click("[role=switch][aria-label=tasks]");
        expect(getText(".panel h3")).toEqual(["Notes"]);

        await click("[role=switch][aria-label=summary]");
        expect(getText(".panel h3")).toEqual(["Tasks", "Summary", "Notes"]);
    });

    test("switching a module unmounts the app that was running", async () => {
        // Vue warns when an app is mounted where another one still is
        const warn = jest.spyOn(console, "warn");

        await click("[role=switch][aria-label=tasks]");
        expect(warn).not.toHaveBeenCalled();
    });

    test("finishing a task changes the summary", async () => {
        const [open, finished] = getText(".summary dd").map(Number);

        await click(".tasks input:not(:checked)");
        expect(getText(".summary dd").map(Number)).toEqual([open - 1, finished + 1]);
    });

    test("picking a module outlines its panel, also after a switch", async () => {
        await click(".map button", "notes");
        expect(getText(".outlined h3")).toEqual(["Notes"]);

        await click("[role=switch][aria-label=tasks]");
        expect(getText(".outlined h3")).toEqual(["Notes"]);
    });
});
