import { ExpressFactory } from "@shrub/express";
import { ExpressTracingModule } from "../src";

describe("express tracing module", () => {
    test("app is created after downstream modules have finished configuring", async () => {
        let isConfigured = false;

        await ExpressFactory.useModules([{
            name: "test",
            dependencies: [ExpressTracingModule],
            configure: async ({ next }) => {
                await new Promise(resolve => setTimeout(resolve, 10));
                isConfigured = true;
                await next();
            }
        }])
        .create();

        expect(isConfigured).toBe(true);
    });
});
