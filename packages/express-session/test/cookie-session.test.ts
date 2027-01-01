import { ExpressFactory, IExpressApplication, IExpressConfiguration } from "@shrub/express";
import request from "supertest";
import { ExpressSessionModule, IExpressSessionConfiguration, ISession } from "../src";

/** Creates an app that answers each path with the session values that are left after its action. */
function createTestApp(actions: { [path: string]: (session: ISession) => void }): Promise<IExpressApplication> {
    return ExpressFactory.useSettings({ "express-cookies": { keys: ["test"] } }).useModules([{
        name: "test",
        dependencies: [ExpressSessionModule],
        configure: ({ config }) => {
            config.get(IExpressSessionConfiguration).useCookieSession({ secure: false });

            for (const path of Object.keys(actions)) {
                config.get(IExpressConfiguration).get(path, (req, res) => {
                    actions[path](req.context.session!);
                    res.json(req.context.session!.values);
                });
            }
        }
    }])
    .create();
}

describe("cookie session", () => {
    test("keeps only what is set after the session is deleted", async () => {
        const browser = request.agent(await createTestApp({
            "/start": session => {
                session.values.user = "Ann";
                session.values.theme = "dark";
            },
            "/restart": session => {
                session.delete();
                session.values.user = "Ben";
            },
            "/show": () => {}
        }));

        await browser.get("/start");
        await browser.get("/restart");
        const response = await browser.get("/show");

        expect(response.body).toEqual({ user: "Ben" });
    });

    test("has no values right after it is deleted", async () => {
        const browser = request.agent(await createTestApp({
            "/start": session => session.values.user = "Ann",
            "/delete": session => session.delete()
        }));

        await browser.get("/start");
        const response = await browser.get("/delete");

        expect(response.body).toEqual({});
    });

    test("removes its cookie when it is deleted", async () => {
        const browser = request.agent(await createTestApp({
            "/start": session => session.values.user = "Ann",
            "/delete": session => session.delete(),
            "/show": () => {}
        }));

        await browser.get("/start");
        const deleted = await browser.get("/delete");
        const shown = await browser.get("/show");

        expect(deleted.status).toBe(200);
        expect(deleted.get("Set-Cookie")[0]).toMatch(/^_sess=; .*expires=Thu, 01 Jan 1970 00:00:00 GMT/);
        expect(shown.body).toEqual({});
    });

    test("sends no cookie when it is deleted in a request without a session", async () => {
        const app = await createTestApp({ "/delete": session => session.delete() });

        const response = await request(app).get("/delete");

        expect(response.status).toBe(200);
        expect(response.get("Set-Cookie")).toBeUndefined();
    });
});
