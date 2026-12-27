import { ExpressFactory } from "@shrub/express";
import { ExpressSessionModule } from "../src";

describe("express session module", () => {
    test("app is created after downstream modules have finished configuring", async () => {
        let isConfigured = false;

        await ExpressFactory.useModules([{
            name: "test",
            dependencies: [ExpressSessionModule],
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
