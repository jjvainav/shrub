import { NextFunction, Request, Response } from "express";
import createError, { HttpError } from "http-errors";
import { IAuthenticationHandler } from "./authentication";

declare module "@shrub/express/dist/request-context" {
    interface IRequestContext {
        token?: string;
    }
}

/** Defines options for parsing the bearer token from a request. */
export interface ITokenOptions {
    /** The parameter key to use when processing an access token from a query string or url-encoded body; the default is access_token. */
    readonly key?: string;
}

/** Defines options for the token authentication handler. */
export interface ITokenAuthenticationOptions {
    /** An optional realm to include with the response header. */
    readonly realm?: string;
    /** Gets one or more scopes for the provided claims; this is used when denying an unauthenticated request. */
    readonly getScopes?: (claims: any) => string | string[];
    /** 
     * A callback to verify the bearer token and return the identity claims associated with the token if successful. 
     * If it throws or rejects before it answers, or succeeds without claims, an error is passed to the app's error handler.
     * Its first answer is the one that counts.
     */
    readonly verifyToken: (token: string, success: (claims: any) => void, fail: (reason: string) => void) => void | Promise<void>;
}

interface IAuthenticateHeaderOptions {
    readonly error: string;
    readonly description?: string;
    readonly realm?: string;
    readonly scope?: string | string[];
}

/** Express middleware for parsing bearer tokens for a request. */
export const tokenMiddleware = (options: ITokenOptions) => (req: Request, res: Response, next: NextFunction) => {
    // a token can come from the header, a form or the query string: https://tools.ietf.org/html/rfc6750#section-2
    if (req.headers) {
        const key = options.key || "access_token";
        const match = req.headers.authorization && req.headers.authorization.match(/^Bearer\s(.*)$/i);
        const tokens = [
            match && match[1],
            hasFormContentType(req) && req.body && req.body[key],
            req.query && req.query[key]
        ].filter(token => token);

        if (tokens.length > 1) {
            return next(invalidRequest("Multiple access tokens found."));
        }

        const [token] = tokens;
        req.context.token = typeof token === "string" ? token : undefined;
    }

    next();
};

/** 
 * Bearer token authentication handler. https://tools.ietf.org/html/rfc6750 
 * Note: tokenMiddleware must also be used if this is intended to be used in the express middleware pipeline.
 */
export function tokenAuthentication(options: ITokenAuthenticationOptions): IAuthenticationHandler {
    return {
        scheme: "bearer-token",
        authenticate: (context, result) => {
            // another handler can set the token too
            if (!context.token || typeof context.token !== "string") {
                return result.skip();
            }

            return options.verifyToken(
                context.token,
                claims => result.success(claims),
                reason => result.fail(reason));
        },
        challenge: (req, result, parameters, message) => result.send(invalidToken(message)),
        deny: (req, result) => {
            if (req.context.identity && req.context.identity.claims) {
                const scopes = options.getScopes && options.getScopes(req.context.identity.claims);
                return result.send(insufficientScope(options.realm, scopes));
            }   
            
            result.error(new Error("Invalid identity authorization or token, no scopes found."));
        }
    };
}

/** Reads the header itself, because req.is finds no content type when a request has no content length, such as one from a controller invoker. */
function hasFormContentType(req: Request): boolean {
    const [mediaType] = (req.headers["content-type"] || "").split(";", 1);
    return mediaType.trim().toLowerCase() === "application/x-www-form-urlencoded";
}

// send a WWW-Authenticate header with the 4xx responses: https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/WWW-Authenticate
// the responses are based on: https://tools.ietf.org/html/rfc6750#section-3

function invalidRequest(realm?: string, description?: string): HttpError {
    description = description || "Invalid request."
    return createError(400, description, {
        headers: {
            "WWW-Authenticate": buildAuthenticateHeader({
                error: "invalid_request",
                description,
                realm
            })
        }
    });
}

function invalidToken(realm?: string, description?: string): HttpError {
    description = description || "Invalid or missing token."
    return createError(401, description, {
        headers: {
            "WWW-Authenticate": buildAuthenticateHeader({
                error: "invalid_token",
                description,
                realm
            })
        }
    });
}

function insufficientScope(realm: string | undefined, scope?: string | string[]): HttpError {
    return createError(403, "Insufficient scope.", {
        headers: {
            "WWW-Authenticate": buildAuthenticateHeader({
                error: "insufficient_scope",
                description: "Insufficient scope.",
                realm,
                scope
            })
        }
    });
}

function buildAuthenticateHeader(options: IAuthenticateHeaderOptions): string {
    let result = "";

    if (options.realm) {
        result = `Bearer realm="${options.realm}" `;
    }

    result += `error="${options.error}" `;

    if (options.description) {
        result += `error_description="${options.description}" `;
    }

    if (options.scope) {
        const scope = Array.isArray(options.scope) ? options.scope.join(" ") : options.scope;
        result += `scope="${scope}" `;
    }

    return result.trim();
}