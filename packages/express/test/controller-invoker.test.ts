import { ModuleLoader } from "@shrub/core";
import { AsyncLocalStorage } from "async_hooks";
import { NextFunction, Request, RequestHandler, Response } from "express";
import * as fs from "fs";
import * as path from "path";
import createError, { HttpError } from "http-errors";
import { Readable } from "stream";
import { buffer } from "stream/consumers";
import { ControllerErrorRequestHandler, ControllerInvoker, ControllerRequestHandler, ExpressModule, Get, IControllerInvokerService, IControllerResponse, ICreateControllerInvokerOptions, IExpressConfiguration, Route } from "../src";

interface IInvokerTestContext extends IControllerInvokerService {
}

interface IFileResult {
    readonly contentType: string;
    readonly stream: Readable;
}

const expectedToken = "valid_token";
const userStorage = new AsyncLocalStorage<string>();
const tokenMiddleware = (token: string) => (req: Request, res: Response, next: NextFunction) => {
    // this middleware is used to test injecting a token into the request before the applicatin's request pipeline is invoked
    Object.defineProperty(req, "token", { value: token });
    next();
};

function createTestContext(): Promise<IInvokerTestContext> {
    return new Promise(resolve => ModuleLoader.useModules([{
        name: "test",
        dependencies: [ExpressModule],
        configure: ({ config, services }) => {
            const service = services.get(IControllerInvokerService);

            config.get(IExpressConfiguration).use((req, res, next) => {
                // the tests expect the token to be injected prior to getting here
                Object.defineProperty(req, "isAuthenticated", { value: (<any>req).token === expectedToken });
                next();
            });

            resolve({ createControllerInvoker: service.createControllerInvoker.bind(service) });
        }
    }])
    .load());
}

function isHttpError(err: unknown): err is HttpError {
    return (<HttpError>err).status !== undefined && (<HttpError>err).statusCode !== undefined;
}

function authorize(): RequestHandler {
    return (req, __, next) => {
        // authorize any authenticated request
        if (!(<any>req).isAuthenticated) {
            return next(createError(401));
        }

        next();
    };
}

