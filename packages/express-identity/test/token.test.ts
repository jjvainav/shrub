import request from "supertest";
import { IAuthorizationOptions } from "../src/authorization";
import { ITokenOptions, tokenAuthentication } from "../src/token";
import { createTestApp, errors, ITestResponse } from "./app";

describe("token authentication", () => {
    test("authorize user from bearer token", async () => {
        const token = "my_token";
        const claims = { scope: ["read"] };
        const authorization: IAuthorizationOptions = {};
        const handler = tokenAuthentication({
            getScopes: claims => claims.scope,
            verifyToken: (t, success, fail) => {
                if (t === token) {
                    success(claims);
                }
                else {
                    fail("Invalid token");
                }
            }
        });
        const app = await createTestApp([handler], authorization);

        const response = await request(app)
            .get("/test")
            .set("Authorization", "Bearer " + token);

        expect(response.status).toBe(200);
        expect((<ITestResponse>response.body).isAuthenticated).toBe(true);
        expect((<ITestResponse>response.body).scheme).toBe("bearer-token");
    });

    test("authorize user from token in query string", async () => {
        const token = "my_token";
        const claims = { scope: ["read"] };
        const authorization: IAuthorizationOptions = {};
        const tokenOptions: ITokenOptions = { key: "token" };
        const handler = tokenAuthentication({
            getScopes: claims => claims.scope,
            verifyToken: (t, success, fail) => {
                if (t === token) {
                    success(claims);
                }
                else {
                    fail("Invalid token");
                }
            }
        });
        const app = await createTestApp([handler], authorization, tokenOptions);

        const response = await request(app).get("/test?token=" + token);

        expect(response.status).toBe(200);
        expect((<ITestResponse>response.body).isAuthenticated).toBe(true);
        expect((<ITestResponse>response.body).scheme).toBe("bearer-token");
    });

    test("with request missing authorization header", async () => {
        const authorization: IAuthorizationOptions = {};
        const handler = tokenAuthentication({
            getScopes: () => [],
            verifyToken: () => { /* shouldn't get here */ }
        });
        const app = await createTestApp([handler], authorization);
        const response = await request(app).get("/test");

        expect(response.status).toBe(401);
    }); 

    test("with invalid/corrupt bearer token", async () => {
        const authorization: IAuthorizationOptions = {};
        const handler = tokenAuthentication({
            getScopes: () => [],
            verifyToken: (t, success, fail) => fail("Invalid token")
        });
        const app = await createTestApp([handler], authorization);

        const response = await request(app)
            .get("/test")
            .set("Authorization", "Bearer invalid");

        expect(response.status).toBe(401);
    }); 

    test("with multiple tokens", async () => {
        const token = "my_token";
        const claims = { scope: ["read"] };
        const authorization: IAuthorizationOptions = {};
        const handler = tokenAuthentication({
            getScopes: claims => claims.scope,
            verifyToken: (t, success, fail) => {
                if (t === token) {
                    success(claims);
                }
                else {
                    fail("Invalid token");
                }
            }
        });
        const app = await createTestApp([handler], authorization);

        const response = await request(app)
            .get("/test?access_token=" + token)
            .set("Authorization", "Bearer " + token);

        expect(response.status).toBe(400);
    });

    test("success without claims reaches the app's error handler", async () => {
        const readToken = (token: string, callback: (err?: Error, claims?: any) => void) => { setTimeout(() => callback(new Error("Invalid token")), 1); };
        const app = await createTestApp([tokenAuthentication({
            verifyToken: (token, success) => readToken(token, (err, claims) => success(claims))
        })]);

        const response = await request(app)
            .get("/test")
            .set("Authorization", "Bearer my_token");

        expect(response.status).toBe(500);
        expect(response.body.message).toBe("The authenticate function of the 'bearer-token' authentication handler succeeded without claims.");
        expect(errors).toHaveLength(1);
    });

    test("error from an async verifyToken reaches the app's error handler", async () => {
        const error = new Error("Keys unavailable.");
        const app = await createTestApp([tokenAuthentication({ verifyToken: async () => { throw error; } })]);

        const response = await request(app)
            .get("/test")
            .set("Authorization", "Bearer my_token");

        expect(response.status).toBe(500);
        expect(errors).toEqual([error]);
    });
});