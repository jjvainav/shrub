import { Request } from "express";
import createError from "http-errors";
import request from "supertest";
import { IChallengeResult, IDenyResult } from "../src/authentication";
import { IAuthorizationOptions } from "../src/authorization";
import { createTestApp, errors } from "./app";

describe("authorization", () => {
    test("authorize authenticated user", async () => {
        // pass an empty authorization options so that the createTestApp function will inject the
        // authorization route middleware - by default this will simply ensure a user has been authenticated
        const options: IAuthorizationOptions = {};
        const app = await createTestApp([{
            scheme: "test",
            authenticate: (context, result) => result.success({ id: "1", scope: "read" })
        }],
        options);

        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
    });

    test("authorize authenticated user with custom verification", async () => {
        const options: IAuthorizationOptions = {
            verify: context => Promise.resolve(context.claims.scope === "read")
        };
        const app = await createTestApp([{
            scheme: "test",
            authenticate: (context, result) => result.success({ id: "1", scope: "read" })
        }],
        options);

        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
    });   
    
    test("authorize authenticated user with custom verification that fails", async () => {
        const authorization: IAuthorizationOptions = {
            verify: context => Promise.resolve(context.claims.scope === "write")
        };
        const app = await createTestApp([{
            scheme: "test",
            authenticate: (context, result) => result.success({ id: "1", scope: "read" })
        }],
        authorization);

        const response = await request(app).get("/test");

        expect(response.status).toBe(403);
    });       

    test("error from custom verification reaches the app's error handler", async () => {
        const options: IAuthorizationOptions = {
            verify: () => Promise.reject(createError(503, "Permissions unavailable.", { expose: true }))
        };
        const app = await createTestApp([{
            scheme: "test",
            authenticate: (context, result) => result.success({ id: "1", scope: "read" })
        }],
        options);

        const response = await request(app).get("/test");

        expect(response.status).toBe(503);
        expect(response.body.message).toBe("Permissions unavailable.");
    });

    test.each([undefined, "route", "router"])("rejection with %p from custom verification reaches the app's error handler", async reason => {
        const options: IAuthorizationOptions = {
            verify: () => Promise.reject(reason)
        };
        const app = await createTestApp([{
            scheme: "test",
            authenticate: (context, result) => result.success({ id: "1", scope: "read" })
        }],
        options);

        const response = await request(app).get("/test");

        expect(response.status).toBe(500);
        expect(response.body.message).toBe(`The authorization check failed with a value that is not an error: ${reason}`);
    });

    test("error from denying a user reaches the app's error handler", async () => {
        const options: IAuthorizationOptions = {
            verify: () => Promise.resolve(false)
        };
        const app = await createTestApp([{
            scheme: "test",
            authenticate: (context, result) => result.success({ id: "1", scope: "read" }),
            deny: () => { throw new Error("Scopes unavailable."); }
        }],
        options);

        const response = await request(app).get("/test");

        expect(response.status).toBe(500);
        expect(response.body.message).toBe("Scopes unavailable.");
    });

    describe.each(["challenge", "deny"])("error from the %s function of an authentication handler", name => {
        function createApp(answer: (req: Request, result: IChallengeResult | IDenyResult) => void | Promise<void>) {
            return createTestApp([{
                scheme: "test",
                authenticate: (context, result) => name === "deny" ? result.success({ id: "1" }) : result.skip(),
                [name]: answer
            }],
            { verify: () => Promise.resolve(false) });
        }

        test("reaches the app's error handler as it was thrown when the function is async", async () => {
            const error = createError(503, "Accounts unavailable.", { headers: { "Retry-After": "10" } });
            const app = await createApp(async () => { throw error; });

            const response = await request(app).get("/test");

            expect(response.status).toBe(503);
            expect(errors).toHaveLength(1);
            expect(errors[0]).toBe(error);
        });

        test.each<[string, (req: Request, result: IChallengeResult | IDenyResult) => void | Promise<void>]>([
            ["sends undefined", (req, result) => result.send(<any>undefined)],
            ["reports undefined", (req, result) => result.error(<any>undefined)],
            ["throws undefined", () => { throw undefined; }],
            ["rejects with undefined", () => Promise.reject()]
        ])("reaches the app's error handler when the function %s", async (_, answer) => {
            const app = await createApp(answer);

            const response = await request(app).get("/test");

            expect(response.status).toBe(500);
            expect(response.body.message).toBe(`The ${name} function of the 'test' authentication handler failed with a value that is not an error: undefined`);
            expect(errors).toHaveLength(1);
        });

        test("reaches the app's error handler once when the function sends it and then throws", async () => {
            const app = await createApp(async (req, result) => {
                result.send(createError(429));
                throw new Error("Thrown after answering.");
            });

            const response = await request(app).get("/test");

            expect(response.status).toBe(429);
            expect(errors).toHaveLength(1);
        });

        test("reaches the app's error handler when the function redirects and then throws", async () => {
            const error = new Error("Thrown after answering.");
            const app = await createApp(async (req, result) => {
                result.redirect("/login");
                throw error;
            });

            const response = await request(app).get("/test");

            expect(response.status).toBe(302);
            expect(errors).toEqual([error]);
        });
    });

    test("unauthenticated request should fail authorization", async () => {
        const authorization: IAuthorizationOptions = {};
        const app = await createTestApp([{
            scheme: "test",
            authenticate: (context, result) => result.skip()
        }],
        authorization);

        const response = await request(app).get("/test");

        expect(response.status).toBe(401);
    });    
});