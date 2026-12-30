import { Request } from "express";
import createError from "http-errors";
import { IAuthenticationHandler, IChallengeParameters, IChallengeResult, IDenyResult } from "./authentication";

/** Defines options for the session authentication handler. */
export interface ISessionAuthenticationOptions {
    /** An optional redirect url for an unauthorized request; otherwise, a 403 status will be returned. */
    readonly deniedRedirectUrl?: string;
    /** An optional redirect url for an unauthenticated request; otherwise, a 401 status will be returned. */
    readonly failureRedirectUrl?: string;
    /** An optional query parameter key identifying the original request that was not authorized and will be passed to the failureRedirectUrl if one was specified. */
    readonly returnToUrlKey?: string;
    /** The session key for the user's session; the default is 'claims'. */
    readonly sessionKey?: string;
    /** An optional function for serializing the claims object before saving it to a user session. */
    readonly serialize?: (claims: any) => any;
    /** An optional function for deserializing the claims authorization information stored in a session. */
    readonly deserialize?: (data: any) => any;
}

interface IIdentitySession {
    claims: any;
}

const defaultSessionKey = "identity";

/** 
 * Creates an authentication handler that manages authenticating identity information stored in the current user session.
 * Important: when using session authentication you must manually enable the session middleware via the ExpressSession module configuration.
 */
export function sessionAuthentication(options?: ISessionAuthenticationOptions): IAuthenticationHandler {
    options = options || {};
    const key = options.sessionKey || defaultSessionKey;

    return {
        scheme: "session",
        authenticate: (context, result) => {
            if (!context.session) {
                return result.error(new Error("Session middleware not installed."));
            }

            const session = decode<IIdentitySession>(<string>context.session.values[key]);
            if (!session) {
                return result.skip();
            }

            if (!session.claims) {
                // TODO: instead of failing remove session state and skip?
                return result.fail("Identity missing in session store.");
            }

            result.success(session.claims);
        },
        challenge: (req, result, parameters) => tryChallengeRedirect(req, result, parameters || {}, options!),
        deny: (req, result) => tryRedirect(result, 403, options!.deniedRedirectUrl),
        onLogin: (context, claims) => {
            if (!context.session) {
                throw new Error("Session middleware not installed.");
            }

            const session: IIdentitySession = { claims: options!.serialize ? options!.serialize(claims) : claims };
            context.session.values[key] = encode(session);
        },
        onLogout: context => {
            if (!context.session) {
                throw new Error("Session middleware not installed.");
            }

            context.session.values[key] = undefined;
        }
    };
}

function tryChallengeRedirect(req: Request, result: IChallengeResult, parameters: IChallengeParameters, options: ISessionAuthenticationOptions): void {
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
    const [urlWithoutFragment] = url.split("#", 1);
    const fragment = url.slice(urlWithoutFragment.length);
    const [address] = urlWithoutFragment.split("?", 1);
    const query = urlWithoutFragment.slice(address.length);
    const addressWithPath = address.replace(/^https?:\/\/[^/]+$/i, "$&/");

    const keys = Object.keys(parameters);
    if (!keys.length) {
        return `${addressWithPath}${query}${fragment}`;
    }

    const searchParams = new URLSearchParams(query);
    for (const key of keys) {
        searchParams.set(key, String(parameters[key]));
    }

    return `${addressWithPath}?${searchParams}${fragment}`;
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