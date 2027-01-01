import { IRequestContext } from "@shrub/express";
import { toError } from "@shrub/express/dist/to-error";
import { NextFunction, Request, Response } from "express";
import createError from "http-errors";
import { AuthenticationVerifyResult, IAuthenticationHandler, IAuthenticationObserver, IChallengeParameters, IChallengeResult, IDenyResult } from "./authentication";

declare module "@shrub/express/dist/request-context" {
    interface IRequestContext {
        identity?: IIdentity;
    }
}

export interface IChallengeOptions {
    /** A set of parameters that get passed to an authentication handler when challenging authorization. */
    readonly parameters?: IChallengeParameters;
    /** An optional scheme to challenge. */
    readonly scheme?: string;
}

/** Manages authenticated users for a request. */
export interface IIdentity {
    /** The authentication scheme responsible for authenticating or denying the user. */
    readonly scheme?: string;
    /** The claims for the currently authenticated user. */
    readonly claims?: any;
    /** Indicates if the current request has an authenticated user; if not defined, then the current request has not yet been authenticated. */
    readonly isAuthenticated?: boolean;
    /** Authenticates the current request. */
    authenticate(): Promise<IAuthenticateResult>;
    /** Challenges the current authentication scheme. This is intended to be used inside express middleware. */
    challenge(req: Request, res: Response, next: NextFunction, options?: IChallengeOptions): void;
    /** Denies access for the current user. This is intended to be used inside express middleware. */
    deny(req: Request, res: Response, next: NextFunction): void;    
    /** Invoke to create a new session for an authenticated user with the provided claims. */
    login(claims: any): void;
    /** Invoke to log out and destroy the current session. */
    logout(): void;
}

/** The result from initializing and authenticating an identity for the current request. */
export interface IAuthenticateResult {
    /** An error if the creation or authentication of the identity resulted in an error. */
    readonly error?: Error;
    /** This will be the authentication handler if a failure was reported by an authentication handler. */
    readonly handler?: IAuthenticationHandler;
    /** True if the request has been authenticated. */
    readonly isAuthenticated?: boolean;
    /** True if the request authentication had failed; the handler will be the handler that challenged the authentication. */
    readonly isChallenged?: boolean;
    /** True if the request was authenticated but was not authorized to make the request. */
    readonly isDenied?: boolean;
    /** An optional message describing the result of the authentication. */
    readonly message?: string;
}

/** Defines options for the identity middleware. */
export interface IIdentityOptions {
    /** A list of authentication handlers responsible for authenticating a request. */
    readonly authenticationHandlers: IAuthenticationHandler[];
    /** An optional list of authentication observers. */
    readonly authenticationObservers?: IAuthenticationObserver[];
}

/** Identity middleware for adding the identity and authenticating the current request. */
export const identityMiddleware = (options: IIdentityOptions) => (req: Request, res: Response, next: NextFunction) => {
    const identity = createIdentity(req.context, options);
    req.context.identity = identity
    identity.authenticate().then(result => {
        if (result.isChallenged) {
            identity.challenge(req, res, next);
        }
        else if (result.isDenied) {
            identity.deny(req, res, next);
        }
        else {
            next(result.error);
        }
    })
    .catch(err => next(err));
};