describe("invoker", () => {
    let context: IInvokerTestContext;

    beforeEach(async () => {
        context = await createTestContext();
    });

    test("for basic GET action", async () => {
        const invoker = context.createControllerInvoker(FooControllerInvoker);

        const result = await invoker.getFoo();
        
        expect(result).toBe("foo");
    });

    test("for basic GET action that uses query string", async () => {
        const invoker = context.createControllerInvoker(FooControllerInvoker);

        const result = await invoker.getFoo("bar");
        
        expect(result).toBe("foobar");
    });

    test("for basic GET action that requires a url param", async () => {
        const invoker = context.createControllerInvoker(FooControllerInvoker);

        const result = await invoker.getFooById(1);
        
        expect(result).toBe("foo1");
    });

    test("for basic GET action that fails due to action specific middleware", async () => {
        const invoker = context.createControllerInvoker(FooControllerInvoker);

        try {
            await invoker.getSecureFoo();
            fail();
        }
        catch (err) {
            if (isHttpError(err)) {
                expect(err.statusCode).toBe(401);
            }
            else {
                fail("Unexpected error.");
            }
        }
    });

    test("for basic GET action that succeeds when preparing a request before invoking an action", async () => {
        const invoker = context.createControllerInvoker(FooControllerInvoker, {
            // this will inject the token and 
            prepare: tokenMiddleware(expectedToken)
        });

        const result = await invoker.getSecureFoo();

        expect(result).toBe("foo");
    });

    test("for basic GET action that attempts a retry after a failed action", async () => {
        // first use an invalid token
        let token = "invalid_token";
        const invoker = context.createControllerInvoker(FooControllerInvoker, {
            prepare: (req, res, next) => tokenMiddleware(token)(req, res, next),
            error: (err, req, res, next, retry, retryCount) => {
                // only allow a single retry
                if (!retryCount && isHttpError(err) && err.statusCode === 401) {
                    // reset the token to a valid one
                    token = expectedToken;
                    retry();
                }
                else {
                    // unexpected, pass it down
                    next(err);
                }
            }
        });

        const result = await invoker.getSecureFoo();

        expect(result).toBe("foo");
    });

    test("for basic GET action that fails during retry", async () => {
        // first use an invalid token
        let token = "invalid_token";
        let totalRetryCount = 0;
        const invoker = context.createControllerInvoker(FooControllerInvoker, {
            prepare: (req, res, next) => tokenMiddleware(token)(req, res, next),
            error: (err, req, res, next, retry, retryCount) => {
                totalRetryCount = retryCount;

                // only allow a single retry
                if (retryCount < 2 && isHttpError(err) && err.statusCode === 401) {
                    if (retryCount === 1) {
                        // reset the token to a valid one
                        token = expectedToken;
                    }

                    // this will keep track of the total number of retries that were attempted
                    totalRetryCount++;
                    retry();
                }
                else {
                    // unexpected, pass it down
                    next(err);
                }
            }
        });

        const result = await invoker.getSecureFoo();

        expect(result).toBe("foo");
        expect(totalRetryCount).toBe(2);
    });

    test("for GET action where data is written to the response as a stream", async () => {
        const invoker = context.createControllerInvoker(FooControllerInvoker);
        
        const result = await invoker.getFile();
        const data = await buffer(result.stream);

        expect(result.contentType).toBe("image/png");
        // this will be the length of the files/test.png file
        expect(data.byteLength).toBe(166214);
    });

    test.each<["prepare" | "handler"]>([["prepare"], ["handler"]])("for GET action that uses the async context in which %s invoked next", async name => {
        const invoker = context.createControllerInvoker(FooControllerInvoker, {
            [name]: (req: Request, res: Response, next: NextFunction) => userStorage.run("foo user", next)
        });

        const result = await invoker.getUser();

        expect(result).toBe("foo user");
    });

    describe("error from a function given to the invoker", () => {
        const error = new Error("Accounts unavailable.");
        const throwError = () => { throw error; };
        const throwUndefined = () => { throw undefined; };
        const retryOnce: ControllerErrorRequestHandler = async (err, req, res, next, retry, retryCount) => {
            await new Promise(resolve => setTimeout(resolve, 1));
            return retryCount ? next(err) : retry();
        };
        const waitForSecondRun = () => new Promise(resolve => setTimeout(resolve, 20));

        test.each<[string, ICreateControllerInvokerOptions]>([
            ["prepare throws", { prepare: throwError }],
            ["an async prepare throws", { prepare: async () => throwError() }],
            ["handler throws", { handler: throwError }],
            ["an async handler throws", { handler: async () => throwError() }]
        ])("rejects the action when %s", async (_, options) => {
            const invoker = context.createControllerInvoker(FooControllerInvoker, options);

            await expect(invoker.getFoo()).rejects.toBe(error);
        });

        test.each<[string, "prepare" | "handler", ControllerRequestHandler]>([
            ["prepare throws", "prepare", throwUndefined],
            ["prepare rejects with", "prepare", () => Promise.reject()],
            ["handler throws", "handler", throwUndefined],
            ["handler rejects with", "handler", () => Promise.reject()]
        ])("rejects the action with an error when %s undefined", async (_, name, handler) => {
            const invoker = context.createControllerInvoker(FooControllerInvoker, { [name]: handler });

            await expect(invoker.getFoo()).rejects.toThrow(`The ${name} function failed with a value that is not an error: undefined`);
        });

        test.each<[string, ControllerErrorRequestHandler]>([
            ["throws", throwError],
            ["is async and throws", async () => throwError()],
            ["invokes next", (err, req, res, next) => next(error)]
        ])("rejects the action when a controller method fails and error %s", async (_, handleError) => {
            const invoker = context.createControllerInvoker(FooControllerInvoker, { error: handleError });

            await expect(invoker.getFailedFoo()).rejects.toBe(error);
            await expect(invoker.getFailedFooAsync()).rejects.toBe(error);
        });

        test.each<[string, ControllerRequestHandler]>([
            ["throws", async (req, res, next) => { next(); throw error; }],
            ["invokes next with an error", (req, res, next) => { next(); next(error); }]
        ])("rejects the action without a retry when prepare invokes next and then %s", async (_, prepare) => {
            const handler = jest.fn<void, Parameters<ControllerRequestHandler>>((req, res, next) => next());
            const handleError = jest.fn<void | Promise<void>, Parameters<ControllerErrorRequestHandler>>(retryOnce);
            const invoker = context.createControllerInvoker(FooControllerInvoker, { prepare, handler, error: handleError });

            await expect(invoker.getFoo()).rejects.toBe(error);
            await waitForSecondRun();
            expect(handleError).not.toHaveBeenCalled();
            expect(handler).toHaveBeenCalledTimes(1);
        });

        test.each<[string, ControllerRequestHandler]>([
            ["throws", (req, res, next) => { next(error); throw new Error("Thrown after the first error."); }],
            ["invokes next", (req, res, next) => { next(error); next(); }]
        ])("is the only one that counts when prepare fails and then %s", async (_, failTwice) => {
            let hasFailed = false;
            const handler = jest.fn<void, Parameters<ControllerRequestHandler>>((req, res, next) => next());
            const handleError = jest.fn<void | Promise<void>, Parameters<ControllerErrorRequestHandler>>(retryOnce);
            const invoker = context.createControllerInvoker(FooControllerInvoker, {
                prepare: (req, res, next) => {
                    if (hasFailed) {
                        return next();
                    }

                    hasFailed = true;
                    return failTwice(req, res, next);
                },
                handler,
                error: handleError
            });

            await expect(invoker.getFoo()).resolves.toBe("foo");
            expect(handleError.mock.calls.map(([err]) => err)).toEqual([error]);
            expect(handler).toHaveBeenCalledTimes(1);
        });

        test("runs the action once when prepare invokes next twice", async () => {
            const handler = jest.fn<void, Parameters<ControllerRequestHandler>>((req, res, next) => next());
            const invoker = context.createControllerInvoker(FooControllerInvoker, { prepare: (req, res, next) => { next(); next(); }, handler });

            await expect(invoker.getFoo()).resolves.toBe("foo");
            await waitForSecondRun();
            expect(handler).toHaveBeenCalledTimes(1);
        });

        test("rejects the action with an error when prepare invokes next with a string", async () => {
            const invoker = context.createControllerInvoker(FooControllerInvoker, { prepare: (req, res, next) => next("route") });

            await expect(invoker.getFoo()).rejects.toThrow("The prepare function failed with a value that is not an error: route");
        });

        test("rejects the action with an error when error invokes next with a string", async () => {
            const invoker = context.createControllerInvoker(FooControllerInvoker, { error: (err, req, res, next) => next("route") });

            await expect(invoker.getSecureFoo()).rejects.toThrow("The error function failed with a value that is not an error: route");
        });

        test("leaves the response as it is when an async handler throws after the controller responded", async () => {
            const handleError = jest.fn<void, Parameters<ControllerErrorRequestHandler>>((err, req, res, next, retry) => { retry(); });
            const invoker = context.createControllerInvoker(FooControllerInvoker, {
                handler: async (req, res, next) => {
                    next();
                    throw error;
                },
                error: handleError
            });

            await expect(invoker.getFoo()).resolves.toBe("foo");
            expect(handleError).not.toHaveBeenCalled();
        });

        test("rejects the action with an error when error throws undefined", async () => {
            const invoker = context.createControllerInvoker(FooControllerInvoker, { error: throwUndefined });

            await expect(invoker.getSecureFoo()).rejects.toThrow("The error function failed with a value that is not an error: undefined");
        });

        test("rejects the action with the error of the request when error invokes next without one", async () => {
            const invoker = context.createControllerInvoker(FooControllerInvoker, { error: (err, req, res, next) => next() });

            await expect(invoker.getSecureFoo()).rejects.toMatchObject({ statusCode: 401 });
        });

        test("can be retried when prepare throws", async () => {
            let shouldThrow = true;
            const invoker = context.createControllerInvoker(FooControllerInvoker, {
                prepare: (req, res, next) => {
                    if (shouldThrow) {
                        shouldThrow = false;
                        throw error;
                    }

                    next();
                },
                error: (err, req, res, next, retry) => { retry(); }
            });

            await expect(invoker.getFoo()).resolves.toBe("foo");
        });
    });
});

