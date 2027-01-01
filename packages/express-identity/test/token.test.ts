import { ControllerInvoker, IControllerResponse, Post, Route } from "@shrub/express";
import { Request, Response } from "express";
import request from "supertest";
import { IAuthenticationHandler } from "../src/authentication";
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

    test("authorize user from bearer token when the scheme is in lower case", async () => {
        const app = await createTestApp([tokenAuthentication({ verifyToken: (token, success) => success({ token }) })], {});

        const response = await request(app)
            .get("/test")
            .set("Authorization", "bearer my_token");

        expect(response.status).toBe(200);
        expect((<ITestResponse>response.body).claims).toEqual({ token: "my_token" });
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

    test("without a token when another handler sets a list", async () => {
        const setsToken: IAuthenticationHandler = {
            scheme: "test",
            authenticate: (context, result) => {
                context.token = <any>["my_token"];
                result.skip();
            }
        };
        const app = await createTestApp([setsToken, tokenAuthentication({ verifyToken: (token, success) => success({ token }) })]);

        const response = await request(app).get("/test");

        expect(response.body).toEqual({ isAuthenticated: false });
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

    test("authorize user in another app with the token they sent", async () => {
        const publicApp = await createTestApp([tokenAuthentication({ verifyToken: (token, success) => success({ accessToken: token }) })], {});
        const internalApp = await createTestApp([tokenAuthentication({
            verifyToken: async (token, success, fail) => token === "my_token" ? success({ id: "1" }) : fail("Invalid token")
        })]);

        const publicResponse = await request(publicApp)
            .get("/test")
            .set("Authorization", "Bearer my_token");
        const invoker = new ClaimsControllerInvoker({
            app: internalApp,
            prepare: (req, res, next) => {
                req.headers.authorization = `Bearer ${(<ITestResponse>publicResponse.body).claims.accessToken}`;
                next();
            }
        });
        const internalResponse = await invoker.postForm({});

        expect(internalResponse.data).toEqual({ id: "1" });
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

    describe("with a form", () => {
        // the claims hold the token, so a response shows what verifyToken was given
        const handler = tokenAuthentication({ verifyToken: (token, success) => success({ token }) });
        const authenticated: ITestResponse = { isAuthenticated: true, scheme: "bearer-token", claims: { token: "my_token" } };

        test.each([
            "application/x-www-form-urlencoded",
            "application/x-www-form-urlencoded;charset=UTF-8",
            "Application/X-WWW-Form-Urlencoded ; charset=utf-8"
        ])("authorize user from token when the content type is %s", async contentType => {
            const app = await createTestApp([handler], {});

            const response = await request(app).post("/test").type(contentType).send("access_token=my_token");

            expect(response.status).toBe(200);
            expect(response.body).toEqual(authenticated);
        });

        test("authorize user from token in a request made through a controller invoker", async () => {
            const app = await createTestApp([handler]);
            const invoker = new ClaimsControllerInvoker({
                app,
                prepare: (req, res, next) => {
                    req.headers["content-type"] = "application/x-www-form-urlencoded;charset=UTF-8";
                    next();
                }
            });

            const response = await invoker.postForm({ access_token: "my_token" });

            expect(response.data).toEqual({ token: "my_token" });
        });

        test.each([
            "access_token=a&access_token=b",
            "access_token[id]=1"
        ])("without a token when the form holds %s", async form => {
            const app = await createTestApp([handler]);

            const response = await request(app).post("/test").type("form").send(form);

            expect(response.status).toBe(200);
            expect(response.body).toEqual({ isAuthenticated: false });
        });

        test.each([
            "access_token=my_token",
            "access_token=a&access_token=b"
        ])("with another token in the query string is a bad request when the form holds %s", async form => {
            const app = await createTestApp([handler]);

            const response = await request(app).post("/test?access_token=my_token").type("form").send(form);

            expect(response.status).toBe(400);
        });
    });
});

@Route("/claims")
class ClaimsController {
    @Post()
    postClaims(req: Request, res: Response): void {
        res.json(req.context.identity!.claims);
    }
}

class ClaimsControllerInvoker extends ControllerInvoker {
    postForm(body: any): Promise<IControllerResponse> {
        return this.invokeAction({ controller: ClaimsController, method: "POST", path: "/claims", body });
    }
}