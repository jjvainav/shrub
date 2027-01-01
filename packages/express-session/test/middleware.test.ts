import { ExpressFactory, IExpressApplication, IExpressConfiguration } from "@shrub/express";
import { RequestHandler } from "express";
import request from "supertest";
import { ExpressSessionModule, ICookieSessionOptions, IExpressSessionConfiguration } from "../src";

/** Creates an app where a request to /test is answered by the handler. */
function createTestApp(keys: string[] | undefined, options: ICookieSessionOptions, handler: RequestHandler): Promise<IExpressApplication> {
    return ExpressFactory.useSettings({ "express-cookies": { keys } }).useModules([{
        name: "test",
        dependencies: [ExpressSessionModule],
        configure: ({ config }) => {
            config.get(IExpressSessionConfiguration).useCookieSession(options);
            config.get(IExpressConfiguration).get("/test", handler);
        }
    }])
    .create();
}

/** Changes the session and responds. The two cookies of its own make Set-Cookie an array, which a failing save can add to. */
const respond: RequestHandler = (req, res) => {
    req.context.session!.values.user = "Ann";
    res.cookie("a", "1").cookie("b", "2").status(201).json({ user: "Ann" });
};

const waitAndRespond: RequestHandler = async (req, res, next) => {
    await new Promise(resolve => setImmediate(resolve));
    respond(req, res, next);
};

describe.each<[string, string, string[] | undefined, ICookieSessionOptions]>([
    ["the connection is not secure", "Cannot send secure cookie over unencrypted connection", ["test"], {}],
    ["there are no cookie keys", ".keys required for signed cookies", undefined, { secure: false }]
])("session that can't be saved because %s", (_, reason, keys, options) => {
    afterEach(() => jest.restoreAllMocks());

    test.each([
        ["a plain handler", respond],
        ["a handler that waits first", waitAndRespond]
    ])("is reported, and the response of %s is sent without the session cookie", async (_, handler) => {
        const emitWarning = jest.spyOn(process, "emitWarning").mockImplementation(() => {});
        const app = await createTestApp(keys, options, handler);

        const response = await request(app).get("/test");
        const nextResponse = await request(app).get("/test");

        for (const each of [response, nextResponse]) {
            expect(each.status).toBe(201);
            expect(each.body).toEqual({ user: "Ann" });
            expect(each.get("Set-Cookie")).toEqual(["a=1; Path=/", "b=2; Path=/"]);
        }

        expect(emitWarning.mock.calls).toEqual([
            [`The session was not saved. Error: ${reason}`],
            [`The session was not saved. Error: ${reason}`]
        ]);
    });

    test("sends no cookie when the response has none of its own", async () => {
        const emitWarning = jest.spyOn(process, "emitWarning").mockImplementation(() => {});
        const app = await createTestApp(keys, options, (req, res) => {
            req.context.session!.values.user = "Ann";
            res.sendStatus(204);
        });

        const response = await request(app).get("/test");

        expect(response.status).toBe(204);
        expect(response.get("Set-Cookie")).toBeUndefined();
        expect(emitWarning.mock.calls).toEqual([[`The session was not saved. Error: ${reason}`]]);
    });
});