@Route("/foo")
class FooController {
    @Get("/")
    getFoo(req: Request, res: Response, next: NextFunction): void {
        let foo = "foo";

        if (req.query.concat) {
            foo = foo + req.query.concat;
        }

        res.json({ foo });
    }

    @Get("/file")
    getFile(req: Request, res: Response, next: NextFunction): void {
        // invoking pipe against the Response will pass a Readable stream as the response data
        const stream = fs.createReadStream(path.join(__dirname, "files/test.png"));

        res.setHeader("Content-Type", "image/png");

        stream.pipe(res);
        stream.on("error", err => next(err));
    }

    // these need to come before getFooById so their routes get registered first
    @Get("/secure", authorize())
    getSecureFoo(req: Request, res: Response, next: NextFunction): void {
        res.json({ foo: "foo" });
    }

    @Get("/user")
    getUser(req: Request, res: Response, next: NextFunction): void {
        res.json({ user: userStorage.getStore() });
    }

    @Get("/failed")
    getFailedFoo(req: Request, res: Response, next: NextFunction): void {
        throw new Error("Failed.");
    }

    @Get("/failed-async")
    async getFailedFooAsync(req: Request, res: Response, next: NextFunction): Promise<void> {
        throw new Error("Failed.");
    }

    @Get("/:id")
    getFooById(req: Request, res: Response, next: NextFunction): void {
        res.json({ foo: "foo" + req.params.id });
    }
}

