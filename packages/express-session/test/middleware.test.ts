import { ExpressFactory, IExpressApplication, IExpressConfiguration } from "@shrub/express";
import { RequestHandler } from "express";
import request from "supertest";
import { ExpressSessionModule, ICookieSessionOptions, IExpressSessionConfiguration } from "../src";

const notSecureMessage = "Cannot send secure cookie over unencrypted connection";

/** Creates an app where a request to /test changes the session. */
function createTestApp(handler: RequestHandler, options: ICookieSessionOptions, keys?: string[]): Promise<IExpressApplication> {
    return ExpressFactory.useSettings({ "express-cookies": { keys } }).useModules([{
        name: "test",
        dependencies: [ExpressSessionModule],
        configure: ({ config }) => {
            config.get(IExpressSessionConfiguration).useCookieSession(options);
            config.get(IExpressConfiguration).get("/test", (req, res, next) => {
                req.context.session!.values.user = "Ann";
                handler(req, res, next);
            });
        }
    }])
    .create();
}

describe("session that can't be saved", () => {
    let consoleError: jest.SpyInstance;

    beforeEach(() => {
        consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        consoleError.mockRestore();
    });

    async function expectLoggedAndSentWithoutChanges(app: IExpressApplication, message: string): Promise<void> {
        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ id: 1 });
        expect(response.get("Set-Cookie")).toBeUndefined();
        expect(consoleError).toHaveBeenCalledTimes(1);
        expect(consoleError).toHaveBeenCalledWith(expect.objectContaining({ message }));
    }

    test("is logged and the response is sent without its changes when the connection is not secure", async () => {
        const app = await createTestApp((req, res) => res.json({ id: 1 }), { secure: true }, ["test"]);

        await expectLoggedAndSentWithoutChanges(app, notSecureMessage);
    });

    test("is logged and the response is sent without its changes when there are no cookie keys", async () => {
        const app = await createTestApp((req, res) => res.json({ id: 1 }), { secure: false });

        await expectLoggedAndSentWithoutChanges(app, ".keys required for signed cookies");
    });

    test("is logged and the response is sent without its changes when a value can't be turned into JSON", async () => {
        const app = await createTestApp((req, res) => {
            req.context.session!.values.count = <any>BigInt(1);
            res.json({ id: 1 });
        }, { secure: false }, ["test"]);

        await expectLoggedAndSentWithoutChanges(app, "Do not know how to serialize a BigInt");
    });

    test("is logged and the response is sent without its changes after the handler has returned", async () => {
        const app = await createTestApp((req, res) => { setImmediate(() => res.json({ id: 1 })); }, { secure: true }, ["test"]);

        await expectLoggedAndSentWithoutChanges(app, notSecureMessage);
    });

    test("leaves the app's other cookies as they are when its own was already added", async () => {
        // the session's cookie is only added before the save fails when there are no keys, and the response has several cookies
        const app = await createTestApp((req, res) => res.cookie("a", "1").cookie("b", "2").json({}), { secure: false });

        const response = await request(app).get("/test");

        expect(response.get("Set-Cookie")).toEqual(["a=1; Path=/", "b=2; Path=/"]);
    });
});