function createIdentity(context: IRequestContext, options: IIdentityOptions): IIdentity {
    const handlers = options.authenticationHandlers;
    let result: IAuthenticateResult | undefined;
    let scheme: string | undefined;
    let claims: any;

    return {
        get claims(): string | undefined {
            return claims;
        },
        get isAuthenticated(): boolean | undefined { 
            return result && result.isAuthenticated === true;
        },
        get scheme(): any {
            return scheme;
        },
        authenticate(): Promise<IAuthenticateResult> {
            if (options.authenticationHandlers.length) {
                return new Promise<IAuthenticateResult>((resolve, reject) => {
                    // index for the current authentication handler
                    let index = 0;
                    const authenticateWithCurrentHandler = () => {
                        const handler = options.authenticationHandlers[index];
                        (async () => handler.authenticate(context, verifyResult))()
                            .catch(err => reject(toError(err, describeFunction(handler, "authenticate"))));
                    };
                    const verifyResult: AuthenticationVerifyResult = {
                        success: c => {
                            if (result) { throw new Error("Authentication processing is already done."); }
                            if (!c) { throw new Error("claims required"); }
            
                            scheme = options.authenticationHandlers[index].scheme;
                            claims = c;
            
                            result = { isAuthenticated: true };
                            resolve(result);
                        },
                        fail: message => {
                            if (result) { throw new Error("Authentication processing is already done."); }

                            scheme = options.authenticationHandlers[index].scheme;
                            result = { handler: options.authenticationHandlers[index], isChallenged: true, message };
                            resolve(result);
                        },
                        error: error => {
                            if (result) { throw new Error("Authentication processing is already done."); }
                            result = { error: toError(error, describeFunction(options.authenticationHandlers[index], "authenticate")) };
                            resolve(result);
                        },
                        skip: () => {
                            if (result) { throw new Error("Authentication processing is already done."); }
            
                            index++;
                            if (options.authenticationHandlers.length > index) {
                                authenticateWithCurrentHandler();
                            }
                            else {
                                result = { isAuthenticated: false };
                                resolve(result);
                            }
                        }
                    };
            
                    // this will initiate the first authentication handler; each handler is expected
                    // to invoke one of the result functions and if the handler wants to ignore or pass
                    // the request to the next handler it should invoke 'skip'
                    authenticateWithCurrentHandler();
                });
            }
            

            result = { isAuthenticated: false };
            return Promise.resolve(result);
        },
        challenge: function(req: Request, res: Response, next: NextFunction, options?: IChallengeOptions) {
            const scheme = options && options.scheme || this.scheme;

            if (scheme) {
                const handler = getHandler(handlers, scheme);
                if (!handler) {
                    throw new Error(`Invalid scheme (${scheme}), no authentication handler found.`);
                }

                challenge(handler, options && options.parameters, undefined, req, res, next);
            }
            else if (handlers.length === 1) {
                challenge(handlers[0], options && options.parameters, undefined, req, res, next);
            }
            else if (handlers.length === 0) {
                throw new Error("No authentication handlers have been registered.");
            }
            else {
                throw new Error("Multiple authentication handlers registered and no default scheme defined.");
            }
        },
        deny: function(req: Request, res: Response, next: NextFunction) {
            const handler = scheme && getHandler(options.authenticationHandlers, scheme);

            if (handler) {
                deny(handler, req, res, next);
            }
            else {
                next(createError(403));
            }
        }, 
        login: function(claims: any) {
            // note: When a user is logged in do not set the claims, the authentication handlers
            // are responsible for processing requests and setting the claims. In general,
            // the claims will be available upon the next request.
            on(options.authenticationHandlers, o => o.onLogin, fn => fn(context, claims));
            on(options.authenticationObservers, o => o.onLogin, fn => fn(context, claims));
        },
        logout: function() {
            if (this.isAuthenticated) {
                on(options.authenticationHandlers, o => o.onLogout, fn => fn(context, (<any>this).claims));
                on(options.authenticationObservers, o => o.onLogout, fn => fn(context, (<any>this).claims));

                scheme = undefined;
                claims = undefined;
            }
        }
    };
}

function on<TFunction extends Function>(
    observers: IAuthenticationObserver[] | undefined, 
    getCallback: (observer: IAuthenticationObserver) => TFunction | undefined,
    invoke: (fn: TFunction) => void): void {
    if (observers) {
        observers.forEach(observer => {
            const fn = getCallback(observer);
            if (fn) {
                invoke(fn);
            }
        });
    }
}

function challenge(handler: IAuthenticationHandler, parameters: IChallengeParameters | undefined, message: string | undefined, req: Request, res: Response, next: NextFunction): void {
    if (handler.challenge) {
        answer(describeFunction(handler, "challenge"), res, next, result => handler.challenge!(req, result, parameters, message));
    }
    else {
        next(createError(401));
    }
}

function deny(handler: IAuthenticationHandler, req: Request, res: Response, next: NextFunction): void {
    if (handler.deny) {
        answer(describeFunction(handler, "deny"), res, next, result => handler.deny!(req, result));
    }
    else {
        next(createError(403));
    }
}

/** 
 * Lets a handler's function answer the request. Next is only ever invoked with an error, since handlers down the chain 
 * can challenge and deny too, and only with the first one, since a function can send an error and then throw. 
 */
function answer(functionDescription: string, res: Response, next: NextFunction, invoke: (result: IChallengeResult & IDenyResult) => void): void {
    let hasPassedError = false;
    const passError = (err: unknown) => {
        if (!hasPassedError) {
            hasPassedError = true;
            next(toError(err, functionDescription));
        }
    };

    (async () => invoke({ redirect: url => res.redirect(url), send: passError, error: passError }))().catch(passError);
}

function describeFunction(handler: IAuthenticationHandler, name: "authenticate" | "challenge" | "deny"): string {
    return `The ${name} function of the '${handler.scheme}' authentication handler`;
}

function getHandler(handlers: IAuthenticationHandler[], scheme: string): IAuthenticationHandler | undefined {
    for (const handler of handlers) {
        if (handler.scheme === scheme) {
            return handler;
        }
    }

    return undefined;
}