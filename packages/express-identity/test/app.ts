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
    readonly isAuthenticated?: boolean;
    readonly scheme?: string;
    readonly claims: any;
}

export interface ILoginRequest {
    readonly id: string;
    readonly scope: string;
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

export function createTestApp(authenticationHandlers: IAuthenticationHandler[], authorizationOptions?: IAuthorizationOptions, tokenOptions?: ITokenOptions): Promise<IExpressApplication> {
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

            // the login/logout routes are to simply test the identity login/logout methods
            router.post("/login", (req, res) => {
                const claims = <ILoginRequest><unknown>req.query;
                req.context.identity!.login(claims);
                res.status(200).json(claims);
            });

            router.post("/logout", (req, res) => {
                req.context.identity!.logout();
                res.status(200).json({ success: true });
            });

            router.post("/logout/test", (req, res, next) => {
                req.context.identity!.logout();
                next();
            }, ...requestHandlers);

            if (tokenOptions) {
                config.get(IExpressIdentityConfiguration).useTokenOptions(tokenOptions);
            }

            config.get(IExpressSessionConfiguration).useCookieSession({ secure: false, signed: false });

            // register the authentication handlers
            authenticationHandlers.forEach(handler => config.get(IExpressIdentityConfiguration).useAuthentication(handler));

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

function isHttpError(err: Error): err is HttpError {
    return (<HttpError>err).status !== undefined && (<HttpError>err).statusCode !== undefined;
}