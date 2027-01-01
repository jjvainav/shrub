import { ExpressFactory, IExpressConfiguration } from "@shrub/express";
import request from "supertest";
import { ExpressSessionModule, IExpressSessionConfiguration } from "../src";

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

    test("app that does not enable the session ignores the session cookies of another app", async () => {
        const app = await ExpressFactory.useModules([{
            name: "test",
            dependencies: [ExpressSessionModule],
            configure: ({ config }) => {
                config.get(IExpressConfiguration).get("/test", (req, res) => {
                    res.json({ hasSession: req.context.session !== undefined });
                });
            }
        }])
        .create();

        const response = await request(app).get("/test").set("Cookie", "_sess=e30=; _sess.sig=signature");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ hasSession: false });
    });

    test("session gets its options from the settings when it is enabled without options", async () => {
        const app = await ExpressFactory.useSettings({
            "express-cookies": { keys: ["test"] },
            "express-session": { cookieName: "from_settings", secure: false }
        })
        .useModules([{
            name: "test",
            dependencies: [ExpressSessionModule],
            configure: ({ config }) => {
                config.get(IExpressSessionConfiguration).useCookieSession();
                config.get(IExpressConfiguration).get("/test", (req, res) => {
                    req.context.session!.values.user = "Ann";
                    res.sendStatus(204);
                });
            }
        }])
        .create();

        const response = await request(app).get("/test");

        expect(response.status).toBe(204);
        expect(response.get("Set-Cookie")[0]).toMatch(/^from_settings=/);
    });
});
