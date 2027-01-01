import { IRequestContext } from "@shrub/express";
import { Request } from "express";
import { HttpError } from "http-errors";

export type AuthenticationVerifyResult = {
    /** Indicates the authentication was successful. Without claims, an error is passed to the app's error handler instead. */
    readonly success: (claims: any) => void;
    /** Indicates the authentication failed (e.g. invalid credentials). */
    readonly fail: (message: string) => void;
    /** Indicates an error occurred during authentication. */
    readonly error: (err: Error) => void;
    /** Indicates the authentication should be skipped and allow the next handler to process the request. */
    readonly skip: () => void;
};

export interface IChallengeParameters {
    readonly [key: string]: string | number | boolean;
}

export interface IChallengeResult {
    /** Redirects the user to the specified url. */
    readonly redirect: (url: string) => void;
    /** Sends the specified HTTP error. */
    readonly send: (err: HttpError) => void;
    /** Indicates an error occurred while attempting to challenge the authentication. */
    readonly error: (err: Error) => void;
};

export interface IDenyResult {
    /** Redirects the user to the specified url. */
    readonly redirect: (url: string) => void;
    /** Sends the specified HTTP error. */
    readonly send: (err: HttpError) => void;
    /** Indicates an error occurred while attempting to deny the authentication. */
    readonly error: (err: Error) => void;
};

/** An observer for the authentication login/logout events. */
export interface IAuthenticationObserver {
    /** Gets invoked when a user has logged in. */
    readonly onLogin?: (context: IRequestContext, claims: any) => void;
    /** Gets invoked when a user has logged out. The claims are those the request was authenticated with, or those of the login when it had none. */
    readonly onLogout?: (context: IRequestContext, claims: any) => void;
}

/** 
 * Handles authenticating a request. 
 * If authenticate, challenge or deny throws or rejects before it answers, the error is passed to the app's error handler.
 * The first answer from authenticate is the one that counts, and skip is an answer too. Anything it does after that,
 * such as answering again or throwing, is ignored without a sign, because the request has already moved on.
 */
export interface IAuthenticationHandler extends IAuthenticationObserver {
    /** The default scheme name for the authentication handler. */
    readonly scheme: string;
    /** Authenticates the current request. */
    readonly authenticate: (context: IRequestContext, result: AuthenticationVerifyResult) => void | Promise<void>;
    /** 
     * Challenges the current authentication scheme. 
     * This is typically invoked when a request requires a user to be authenticated using this scheme.
     * If not defined, the default is to send a 401 status.
     */
    readonly challenge?: (req: Request, result: IChallengeResult, parameters?: IChallengeParameters, message?: string) => void | Promise<void>;
    /** 
     * Denies access for the current user. 
     * This is invoked when a user has been authenticated using this scheme but failed authorization.
     * If not defined, the default is to send a 403 status.
     */
    readonly deny?: (req: Request, result: IDenyResult) => void | Promise<void>;
}