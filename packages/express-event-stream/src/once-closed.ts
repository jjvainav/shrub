import { Request, Response } from "express";
import { finished } from "stream";

/** 
 * @internal Calls back once, when the response or its connection closes, even if that has already happened. 
 * On Node 22 and earlier, a response waiting behind another on its connection doesn't close, so the connection is watched too.
 */
export function onceClosed(req: Request, res: Response, callback: () => void): void {
    let isClosed = false;
    const stopWatching = [req.socket, res].map(source => finished(source, () => {
        if (!isClosed) {
            isClosed = true;
            stopWatching.forEach(stop => stop());
            callback();
        }
    }));
}
