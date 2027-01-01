import express from "express";
import { HttpError } from "http-errors";
import { IModule } from "@shrub/core";
import { ExpressFactory, ExpressModule, IExpressApplication, IExpressConfiguration } from "@shrub/express";
import { ExpressSessionModule, IExpressSessionConfiguration, ISession, ISessionValueCollection } from "@shrub/express-session";
import { IAuthenticationHandler } from "../src/authentication";
import { authorization, IAuthorizationOptions } from "../src/authorization";
import { ExpressIdentityModule, IExpressIdentityConfiguration } from "../src/module";
import { ITokenOptions } from "../src/token";

export interface ITestResponse {
    readonly isAuthenticated: boolean;
    readonly scheme?: string;
    readonly claims: any;
}

export interface ILoginRequest {
    readonly id: string;
    readonly scope: string;
}

interface ITeamClaims {
    readonly id: string;
    readonly team: string;
}

export const session = new class implements ISession {
    isDeleted?: boolean;
    maxAge?: number;
    values: ISessionValueCollection = {};
    
    delete(): void {
        this.isDeleted = true;
    }

    keepAlive(): void {
    }
};

/** The errors that reached the error handler of the current test app. */
export const errors: unknown[] = [];

const formModule: IModule = {
    name: "form-test",
    dependencies: [ExpressModule],
    configure: ({ config }) => {
        config.get(IExpressConfiguration).use(express.urlencoded({ extended: true }));
    }
};

const sessionModule: IModule = {
    name: "session-test",
    dependencies: [ExpressSessionModule],
    configure: ({ config }) => {
        // clear the session for each test
        delete session.isDeleted;
        delete session.maxAge;
        session.values = {};

        config.get(IExpressConfiguration).use((req, res, next) => {
            // overwrite the session with a test/mock session
            (<any>req).context.session = session;
            next();
        });
    }
}

export function createTestApp(authentication: IAuthenticationHandler[] | ((identityConfig: IExpressIdentityConfiguration) => void), authorizationOptions?: IAuthorizationOptions, tokenOptions?: ITokenOptions): Promise<IExpressApplication> {
    return ExpressFactory.useModules([{
        name: "test",
        dependencies: [
            // formModule and sessionModule need to go first so the express identity middleware can read the form and the test session
            formModule,
            sessionModule,
            ExpressIdentityModule
        ],
        configure: ({ config }) => {
            errors.length = 0;

            const router = express.Router();
            const requestHandlers: express.RequestHandler[] = [];

            if (authorizationOptions) {
                requestHandlers.push(authorization(authorizationOptions));
            }
        
            requestHandlers.push((req, res) => {
                const response: ITestResponse = {
                    isAuthenticated: req.context.identity!.isAuthenticated,
                    scheme: req.context.identity!.scheme, 
                    claims: req.context.identity!.claims
                };
        
                res.status(200).json(response);
            });

            router.get("/test", requestHandlers);
            router.post("/test", requestHandlers);

            // this is intentional to test combining multiple sub routers into a single route
            const subRouter = express.Router();
            subRouter.get("/sub", requestHandlers);
            router.use("/test", subRouter);

            // the login/logout routes are to simply test the login session's start/end methods
            router.post("/login", (req, res) => {
                const claims = <ILoginRequest><unknown>req.query;
                req.context.loginSession!.start(claims);
                res.status(200).json(claims);
            });

            router.post("/login/test", (req, res, next) => {
                req.context.loginSession!.start(req.query);
                next();
            }, ...requestHandlers);

            router.post("/logout", (req, res) => {
                req.context.loginSession!.end();
                res.status(200).json({ success: true });
            });

            router.post("/logout/test", (req, res, next) => {
                req.context.loginSession!.end();
                next();
            }, ...requestHandlers);

            const identityConfig = config.get(IExpressIdentityConfiguration);

            if (tokenOptions) {
                identityConfig.useTokenOptions(tokenOptions);
            }

            config.get(IExpressSessionConfiguration).useCookieSession({ secure: false, signed: false });

            if (typeof authentication === "function") {
                authentication(identityConfig);
            }
            else {
                authentication.forEach(handler => identityConfig.useAuthentication(handler));
            }

            config.get(IExpressConfiguration).use(router);
            config.get(IExpressConfiguration).use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
                errors.push(err);

                if (res.headersSent) {
                    return next(err);
                }

                if (!isHttpError(err)) {
                    res.status(500).json({
                        error: err.name,
                        message: err.message
                    });  
                }
                else {
                    res.status(err.status).json({
                        error: err.name,
                        message: err.expose ? err.message : undefined
                    });
                }
            });
        }
    }])
    .create();
}

/** Creates an app in which a user logs in for a team, can switch to another one and logs out, with the session in a signed cookie. The handlers are asked after the login session. */
export function createTeamApp(authenticationHandlers: IAuthenticationHandler[] = []): Promise<IExpressApplication> {
    return ExpressFactory.useSettings({ "express-cookies": { keys: ["test"] } }).useModules([{
        name: "team-app",
        dependencies: [ExpressSessionModule, ExpressIdentityModule],
        configure: ({ config }) => {
            config.get(IExpressSessionConfiguration).useCookieSession({ secure: false });
            config.get(IExpressIdentityConfiguration).useLoginSession({ failureRedirectUrl: "/login", returnToUrlKey: "return_to" });
            authenticationHandlers.forEach(handler => config.get(IExpressIdentityConfiguration).useAuthentication(handler));

            const logIn = (req: express.Request, claims: ITeamClaims) => {
                req.context.loginSession!.start(claims);
                // the app keeps a value of its own beside the claims
                req.context.session!.values.teamToken = `token for ${claims.team}`;
            };

            const router = express.Router();

            router.get("/login", (req, res) => {
                res.json({ isAuthenticated: req.context.identity!.isAuthenticated });
            });

            router.post("/login", (req, res) => {
                logIn(req, { id: "1", team: <string>req.query.team });
                res.sendStatus(204);
            });

            router.put("/login", (req, res) => {
                req.context.session!.delete();
                req.context.loginSession!.start({ id: "1", team: req.query.team });
                res.sendStatus(204);
            });

            router.patch("/login", authorization(), (req, res) => {
                logIn(req, { ...req.context.identity!.claims, team: <string>req.query.team });
                res.json(req.context.identity!.claims);
            });

            router.get("/reports", authorization(), (req, res) => {
                res.json({ claims: req.context.identity!.claims, teamToken: req.context.session!.values.teamToken });
            });

            router.get("/logout", (req, res) => {
                req.context.loginSession!.end();
                req.context.session!.values.teamToken = undefined;
                res.redirect("/login");
            });

            config.get(IExpressConfiguration).use(router);
        }
    }])
    .create();
}

function isHttpError(err: Error): err is HttpError {
    return (<HttpError>err).status !== undefined && (<HttpError>err).statusCode !== undefined;
}