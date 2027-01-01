import { ExpressFactory, IExpressApplication, IExpressConfiguration } from "@shrub/express";
import { ErrorRequestHandler, RequestHandler, Router } from "express";
import { Readable } from "stream";
import request from "supertest";
import { ExpressSessionModule, ICookieSessionOptions, IExpressSessionConfiguration } from "../src";

interface ITestAppOptions {
    readonly errorHandler?: ErrorRequestHandler;
    readonly hasKeys?: boolean;
    readonly middleware?: RequestHandler;
    readonly session?: ICookieSessionOptions;
}

/** Creates an app where a request to /test changes the session. By default it can't be saved, because the connection is not secure. */
function createTestApp(handler: RequestHandler, options: ITestAppOptions = {}): Promise<IExpressApplication> {
    return ExpressFactory.useSettings({ "express-cookies": { keys: options.hasKeys === false ? undefined : ["test"] } }).useModules([{
        name: "test",
        dependencies: [ExpressSessionModule],
        configure: ({ config }) => {
            const app = config.get(IExpressConfiguration);
            config.get(IExpressSessionConfiguration).useCookieSession(options.session || {});

            if (options.middleware) {
                app.use(options.middleware);
            }

            app.get("/other", (req, res) => res.sendStatus(204));
            app.get("/test", (req, res, next) => {
                req.context.session!.values.user = "Ann";
                handler(req, res, next);
            });

            if (options.errorHandler) {
                app.use(options.errorHandler);
            }
        }
    }])
    .create();
}

function createErrorHandler() {
    return jest.fn<void, Parameters<ErrorRequestHandler>>((err, req, res, next) => {
        res.status(500).json({ message: err.message });
    });
}

describe("session that can't be saved", () => {
    const notSecure = "Cannot send secure cookie over unencrypted connection";

    test.each<[string, string, RequestHandler, ITestAppOptions]>([
        ["the connection is not secure", notSecure, (req, res) => res.json({}), {}],
        ["there are no cookie keys", ".keys required for signed cookies", (req, res) => res.json({}), { hasKeys: false, session: { secure: false } }],
        ["a value can't be turned into JSON", "Do not know how to serialize a BigInt", (req, res) => {
            req.context.session!.values.count = <any>BigInt(1);
            res.json({});
        }, { session: { secure: false } }]
    ])("is passed to the error handler once when %s", async (_, message, handler, options) => {
        const errorHandler = createErrorHandler();
        const app = await createTestApp(handler, { ...options, errorHandler });

        const response = await request(app).get("/test");
        const nextResponse = await request(app).get("/other");

        expect(errorHandler).toHaveBeenCalledTimes(1);
        expect(response.status).toBe(500);
        expect(response.body).toEqual({ message });
        expect(response.get("Set-Cookie")).toBeUndefined();
        expect(nextResponse.status).toBe(204);
    });

    test.each<[string, RequestHandler]>([
        ["a stream", (req, res) => Readable.from(["a", "b"]).pipe(res)],
        ["written by the handler", (req, res) => {
            res.write("a");
            res.end("b");
        }],
        ["an empty stream", (req, res) => Readable.from([]).pipe(res)],
        ["a file", (req, res) => res.sendFile(__filename)],
        ["sent after the handler returns", (req, res) => { setImmediate(() => res.json({})); }]
    ])("is passed to the error handler once when the response is %s", async (_, handler) => {
        const errorHandler = createErrorHandler();
        const app = await createTestApp(handler, { errorHandler });

        const response = await request(app).get("/test");

        expect(errorHandler).toHaveBeenCalledTimes(1);
        expect(response.status).toBe(500);
        expect(response.body).toEqual({ message: notSecure });
    });

    test("is passed to the error handler once when only the headers of a file are requested", async () => {
        const errorHandler = createErrorHandler();
        const app = await createTestApp((req, res) => res.sendFile(__filename), { errorHandler });

        const response = await request(app).head("/test");

        expect(errorHandler).toHaveBeenCalledTimes(1);
        expect(response.status).toBe(500);
    });

    test.each<[string, RequestHandler]>([
        ["a handler responds", (req, res) => res.status(404).json({})],
        ["no handler responds", (req, res, next) => next()],
        ["a handler fails", () => { throw Object.assign(new Error("Not allowed"), { status: 403 }); }]
    ])("gets the 500 of Express when there is no error handler and %s", async (_, handler) => {
        const app = await createTestApp(handler);

        const response = await request(app).get("/test");
        const nextResponse = await request(app).get("/other");

        expect(response.status).toBe(500);
        expect(response.text).toContain(notSecure);
        expect(nextResponse.status).toBe(204);
    });

    test("keeps the other cookies of the response", async () => {
        const app = await createTestApp((req, res) => res.cookie("a", "1").cookie("b", "2").json({}), {
            errorHandler: createErrorHandler(),
            hasKeys: false,
            session: { secure: false }
        });

        const response = await request(app).get("/test");

        expect(response.get("Set-Cookie")).toEqual(["a=1; Path=/", "b=2; Path=/"]);
    });

    test("leaves nothing in the error response about the content it replaces", async () => {
        const app = await createTestApp((req, res) => res.sendFile(__filename, { maxAge: "1y" }), {
            errorHandler: (err, req, res, next) => res.end("Failed")
        });

        const response = await request(app).get("/test").set("Range", "bytes=0-9");

        expect(response.status).toBe(500);

        for (const name of ["Cache-Control", "Content-Length", "Content-Range", "Content-Type", "ETag", "Last-Modified"]) {
            expect(response.get(name)).toBeUndefined();
        }
    });

    test("leaves nothing of a stream in an error response that is sent later", async () => {
        const stream = Readable.from(["a", "b"]);
        const app = await createTestApp((req, res) => stream.pipe(res), {
            errorHandler: (err, req, res, next) => { setTimeout(() => res.json({ isError: true }), 10); }
        });

        const response = await request(app).get("/test");

        expect(response.status).toBe(500);
        expect(response.body).toEqual({ isError: true });
        expect(stream.destroyed).toBe(true);
    });

    test("is passed to the error handler of the router that responds", async () => {
        const router = Router();
        const errorHandler = createErrorHandler();
        router.use((req, res) => res.json({}));
        router.use(((err, req, res, next) => res.status(500).json({ isRouter: true })) as ErrorRequestHandler);
        const app = await createTestApp(router, { errorHandler });

        const response = await request(app).get("/test");

        expect(response.status).toBe(500);
        expect(response.body).toEqual({ isRouter: true });
        expect(errorHandler).not.toHaveBeenCalled();
    });

    test("keeps another replacement of writeHead working", async () => {
        const statuses: number[] = [];
        const app = await createTestApp((req, res) => res.json({}), {
            errorHandler: createErrorHandler(),
            middleware: (req, res, next) => {
                const writeHead = res.writeHead;
                res.writeHead = function () {
                    statuses.push(res.statusCode);
                    return writeHead.apply(res, arguments as any);
                };
                next();
            }
        });

        await request(app).get("/test");

        // called for the response that is given up, and for the one that is sent
        expect(statuses).toEqual([200, 500]);
    });
});
