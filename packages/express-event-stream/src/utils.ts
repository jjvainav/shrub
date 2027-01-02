import { ILogger } from "@shrub/logging";
import { Request, Response } from "express";
import { finished } from "stream";

const secondsToCatchUp = 30;

/** 
 * Creates a function that writes to an event stream. A client that falls behind gets 30 seconds to catch up with 
 * everything it was sent. After that its connection is closed and the reason is logged.
 */
export function createStreamWriter(req: Request, res: Response, logger: ILogger | undefined, subscription?: { readonly channel: string, readonly subscriptionId: string }): (text: string) => void {
    let timer: NodeJS.Timeout | undefined;
    const stopTimer = () => {
        clearTimeout(timer);
        timer = undefined;
    };
    const closeConnection = () => {
        // on Node 22 and earlier, a response waiting behind another only closes with its connection
        req.socket.destroy();
        logger?.logWarn({
            name: "event-stream-client-behind",
            message: `Closed the connection because the client did not catch up with its event stream within ${secondsToCatchUp} seconds.`,
            path: req.originalUrl.split("?")[0],
            ...subscription
        });
    };

    res.on("drain", stopTimer);
    onceClosed(req, res, stopTimer);

    return text => {
        // middleware can replace write with one that returns nothing, which doesn't say that the client is behind
        if (res.write(text) === false && !timer) {
            timer = setTimeout(closeConnection, secondsToCatchUp * 1000);
        }
    };
}

/** 
 * Calls back once, when the response or its connection closes, even if that has already happened. 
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
