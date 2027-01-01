import { NextFunction, Request, RequestHandler, Response } from "express";
import { Readable } from "stream";
import { CookieSession, ICookieSessionOptions } from "./cookie-session";
import { ISession } from "./session";

declare module "@shrub/express/dist/request-context" {
    interface IRequestContext {
        /** Session state for the request if session state is available. */
        session?: ISession;
    }
}

/** Cookie session middleware that gets installed by the module. */
export function cookieSession(options: ICookieSessionOptions): RequestHandler {
    return (req, res, next) => {
        if (req.context.session) {
            throw new Error("A Session is already in use.");
        }
    
        if (!req.context.cookies) {
            throw new Error("Cookies must be installed.");
        }

        const session = new CookieSession(req.context.cookies!, options);
        req.context.session = session;

        saveBeforeHeaders(session, req, res, next);
        next();
    }
}

/** Saves the session when the headers of the response are about to be written. An error is passed to the app's error handler once. */
function saveBeforeHeaders(session: CookieSession, req: Request, res: Response, next: NextFunction): void {
    const { end, write, writeHead } = res;
    let pipedStream: Readable | undefined;
    let saveError: unknown;

    // the router that is running has the nearest error handler, and there is none once Express sends its own 404 or 500
    const passError = (err: unknown) => (req.next || next)(err);

    res.on("pipe", stream => pipedStream = stream);

    res.writeHead = (...args: any) => {
        // the error response is sent without the session's changes
        if (!saveError) {
            const cookies = res.getHeader("Set-Cookie");
            // a save that fails can already have added its cookie to the array
            const cookiesBeforeSave = Array.isArray(cookies) ? [...cookies] : cookies;

            try {
                session.saveChanges();
            }
            catch (err) {
                saveError = err;
                clearContent(res);

                if (cookiesBeforeSave !== undefined) {
                    res.setHeader("Set-Cookie", cookiesBeforeSave);
                }

                throw err;
            }
        }

        return writeHead.apply(res, args);
    };

    // Express passes on an error only while a handler runs, and a response can be sent after that, such as a file or Express's
    // own 404 or 500. So end passes the error on itself, and so does write for a piped stream. A handler that calls write may
    // go on writing, so the error is thrown to stop it.
    res.write = (...args: any) => {
        try {
            return write.apply(res, args);
        }
        catch (err) {
            if (err !== saveError || !pipedStream) {
                throw err;
            }

            // what is left of the stream must not end up in the error response
            pipedStream.unpipe(res);
            pipedStream.destroy();
            passError(err);
            return false;
        }
    };

    res.end = (...args: any) => {
        try {
            return end.apply(res, args);
        }
        catch (err) {
            if (err !== saveError) {
                throw err;
            }

            passError(err);
            return res;
        }
    };
}

/** Removes what the response says about content that will not be sent. */
function clearContent(res: Response): void {
    res.statusCode = 500;

    for (const name of [
        "Cache-Control",
        "Content-Disposition",
        "Content-Encoding",
        "Content-Language",
        "Content-Length",
        "Content-Range",
        "Content-Type",
        "ETag",
        "Last-Modified"
    ]) {
        res.removeHeader(name);
    }
}
