import { NextFunction, Request, Response } from "express";
import { createConfig, IModule, IModuleConfigurator, IModuleInitializer } from "@shrub/core";
import { ExpressModule, IExpressConfiguration } from "@shrub/express";
import { ExpressSessionModule } from "@shrub/express-session";
import { IAuthenticationHandler } from "./authentication";
import { identityMiddleware, IIdentityOptions } from "./identity";
import { ILoginSessionOptions, loginSessionAuthentication, loginSessionMiddleware } from "./login-session";
import { ITokenOptions, tokenMiddleware } from "./token";

export const IExpressIdentityConfiguration = createConfig<IExpressIdentityConfiguration>();
export interface IExpressIdentityConfiguration {
    /** Authenticates requests with a handler. When several handlers find a user in a request, such as a login session and a bearer token, the one added first decides who it is from. */
    useAuthentication(handler: IAuthenticationHandler): void;
    /** 
     * Keeps users logged in with req.context.loginSession, and authenticates the requests that follow. 
     * The login is kept in the session, so call useCookieSession() on IExpressSessionConfiguration too. 
     * It takes its place among the authentication handlers in the order of the calls. 
     */
    useLoginSession(options?: ILoginSessionOptions): void;
    useTokenOptions(options: ITokenOptions): void;
}

/** 
 * Express module that installs identity and token middleware, and a login session when an app uses one. Note, the package also supports authorization 
 * but this is not installed by default and needs to be added via the authorization middleware; this allows
 * better control over the endpoints that require and do not require authorization.
 */
export class ExpressIdentityModule implements IModule {
    private readonly options: IIdentityOptions = { authenticationHandlers: [] };
    private loginSessionOptions?: ILoginSessionOptions;
    private tokenOptions?: ITokenOptions;

    readonly name = "express-identity";
    readonly dependencies = [
        ExpressModule,
        ExpressSessionModule
    ];

    initialize({ config }: IModuleInitializer): void {
        config(IExpressIdentityConfiguration).register(() => ({
            useAuthentication: handler => {
                // ignore the handler if one is already registered with the same scheme
                // this is useful for scenarios where multiple modules try to register the same handler
                if (!this.hasHandler(handler.scheme)) {
                    this.options.authenticationHandlers.push(handler);
                }
            },
            useLoginSession: options => {
                if (this.loginSessionOptions) {
                    throw new Error("A login session is already in use.");
                }

                const loginSessionOptions = options || {};
                const handler = loginSessionAuthentication(loginSessionOptions);
                if (this.hasHandler(handler.scheme)) {
                    throw new Error(`A login session cannot be used beside another authentication handler with the '${handler.scheme}' scheme.`);
                }

                this.loginSessionOptions = loginSessionOptions;
                this.options.authenticationHandlers.push(handler);
            },
            useTokenOptions: options => {
                if (this.tokenOptions) {
                    throw new Error("Token options have already been set.");
                }

                this.tokenOptions = options
            }
        })); 
    }

    configure({ config }: IModuleConfigurator): void {
        config.get(IExpressConfiguration).use((req: Request, res: Response, next: NextFunction) => {
            return tokenMiddleware(this.tokenOptions || {})(req, res, next);
        });

        config.get(IExpressConfiguration).use((req: Request, res: Response, next: NextFunction) => {
            return this.loginSessionOptions ? loginSessionMiddleware(this.loginSessionOptions)(req, res, next) : next();
        });

        config.get(IExpressConfiguration).use((req: Request, res: Response, next: NextFunction) => {
            return identityMiddleware(this.options)(req, res, next);
        });
    }

    private hasHandler(scheme: string): boolean {
        return this.options.authenticationHandlers.some(handler => handler.scheme === scheme);
    }
}