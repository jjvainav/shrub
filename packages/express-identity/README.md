# @shrub/express-identity

Finds out who each request to a [`@shrub/express`](https://github.com/jjvainav/shrub/blob/master/packages/express/README.md) app is from, and keeps out requests that aren't allowed. Users can log in with a browser, or send a bearer token with each request.

If you are new to shrub, start with [the first app](https://github.com/jjvainav/shrub#get-started), which has the `tsconfig.json` used here, and [the core guide](https://github.com/jjvainav/shrub/blob/master/packages/core/README.md).

```bash
npm install @shrub/core @shrub/express @shrub/express-identity @shrub/express-session express@4.18.2
npm install --save-dev @types/express@4
```

## Log users in and out

`useLoginSession` keeps a user logged in from one request to the next, in the session from `@shrub/express-session`. Each request then has a `loginSession` to log its user in and out with.

```typescript
import { IModule, IModuleConfigurator } from "@shrub/core";
import { ExpressFactory, ExpressModule, IExpressConfiguration } from "@shrub/express";
import { authorization, ExpressIdentityModule, IExpressIdentityConfiguration } from "@shrub/express-identity";
import { ExpressSessionModule, IExpressSessionConfiguration } from "@shrub/express-session";
import express from "express";

class AccountModule implements IModule {
    readonly name = "account";
    readonly dependencies = [ExpressModule, ExpressSessionModule, ExpressIdentityModule];

    configure({ config }: IModuleConfigurator): void {
        // a secure cookie needs https, which a server on your own computer usually doesn't have
        config.get(IExpressSessionConfiguration).useCookieSession({ secure: process.env.NODE_ENV === "production" });
        config.get(IExpressIdentityConfiguration).useLoginSession({ failureRedirectUrl: "/login" });

        const app = config.get(IExpressConfiguration);

        app.get("/login", (req, res) => {
            res.send(`<form method="post"><input name="password" type="password"><button>Log in</button></form>`);
        });

        app.post("/login", express.urlencoded({ extended: false }), (req, res) => {
            // look up the user in your own data here
            if (req.body.password !== "example") {
                res.redirect("/login");
                return;
            }

            req.context.loginSession!.start({ id: "1" });
            res.redirect("/");
        });

        app.get("/", authorization(), (req, res) => {
            const { id } = req.context.identity!.claims;
            res.send(`<p>You are user ${id}.</p><form method="post" action="/logout"><button>Log out</button></form>`);
        });

        app.post("/logout", (req, res) => {
            req.context.loginSession!.end();
            res.redirect("/login");
        });
    }
}

const cookieKey = process.env.COOKIE_KEY;
if (!cookieKey) {
    throw new Error("Set COOKIE_KEY to a long random text that only your server knows.");
}

ExpressFactory
    .useSettings({ "express-cookies": { keys: [cookieKey] } })
    .useModules([AccountModule])
    .create()
    .then(app => app.listen(3000));
```

Build it, and start it with a key:

```bash
npx tsc
COOKIE_KEY=a-long-secret node dist/server.js
```

Open http://localhost:3000 and log in with the password `example`.

- The claims are what your app wants to know about a user on each request. They are kept in a signed cookie that the browser can read, so leave out anything secret. Keep them under about 2 KB, and less when your app keeps other values in the session. A browser drops a cookie over 4 KB without an error, and the user isn't logged in.
- `start` and `end` take effect from the next request. `identity` still says who the current one is from, so respond or redirect right after them.
- `authorization()` only lets a request through when it has a user, and sends any other to `failureRedirectUrl`.
- When a proxy handles https for your server, call `app.set("trust proxy", 1)`, so Express knows that a secure cookie can be sent. Without it, a login gets its normal response, but the user isn't logged in on the next request, and the server's error output says why.

## Accept bearer tokens

An API can be sent a token in the `Authorization` header of each request. Give `tokenAuthentication` a function that checks it and answers with the claims of its user.

```typescript
import { IModule, IModuleConfigurator } from "@shrub/core";
import { ExpressFactory, ExpressModule, IExpressConfiguration } from "@shrub/express";
import { authorization, ExpressIdentityModule, IExpressIdentityConfiguration, tokenAuthentication } from "@shrub/express-identity";

class ReportModule implements IModule {
    readonly name = "report";
    readonly dependencies = [ExpressModule, ExpressIdentityModule];

    configure({ config }: IModuleConfigurator): void {
        config.get(IExpressIdentityConfiguration).useAuthentication(tokenAuthentication({
            verifyToken: (token, success, fail) => {
                // verify the token with the service that issued it here
                if (token === "example") {
                    success({ id: "1", scopes: ["reports:read"] });
                }
                else {
                    fail("The token is not valid.");
                }
            }
        }));

        const app = config.get(IExpressConfiguration);
        const canReadReports = authorization(async ({ claims }) => claims.scopes.includes("reports:read"));

        app.get("/reports", canReadReports, (req, res) => {
            res.json({ reports: [], userId: req.context.identity!.claims.id });
        });
    }
}

ExpressFactory.useModules([ReportModule]).create().then(app => app.listen(3000));
```

```bash
curl -H "Authorization: Bearer example" http://localhost:3000/reports
```

A request without a valid token gets a 401. When the function given to `authorization` returns `false`, the request gets a 403.
