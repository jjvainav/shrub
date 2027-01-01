import { ExpressFactory } from "@shrub/express";
import { ISession } from "@shrub/express-session";
import request from "supertest";
import { IAuthenticationHandler } from "../src/authentication";
import { IAuthorizationOptions } from "../src/authorization";
import { ILoginSession, loginSessionMiddleware } from "../src/login-session";
import { ExpressIdentityModule, IExpressIdentityConfiguration } from "../src/module";
import { tokenAuthentication } from "../src/token";
import { createTeamApp, createTestApp, ITestResponse, session } from "./app";

function encode(obj: any): string {
    return Buffer.from(JSON.stringify(obj)).toString("base64");
}

const bearerTokenHandler = tokenAuthentication({ verifyToken: (token, success) => success({ id: "2", team: token }) });

/** Gets the login session of a request that has been through its middleware. */
function getLoginSession(requestSession: ISession): ILoginSession {
    const req: any = { context: { session: requestSession } };
    loginSessionMiddleware({})(req, <any>{}, () => {});
    return req.context.loginSession;
}

describe("login session", () => {
    test("authorize user from session", async () => {
        const authorization: IAuthorizationOptions = {};
        const app = await createTestApp(config => config.useLoginSession(), authorization);

        session.values["identity"] = encode({
            claims: { id: "1", scope: "read" }
        });

        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
        expect((<ITestResponse>response.body).isAuthenticated).toBe(true);
        expect((<ITestResponse>response.body).scheme).toBe("session");
        expect((<ITestResponse>response.body).claims.id).toBe("1");
        expect((<ITestResponse>response.body).claims.scope).toBe("read");
    });

    test("unauthenticated request that redirects to login url without return to", async () => {
        const authorization: IAuthorizationOptions = {};
        const app = await createTestApp(config => config.useLoginSession({ failureRedirectUrl: "http://localhost/login" }), authorization);

        const response = await request(app).get("/test");

        expect(response.status).toBe(302);
        expect(response.header.location).toBe("http://localhost/login");
    }); 
    
    test("unauthenticated request that redirects to login url with return to", async () => {
        const authorization: IAuthorizationOptions = {};
        const app = await createTestApp(config => config.useLoginSession({ failureRedirectUrl: "http://localhost/login", returnToUrlKey: "return_to" }), authorization);

        const response = await request(app).get("/test");

        expect(response.status).toBe(302);
        expect(response.header.location).toBe("http://localhost/login?return_to=%2Ftest");
    });   
    
    test("unauthenticated request that redirects to login url with complex return to", async () => {
        const authorization: IAuthorizationOptions = {};
        const app = await createTestApp(config => config.useLoginSession({ failureRedirectUrl: "http://localhost/login?state=1234", returnToUrlKey: "return_to" }), authorization);

        const response = await request(app).get("/test/sub?value=foo");

        expect(response.status).toBe(302);
        expect(response.header.location).toBe("http://localhost/login?state=1234&return_to=%2Ftest%2Fsub%3Fvalue%3Dfoo");
    });

    test("unauthenticated request that redirects to login url with custom parameters", async () => {
        const authorization: IAuthorizationOptions = {
            challengeParameters: {
                v1: "foo",
                v2: "bar"
            }
        };
        const app = await createTestApp(config => config.useLoginSession({ failureRedirectUrl: "http://localhost/login", returnToUrlKey: "return_to" }), authorization);

        const response = await request(app).get("/test");

        expect(response.status).toBe(302);
        expect(response.header.location).toBe("http://localhost/login?v1=foo&v2=bar&return_to=%2Ftest");
    });  
    
    test("unauthenticated request that redirects to login using relative url path", async () => {
        const authorization: IAuthorizationOptions = {
            challengeParameters: {
                v1: "foo",
                v2: "bar"
            }
        };
        const app = await createTestApp(config => config.useLoginSession({ failureRedirectUrl: "/login", returnToUrlKey: "return_to" }), authorization);

        const response = await request(app).get("/test");

        expect(response.status).toBe(302);
        expect(response.header.location).toBe("/login?v1=foo&v2=bar&return_to=%2Ftest");
    });
    
    test.each([
        ["keeps its parameters", "/login?state=1", "/login?state=1"],
        ["keeps its parameters and fragment as they were given", "/login?a=b%20c&flag#top", "/login?a=b%20c&flag#top"],
        ["leaves out whitespace around the url", " /login\n", "/login"]
    ])("unauthenticated request that redirects to login url without return to: %s", async (_, failureRedirectUrl, expected) => {
        const app = await createTestApp(config => config.useLoginSession({ failureRedirectUrl }), {});

        const response = await request(app).get("/test");

        expect(response.status).toBe(302);
        expect(response.header.location).toBe(expected);
    });

    test.each([
        ["adds it before the fragment", "/login#top", "/login?return_to=%2Ftest#top"],
        ["adds it between the url's own parameters and the fragment", "/login?state=1#top", "/login?state=1&return_to=%2Ftest#top"],
        ["keeps a repeated parameter", "/login?a=1&a=2", "/login?a=1&a=2&return_to=%2Ftest"],
        ["replaces a parameter with the same name", "/login?return_to=%2Fhome&state=1", "/login?return_to=%2Ftest&state=1"],
        ["keeps the host of a url that starts with //", "//example.com/login", "//example.com/login?return_to=%2Ftest"]
    ])("unauthenticated request that redirects to login url with return to: %s", async (_, failureRedirectUrl, expected) => {
        const app = await createTestApp(config => config.useLoginSession({ failureRedirectUrl, returnToUrlKey: "return_to" }), {});

        const response = await request(app).get("/test");

        expect(response.status).toBe(302);
        expect(response.header.location).toBe(expected);
    });

    test.each([
        ["redirects to the denied url", { deniedRedirectUrl: "/denied" }, 302, "/denied"],
        ["sends a 403 without one", {}, 403, undefined]
    ])("request that is not authorized %s", async (_, options, status, location) => {
        const app = await createTestApp(config => config.useLoginSession(options), { verify: async () => false });
        await request(app).post("/login?id=1");

        const response = await request(app).get("/test");

        expect(response.status).toBe(status);
        expect(response.header.location).toBe(location);
    });

    test("a stored login without claims counts as no login", async () => {
        const app = await createTestApp(config => config.useLoginSession({ failureRedirectUrl: "/login" }));
        session.values["identity"] = encode({});

        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ isAuthenticated: false });
    });

    test("log user into session", async () => {
        const authorization: IAuthorizationOptions = {};
        const app = await createTestApp(config => config.useLoginSession(), authorization);

        // first log the user into a session using the login end-point
        const login = await request(app).post("/login?id=1&scope=read");
        expect(login.status).toBe(200);

        // the identity info gets stored in the 'identity' session value
        expect(session.values["identity"]).toBeDefined();

        // next, invoke a secure endpoint to verify the login was successful
        const response = await request(app).get("/test");

        expect(response.status).toBe(200);
        expect((<ITestResponse>response.body).isAuthenticated).toBe(true);
        expect((<ITestResponse>response.body).scheme).toBe("session");
        expect((<ITestResponse>response.body).claims.id).toBe("1");
        expect((<ITestResponse>response.body).claims.scope).toBe("read");
    });

    test("log user out of session", async () => {
        const authorization: IAuthorizationOptions = {};
        const app = await createTestApp(config => config.useLoginSession({ failureRedirectUrl: "http://localhost/login" }), authorization);

        // log the user into a session using the login end-point
        const login = await request(app).post("/login?id=1&scope=read");
        expect(login.status).toBe(200);

        // log the user out of the user session
        const logout = await request(app).post("/logout");
        expect(logout.status).toBe(200);

        // test that the session has been logged out
        const response = await request(app).get("/test");
        expect(response.status).toBe(302);
        expect(response.header.location).toBe("http://localhost/login");

        // verify the session has not been deleted but that the identity info has been removed
        // note: sessions are anonymous so the session itself should still exist
        expect(session.isDeleted).toBeFalsy();
        expect(session.values["identity"]).toBeUndefined();
    });    

    test("keeps the login under the session key it is given", async () => {
        const app = await createTestApp(config => config.useLoginSession({ sessionKey: "user" }));

        await request(app).post("/login?id=1");
        const response = await request(app).get("/test");

        expect(Object.keys(session.values)).toEqual(["user"]);
        expect(response.body).toEqual({ isAuthenticated: true, scheme: "session", claims: { id: "1" } });
    });

    test("start leaves the rest of the request without a user", async () => {
        const app = await createTestApp(config => config.useLoginSession());

        const during = await request(app).post("/login/test?id=1");
        const after = await request(app).get("/test");

        expect(during.body).toEqual({ isAuthenticated: false });
        expect(after.body).toEqual({ isAuthenticated: true, scheme: "session", claims: { id: "1" } });
    });

    test("end leaves the rest of the request with its user", async () => {
        const app = await createTestApp(config => config.useLoginSession());
        await request(app).post("/login?id=1");

        const during = await request(app).post("/logout/test");
        const after = await request(app).get("/test");

        expect(during.body).toEqual({ isAuthenticated: true, scheme: "session", claims: { id: "1" } });
        expect(after.body).toEqual({ isAuthenticated: false });
    });

    test.each([undefined, null])("start with %s throws and leaves the session as it was", claims => {
        const keepAlive = jest.fn();
        const values = { identity: encode({ claims: { id: "1" } }), theme: "dark" };
        const loginSession = getLoginSession({ values, keepAlive, delete: jest.fn() });

        expect(() => loginSession.start(claims)).toThrow("A login session cannot start without claims.");

        expect(values).toEqual({ identity: encode({ claims: { id: "1" } }), theme: "dark" });
        expect(keepAlive).not.toHaveBeenCalled();
    });

    test("start keeps the session alive", () => {
        const keepAlive = jest.fn();

        getLoginSession({ values: {}, keepAlive, delete: jest.fn() }).start({ id: "1" });

        expect(keepAlive).toHaveBeenCalledTimes(1);
    });

    test("says to call useCookieSession in an app that didn't", async () => {
        const app = await ExpressFactory.useModules([{
            name: "no-session-test",
            dependencies: [ExpressIdentityModule],
            configure: ({ config }) => config.get(IExpressIdentityConfiguration).useLoginSession()
        }]).create();

        const response = await request(app).get("/");

        expect(response.status).toBe(500);
        expect(response.text).toContain("useCookieSession()");
    });

    test("can only be used once", async () => {
        await expect(createTestApp(config => {
            config.useLoginSession();
            config.useLoginSession();
        })).rejects.toThrow("A login session is already in use.");
    });

    test("cannot be used beside another handler with its scheme", async () => {
        await expect(createTestApp(config => {
            config.useAuthentication({ scheme: "session", authenticate: (context, result) => result.skip() });
            config.useLoginSession();
        })).rejects.toThrow("A login session cannot be used beside another authentication handler");
    });

    test("is not there in an app that only takes bearer tokens", async () => {
        const authenticate = jest.fn<void, Parameters<IAuthenticationHandler["authenticate"]>>((context, result) => result.skip());
        const app = await createTestApp([{ scheme: "test", authenticate }, bearerTokenHandler]);

        const response = await request(app).get("/test").set("Authorization", "Bearer a");

        expect(response.body.isAuthenticated).toBe(true);
        expect(authenticate.mock.calls[0][0]).not.toHaveProperty("loginSession");
    });

    test.each<[string, (config: IExpressIdentityConfiguration) => void]>([
        ["session", config => { config.useLoginSession(); config.useAuthentication(bearerTokenHandler); }],
        ["bearer-token", config => { config.useAuthentication(bearerTokenHandler); config.useLoginSession(); }]
    ])("the handler added first decides who a request with a login and a bearer token is from: %s", async (scheme, configure) => {
        const app = await createTestApp(configure);
        await request(app).post("/login?id=1");

        const response = await request(app).get("/test").set("Authorization", "Bearer a");

        expect(response.body.scheme).toBe(scheme);
    });

    describe("in an app that keeps the session in a cookie", () => {
        test("log in, switch to another team and log out", async () => {
            // the agent sends the cookies it was given, like a browser does
            const browser = request.agent(await createTeamApp());

            const beforeLogin = await browser.get("/reports");
            expect(beforeLogin.status).toBe(302);
            expect(beforeLogin.header.location).toBe("/login?return_to=%2Freports");

            await browser.post("/login?team=a");
            const afterLogin = await browser.get("/reports");
            expect(afterLogin.body).toEqual({ claims: { id: "1", team: "a" }, teamToken: "token for a" });

            // the request that switches still has the claims it was authenticated with
            const duringSwitch = await browser.patch("/login?team=b");
            expect(duringSwitch.body).toEqual({ id: "1", team: "a" });
            const afterSwitch = await browser.get("/reports");
            expect(afterSwitch.body).toEqual({ claims: { id: "1", team: "b" }, teamToken: "token for b" });

            await browser.get("/logout");
            const afterLogout = await browser.get("/reports");
            expect(afterLogout.status).toBe(302);
            expect(afterLogout.header.location).toBe("/login?return_to=%2Freports");
        });

        test("log in again after a logout", async () => {
            const browser = request.agent(await createTeamApp());
            await browser.post("/login?team=a");
            await browser.get("/logout");

            const loginPage = await browser.get("/login");
            await browser.post("/login?team=b");
            const response = await browser.get("/reports");

            expect(loginPage.body).toEqual({ isAuthenticated: false });
            expect(response.body).toEqual({ claims: { id: "1", team: "b" }, teamToken: "token for b" });
        });

        test("a cookie from @shrub/express-identity 0.5.93 still has its user", async () => {
            const app = await createTeamApp();

            const response = await request(app).get("/reports").set("Cookie", [
                "_sess=eyJpZGVudGl0eSI6ImV5SmpiR0ZwYlhNaU9uc2lhV1FpT2lJeElpd2lkR1ZoYlNJNkltRWlmWDA9IiwidGVhbVRva2VuIjoidG9rZW4gZm9yIGEifQ==",
                "_sess.sig=WHYYoPea1XV4ggO4yPkgqhXCS3s"
            ]);

            expect(response.body).toEqual({ claims: { id: "1", team: "a" }, teamToken: "token for a" });
        });

        test("a login after the session is deleted keeps nothing of the previous user", async () => {
            const browser = request.agent(await createTeamApp());
            await browser.post("/login?team=a");

            await browser.put("/login?team=b");
            const response = await browser.get("/reports");

            // the app sets no team token in this login, so the one of team a would show
            expect(response.body).toEqual({ claims: { id: "1", team: "b" } });
        });

        test("a login with the same claims writes the cookie again", async () => {
            const browser = request.agent(await createTeamApp());
            const first = await browser.post("/login?team=a");

            const second = await browser.post("/login?team=a");

            expect(second.header["set-cookie"]).toBeDefined();
            expect(second.header["set-cookie"]).toEqual(first.header["set-cookie"]);
        });

        test("a user with a bearer token can start a login session", async () => {
            const browser = request.agent(await createTeamApp([bearerTokenHandler]));

            const switched = await browser.patch("/login?team=b").set("Authorization", "Bearer a");
            const response = await browser.get("/reports");

            expect(switched.body).toEqual({ id: "2", team: "a" });
            expect(response.body).toEqual({ claims: { id: "2", team: "b" }, teamToken: "token for b" });
        });
    });
});