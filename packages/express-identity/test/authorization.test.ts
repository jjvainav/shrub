import createError from "http-errors";
import request from "supertest";
import { IAuthorizationOptions } from "../src/authorization";
import { createTestApp } from "./app";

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