class FooControllerInvoker extends ControllerInvoker {
    getFile(): Promise<IFileResult> {
        return this.invokeAction({
            controller: FooController,
            method: "GET",
            path: "/foo/file"
        })
        .then(response => ({
            contentType: response.getHeader("Content-Type") as string,
            // data will be a Readable stream
            stream: response.data
        }));
    }

    getFoo(concat?: string): Promise<string> {
        let path = "/foo";

        if (concat) {
            path = `${path}?concat=${concat}`;
        }

        return this.invokeAction({
            controller: FooController,
            method: "GET",
            path
        })
        .then(response => response.data.foo);
    }

    getFooById(id: number): Promise<string> {
        return this.invokeAction({
            controller: FooController,
            method: "GET",
            path: `/foo/${id}`
        })
        .then(response => response.data.foo);
    }

    getFailedFoo(): Promise<IControllerResponse> {
        return this.invokeAction({
            controller: FooController,
            method: "GET",
            path: "/foo/failed"
        });
    }

    getFailedFooAsync(): Promise<IControllerResponse> {
        return this.invokeAction({
            controller: FooController,
            method: "GET",
            path: "/foo/failed-async"
        });
    }

    getUser(): Promise<string> {
        return this.invokeAction({
            controller: FooController,
            method: "GET",
            path: "/foo/user"
        })
        .then(response => response.data.user);
    }

    getSecureFoo(): Promise<string> {
        return this.invokeAction({
            controller: FooController,
            method: "GET",
            path: "/foo/secure"
        })
        .then(response => response.data.foo);
    }
}