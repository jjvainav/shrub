import createError from "http-errors";
import request from "supertest";
import { AuthenticationVerifyResult, IAuthenticationHandler, IChallengeResult } from "../src/authentication";
import { identityMiddleware } from "../src/identity";
import { createTestApp, errors, ITestResponse } from "./app";

describe("identity", () => {
    test("identity middleware with authenticated user", async () => {
        const app = await createTestApp([{
            scheme: "test",
            authenticate: (context, result) => result.success({ id: "1", scope: "read" })
        }]);

        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
        expect((<ITestResponse>response.body).isAuthenticated).toBe(true);
        expect((<ITestResponse>response.body).scheme).toBe("test");
        expect((<ITestResponse>response.body).claims.id).toBe("1");
        expect((<ITestResponse>response.body).claims.scope).toBe("read");
    });

    test("identity middleware with no authentication handlers", async () => {
        const app = await createTestApp([]);
        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
        expect((<ITestResponse>response.body).isAuthenticated).toBe(false);
        expect((<ITestResponse>response.body).scheme).toBeUndefined();
        expect((<ITestResponse>response.body).claims).toBeUndefined();
    });

    test("identity middleware with authentication handler that fails", async () => {
        const app = await createTestApp([{
            scheme: "test",
            authenticate: (context, result) => result.fail("Testing"),
            challenge: (context, result) => result.send(createError(400))
        }]);

        const response = await request(app).get("/test");

        expect(response.status).toBe(400);
    });    

    test("identity middleware with multiple authentication handlers", async () => {
        const app = await createTestApp([
            {
                scheme: "foo",
                authenticate: (context, result) => result.skip()
            },
            {
                scheme: "bar",
                authenticate: (context, result) => result.success({ id: "1", scope: "read" })
            }
        ]);

        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
        expect((<ITestResponse>response.body).isAuthenticated).toBe(true);
        expect((<ITestResponse>response.body).scheme).toBe("bar");
        expect((<ITestResponse>response.body).claims.id).toBe("1");
        expect((<ITestResponse>response.body).claims.scope).toBe("read");
    });

    test("identity middleware with multiple authentication handlers that all succeed", async () => {
        const app = await createTestApp([
            {
                scheme: "foo",
                authenticate: (context, result) => result.success({ id: "1", scope: "read" })
            },
            {
                scheme: "bar",
                authenticate: (context, result) => result.success({ id: "2", scope: "write" })
            }
        ]);

        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
        // the first one to succeed wins
        expect((<ITestResponse>response.body).isAuthenticated).toBe(true);
        expect((<ITestResponse>response.body).scheme).toBe("foo");
        expect((<ITestResponse>response.body).claims.id).toBe("1");
        expect((<ITestResponse>response.body).claims.scope).toBe("read");
    });    

    test("identity middleware with multiple authentication handlers that all skip", async () => {
        const app = await createTestApp([
            {
                scheme: "foo",
                authenticate: (context, result) => result.skip()
            },
            {
                scheme: "bar",
                authenticate: (context, result) => result.skip()
            }
        ]);

        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
        expect((<ITestResponse>response.body).isAuthenticated).toBe(false);
        expect((<ITestResponse>response.body).scheme).toBeUndefined();
        expect((<ITestResponse>response.body).claims).toBeUndefined();
    });    

    test("identity that is asked to authenticate again gives the same result", async () => {
        const authenticate = jest.fn<void, Parameters<IAuthenticationHandler["authenticate"]>>((context, result) => result.success({ id: "1" }));
        const req: any = { context: {} };
        await new Promise(resolve => identityMiddleware({ authenticationHandlers: [{ scheme: "test", authenticate }] })(req, <any>{}, resolve));

        const result = await req.context.identity.authenticate();

        expect(result).toEqual({ isAuthenticated: true });
        expect(req.context.identity.claims).toEqual({ id: "1" });
        expect(authenticate).toHaveBeenCalledTimes(1);
    });

    describe("first answer from an authentication handler", () => {
        const answerNow = (answer: (result: AuthenticationVerifyResult) => void): IAuthenticationHandler => ({ scheme: "first", authenticate: (context, result) => answer(result) });
        const answerLater = (answer: (result: AuthenticationVerifyResult) => void): IAuthenticationHandler => ({ scheme: "first", authenticate: (context, result) => { setTimeout(() => answer(result), 1); } });
        const second: IAuthenticationHandler = { scheme: "second", authenticate: (context, result) => result.success({ id: "2" }) };
        const secondLater: IAuthenticationHandler = { scheme: "second", authenticate: (context, result) => { setTimeout(() => result.success({ id: "2" }), 10); } };

        test.each<[string, IAuthenticationHandler[], ITestResponse]>([
            ["succeeds twice", [answerLater(result => { result.success({ id: "1" }); result.success({ id: "other" }); })], { isAuthenticated: true, scheme: "first", claims: { id: "1" } }],
            ["skips and then succeeds", [answerLater(result => { result.skip(); result.success({ id: "1" }); }), second], { isAuthenticated: true, scheme: "second", claims: { id: "2" } }],
            ["skips twice", [answerLater(result => { result.skip(); result.skip(); }), secondLater], { isAuthenticated: true, scheme: "second", claims: { id: "2" } }],
            ["skips and then succeeds while the next handler is working", [answerNow(result => { result.skip(); result.success({ id: "1" }); }), secondLater], { isAuthenticated: true, scheme: "second", claims: { id: "2" } }],
            ["skips and then throws while the next handler is working", [answerNow(result => { result.skip(); throw new Error("Thrown after skipping."); }), secondLater], { isAuthenticated: true, scheme: "second", claims: { id: "2" } }],
            ["skips and then throws when the next handler answers right away", [answerNow(result => { result.skip(); throw new Error("Thrown after skipping."); }), second], { isAuthenticated: true, scheme: "second", claims: { id: "2" } }]
        ])("counts when the handler %s", async (_, handlers, expected) => {
            const app = await createTestApp(handlers);

            const response = await request(app).get("/test");

            expect(response.status).toBe(200);
            expect(response.body).toEqual(expected);
            expect(errors).toHaveLength(0);
        });

        test("counts when the handler fails and then succeeds", async () => {
            const app = await createTestApp([answerLater(result => { result.fail("Testing"); result.success({ id: "1" }); })]);

            const response = await request(app).get("/test");

            expect(response.status).toBe(401);
        });

        test("counts when the handler reports an error and then skips", async () => {
            const error = new Error("Accounts unavailable.");
            const app = await createTestApp([answerLater(result => { result.error(error); result.skip(); }), second]);

            const response = await request(app).get("/test");

            expect(response.status).toBe(500);
            expect(errors).toEqual([error]);
        });
    });

    describe("error from an authentication handler", () => {
        const error = createError(503, "Accounts unavailable.", { headers: { "Retry-After": "10" } });
        const skip: IAuthenticationHandler = { scheme: "skip", authenticate: (context, result) => result.skip() };
        const skipLater: IAuthenticationHandler = { scheme: "skip", authenticate: (context, result) => { setTimeout(() => result.skip(), 1); } };
        const throws: IAuthenticationHandler = { scheme: "test", authenticate: () => { throw error; } };
        const rejects: IAuthenticationHandler = { scheme: "test", authenticate: async () => { throw error; } };

        test.each<[string, IAuthenticationHandler[]]>([
            ["a handler throws", [throws]],
            ["an async handler throws", [rejects]],
            ["the second handler throws after the first skips", [skip, throws]],
            ["an async second handler throws after the first skips", [skip, rejects]],
            ["the second handler throws after the first skips later", [skipLater, throws]],
            ["an async second handler throws after the first skips later", [skipLater, rejects]],
            ["an async challenge throws", [{ scheme: "test", authenticate: (context, result) => result.fail("Testing"), challenge: async () => { throw error; } }]]
        ])("reaches the app's error handler as it was thrown when %s", async (_, handlers) => {
            const app = await createTestApp(handlers);

            const response = await request(app).get("/test");

            expect(response.status).toBe(503);
            expect(errors).toHaveLength(1);
            expect(errors[0]).toBe(error);
        });

        test.each<[string, IAuthenticationHandler["authenticate"]]>([
            ["reports undefined", (context, result) => result.error(<any>undefined)],
            ["throws undefined", () => { throw undefined; }],
            ["rejects with undefined", () => Promise.reject()]
        ])("reaches the app's error handler when authenticate %s", async (_, authenticate) => {
            const app = await createTestApp([{ scheme: "test", authenticate }]);

            const response = await request(app).get("/test");

            expect(response.status).toBe(500);
            expect(response.body.message).toBe("The authenticate function of the 'test' authentication handler failed with a value that is not an error: undefined");
            expect(errors).toHaveLength(1);
        });

        test.each<[string, (result: IChallengeResult) => void]>([
            ["sends undefined", result => result.send(<any>undefined)],
            ["reports undefined", result => result.error(<any>undefined)],
            ["throws undefined", () => { throw undefined; }]
        ])("reaches the app's error handler when challenge %s", async (_, challenge) => {
            const app = await createTestApp([{
                scheme: "test",
                authenticate: (context, result) => result.fail("Testing"),
                challenge: (req, result) => challenge(result)
            }]);

            const response = await request(app).get("/test");

            expect(response.status).toBe(500);
            expect(response.body.message).toBe("The challenge function of the 'test' authentication handler failed with a value that is not an error: undefined");
            expect(errors).toHaveLength(1);
        });

        test("leaves the answer as it is when an async handler throws after it", async () => {
            const app = await createTestApp([{
                scheme: "test",
                authenticate: async (context, result) => {
                    result.success({ id: "1" });
                    throw new Error("Thrown after answering.");
                }
            }]);

            const response = await request(app).get("/test");

            expect(response.status).toBe(200);
            expect((<ITestResponse>response.body).claims.id).toBe("1");
            expect(errors).toHaveLength(0);
        });
    });
});