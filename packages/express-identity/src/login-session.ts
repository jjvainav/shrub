import { IRequestContext } from "@shrub/express";
import { ISession } from "@shrub/express-session";
import { NextFunction, Request, Response } from "express";
import createError from "http-errors";
import { IAuthenticationHandler, IChallengeParameters, IChallengeResult, IDenyResult } from "./authentication";

declare module "@shrub/express/dist/request-context" {
    interface IRequestContext {
        /** The login session, if the app uses one. */
        loginSession?: ILoginSession;
    }
}

/** Keeps a user logged in from one request to the next. */
export interface ILoginSession {
    /** Logs in the user with these claims from the next request on, in place of anyone who already is. Other values of the session stay; calling session.delete() first removes those too. */
    start(claims: any): void;
    /** Logs the user out from the next request on. Other values of the session stay; session.delete() removes those too. */
    end(): void;
}

/** Defines options for the login session. */
export interface ILoginSessionOptions {
    /** An optional redirect url for an unauthorized request; otherwise, a 403 status will be returned. */
    readonly deniedRedirectUrl?: string;
    /** An optional redirect url for an unauthenticated request; otherwise, a 401 status will be returned. */
    readonly failureRedirectUrl?: string;
    /** An optional query parameter key identifying the original request that was not authorized. If a failureRedirectUrl was specified, the parameter is added to its query, before any fragment. */
    readonly returnToUrlKey?: string;
    /** The key in the session that the login is kept under; the default is 'identity'. */
    readonly sessionKey?: string;
}

interface IStoredLogin {
    readonly claims: any;
}

const defaultSessionKey = "identity";

export const loginSessionMiddleware = (options: ILoginSessionOptions) => (req: Request, res: Response, next: NextFunction) => {
    req.context.loginSession = createLoginSession(getSession(req.context), getSessionKey(options));
    next();
};

export function sessionAuthentication(options: ILoginSessionOptions): IAuthenticationHandler {
    return {
        scheme: "session",
        authenticate: (context, result) => {
            const login = decode<IStoredLogin>(<string>getSession(context).values[getSessionKey(options)]);
            if (!login) {
                return result.skip();
            }

            if (!login.claims) {
                // TODO: instead of failing remove session state and skip?
                return result.fail("Identity missing in session store.");
            }

            result.success(login.claims);
        },
        challenge: (req, result, parameters) => tryChallengeRedirect(req, result, parameters || {}, options),
        deny: (req, result) => tryRedirect(result, 403, options.deniedRedirectUrl)
    };
}

function createLoginSession(session: ISession, key: string): ILoginSession {
    return {
        start: claims => {
            if (!claims) {
                throw new Error("A login session cannot start without claims.");
            }

            const login: IStoredLogin = { claims };
            session.values[key] = encode(login);
            // logging in again with the same claims renews the session too
            session.keepAlive();
        },
        end: () => {
            session.values[key] = undefined;
        }
    };
}

function getSession(context: IRequestContext): ISession {
    if (!context.session) {
        throw new Error("A login session needs a session, call useCookieSession() on IExpressSessionConfiguration.");
    }

    return context.session;
}

function getSessionKey(options: ILoginSessionOptions): string {
    return options.sessionKey || defaultSessionKey;
}

function tryChallengeRedirect(req: Request, result: IChallengeResult, parameters: IChallengeParameters, options: ILoginSessionOptions): void {
    if (options.failureRedirectUrl) {
        // add the 'return to' url to the parameters if one does not exist already
        parameters = options.returnToUrlKey && !parameters[options.returnToUrlKey]
            ? { ...parameters, [options.returnToUrlKey]: req.originalUrl }
            : parameters;

        return tryRedirect(result, 401, addParameters(options.failureRedirectUrl.trim(), parameters));
    }

    return tryRedirect(result, 401, undefined);
}

function addParameters(url: string, parameters: IChallengeParameters): string {
    const keys = Object.keys(parameters);
    if (!keys.length) {
        return url;
    }

    const [urlWithoutFragment] = url.split("#", 1);
    const fragment = url.slice(urlWithoutFragment.length);
    const [urlWithoutQuery] = urlWithoutFragment.split("?", 1);

    const searchParams = new URLSearchParams(urlWithoutFragment.slice(urlWithoutQuery.length));
    for (const key of keys) {
        searchParams.set(key, String(parameters[key]));
    }

    return `${urlWithoutQuery}?${searchParams}${fragment}`;
}

function tryRedirect(result: IChallengeResult | IDenyResult, status: number, url?: string): void {
    if (url) {
        result.redirect(url);
    }
    else {
        result.send(createError(status));
    }
}

function decode<T>(value?: string): T | undefined {
    return value && JSON.parse(Buffer.from(value, "base64").toString("utf8"));
}

function encode(obj: any): string {
    return Buffer.from(JSON.stringify(obj)).toString("base64");
}