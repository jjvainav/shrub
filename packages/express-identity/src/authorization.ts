import { Request, RequestHandler } from "express";
import { IChallengeParameters } from "./authentication";

/** 
 * A callback to authorize the provided claims info.
 * If it throws or rejects, the request is not authorized and the error is passed to the app's error handler.
 */
export type AuthorizeCallback = (context: IAuthorizeContext) => Promise<boolean>;

/** Defines the context in which to authorize a request. */
export interface IAuthorizeContext {
    /** The claims for the currently authenticated user. */
    readonly claims: any;
    /** The request to authorize. */
    readonly request: Request;
}

/** Defines a set of options for the authorization middleware. */
export interface IAuthorizationOptions {
    /** An optional set of parameters (or a request callback that returns parameters) that will get passed to the authentication handler challenging authorization. */
    readonly challengeParameters?: IChallengeParameters | ((req: Request) => IChallengeParameters);
    /** 
     * An optional callback to verify and authorize the specified claims information. 
     * If omitted, the authorization middleware will only verify that a request is made by an authenticated user.
     */
    readonly verify?: AuthorizeCallback;
}

/** Route middleware for requests that require user authorization. If no options are provided the middleware will simply verify if the request has an authenticated user. */
export function authorization(verifyOrOptions?: AuthorizeCallback | IAuthorizationOptions): RequestHandler {
    let challengeParameters: IChallengeParameters | ((req: Request) => IChallengeParameters) | undefined;
    let verify: AuthorizeCallback | undefined;

    verifyOrOptions = verifyOrOptions || {};
    if (typeof verifyOrOptions === "function") {
        verify = verifyOrOptions;
    }
    else {
        challengeParameters = verifyOrOptions.challengeParameters;
        verify = verifyOrOptions.verify;
    }

    const getChallengeParameters = (req: Request) => {
        if (challengeParameters) {
            if (typeof challengeParameters === "function") {
                return challengeParameters(req);
            }

            return challengeParameters;
        }

        return undefined;
    };

    return async (req, res, next) => {
        try {
            const identity = req.context.identity;

            if (!identity) {
                return next(new Error("Identity middleware not installed."));
            }

            if (!identity.isAuthenticated) {
                return identity.challenge(req, res, next, { parameters: getChallengeParameters(req) });
            }

            if (verify && !await verify({ request: req, claims: identity.claims })) {
                return identity.deny(req, res, next);
            }

            next();
        }
        catch (err) {
            // Express continues with the request when next gets certain values, such as undefined or "route"
            next(typeof err === "object" && err ? err : new Error(`The authorization check failed with a value that is not an error: ${String(err)}`, { cause: err }));
        }
    };
}