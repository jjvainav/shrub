/** @jest-environment jsdom */
import { ModuleLoader } from "@shrub/core";
import { nextTick } from "vue";
import { HomeModule } from "../src/home/home";

const getText = (selector: string) => Array.from(document.querySelectorAll(selector), element => element.textContent);

async function click(selector: string): Promise<void> {
    document.querySelector<HTMLElement>(selector)!.click();
    // starting the app again takes several steps
    await new Promise(resolve => setTimeout(resolve));
    await nextTick();
}

describe("home page", () => {
    beforeEach(async () => {
        document.body.innerHTML = `<div id="app"></div>`;
        await ModuleLoader.load([HomeModule]);
        await new Promise(resolve => setTimeout(resolve));
    });

    test("switching a module takes its panel away and brings it back", async () => {
        expect(getText(".panel h3")).toEqual(["Tasks", "Summary", "Notes"]);

        await click("[role=switch][aria-label=tasks]");
        expect(getText(".panel h3")).toEqual(["Notes"]);

        await click("[role=switch][aria-label=summary]");
        expect(getText(".panel h3")).toEqual(["Tasks", "Summary", "Notes"]);
    });

    test("finishing a task changes the summary", async () => {
        const [open, finished] = getText(".summary dd").map(Number);

        await click(".tasks input:not(:checked)");
        expect(getText(".summary dd").map(Number)).toEqual([open - 1, finished + 1]);
    });

    test("picking a module outlines its panel, also after a switch", async () => {
        await click(".map button:last-child");
        expect(getText(".outlined h3")).toEqual(["Notes"]);

        await click("[role=switch][aria-label=tasks]");
        expect(getText(".outlined h3")).toEqual(["Notes"]);
    });
});
