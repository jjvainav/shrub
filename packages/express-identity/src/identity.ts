import { IRequestContext } from "@shrub/express";
import { NextFunction, Request, Response } from "express";
import createError from "http-errors";
import { AuthenticationVerifyResult, IAuthenticationHandler, IChallengeParameters, IChallengeResult, IDenyResult } from "./authentication";
import { toError } from "./utils";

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

/** 
 * The user of the current request. 
 * Each request is authenticated by the authentication handlers, which find the user's claims in it, such as in a login session or a bearer token. 
 * From then on, the user stays the same until the request is answered.
 */
export interface IIdentity {
    /** The authentication scheme responsible for authenticating or denying the user. */
    readonly scheme?: string;
    /** The claims for the currently authenticated user. */
    readonly claims?: any;
    /** Indicates if the current request has an authenticated user; if not defined, then the current request has not yet been authenticated. */
    readonly isAuthenticated?: boolean;
    /** Challenges the current authentication scheme. This is intended to be used inside express middleware. */
    challenge(req: Request, res: Response, next: NextFunction, options?: IChallengeOptions): void;
    /** Denies access for the current user. This is intended to be used inside express middleware. */
    deny(req: Request, res: Response, next: NextFunction): void;
}

/** Defines options for the identity middleware. */
export interface IIdentityOptions {
    /** A list of authentication handlers responsible for authenticating a request. */
    readonly authenticationHandlers: IAuthenticationHandler[];
}

interface IAuthenticationAnswer {
    readonly isAuthenticated: boolean;
    readonly scheme?: string;
    readonly claims?: any;
    /** True if an authentication handler reported a failure. */
    readonly isChallenged?: boolean;
    /** The reason an authentication handler gave for a failure. */
    readonly message?: string;
    readonly error?: Error;
}

/** Identity middleware for adding the identity and authenticating the current request. */
export const identityMiddleware = (options: IIdentityOptions) => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const handlers = options.authenticationHandlers;
    let answer: IAuthenticationAnswer | undefined;

    const identity = createIdentity(handlers, () => answer);
    req.context.identity = identity;

    try {
        answer = await authenticate(handlers, req.context);
        if (answer.isChallenged) {
            identity.challenge(req, res, next);
        }
        else {
            next(answer.error);
        }
    }
    catch (err) {
        next(err);
    }
};

function createIdentity(handlers: IAuthenticationHandler[], getAnswer: () => IAuthenticationAnswer | undefined): IIdentity {
    return {
        get claims(): any {
            return getAnswer()?.claims;
        },
        get isAuthenticated(): boolean | undefined {
            return getAnswer()?.isAuthenticated;
        },
        get scheme(): string | undefined {
            return getAnswer()?.scheme;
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
            const handler = this.scheme && getHandler(handlers, this.scheme);

            if (handler) {
                deny(handler, req, res, next);
            }
            else {
                next(createError(403));
            }
        }
    };
}

async function authenticate(handlers: IAuthenticationHandler[], context: IRequestContext): Promise<IAuthenticationAnswer> {
    for (const handler of handlers) {
        const answer = await authenticateWithHandler(handler, context);
        if (answer !== "skipped") {
            return answer;
        }
    }

    return { isAuthenticated: false };
}

function authenticateWithHandler(handler: IAuthenticationHandler, context: IRequestContext): Promise<IAuthenticationAnswer | "skipped"> {
    // a promise settles once, so anything the handler does after its first answer changes nothing
    return new Promise(resolve => {
        const error = (err: Error) => resolve({ isAuthenticated: false, error: toHandlerError(err, handler, "authenticate") });

        invokeAuthenticate(handler, context, {
            success: claims => claims
                ? resolve({ isAuthenticated: true, scheme: handler.scheme, claims })
                : error(new Error(`The authenticate function of the '${handler.scheme}' authentication handler succeeded without claims.`)),
            fail: message => resolve({ isAuthenticated: false, scheme: handler.scheme, isChallenged: true, message }),
            error,
            skip: () => resolve("skipped")
        });
    });
}

async function invokeAuthenticate(handler: IAuthenticationHandler, context: IRequestContext, result: AuthenticationVerifyResult): Promise<void> {
    try {
        await handler.authenticate(context, result);
    }
    catch (err: any) {
        result.error(err);
    }
}

async function challenge(handler: IAuthenticationHandler, parameters: IChallengeParameters | undefined, message: string | undefined, req: Request, res: Response, next: NextFunction): Promise<void> {
    if (!handler.challenge) {
        return next(createError(401));
    }

    const result = createHandlerResult(handler, "challenge", res, next);
    try {
        await handler.challenge(req, result, parameters, message);
    }
    catch (err: any) {
        result.error(err);
    }
}

async function deny(handler: IAuthenticationHandler, req: Request, res: Response, next: NextFunction): Promise<void> {
    if (!handler.deny) {
        return next(createError(403));
    }

    const result = createHandlerResult(handler, "deny", res, next);
    try {
        await handler.deny(req, result);
    }
    catch (err: any) {
        result.error(err);
    }
}

/** 
 * Creates the result for a handler to challenge or deny a request with. Next is only ever invoked with an error, since handlers 
 * down the chain can challenge and deny too, and only with the first one, since a handler can send an error and then throw. 
 */
function createHandlerResult(handler: IAuthenticationHandler, functionName: "challenge" | "deny", res: Response, next: NextFunction): IChallengeResult & IDenyResult {
    let hasPassedError = false;
    const passError = (err: Error) => {
        if (!hasPassedError) {
            hasPassedError = true;
            next(toHandlerError(err, handler, functionName));
        }
    };

    return { redirect: url => res.redirect(url), send: passError, error: passError };
}

function toHandlerError(value: unknown, handler: IAuthenticationHandler, functionName: "authenticate" | "challenge" | "deny"): Error {
    return toError(value, `The ${functionName} function of the '${handler.scheme}' authentication handler`);
}

function getHandler(handlers: IAuthenticationHandler[], scheme: string): IAuthenticationHandler | undefined {
    for (const handler of handlers) {
        if (handler.scheme === scheme) {
            return handler;
        }
    }

    return undefined;
}