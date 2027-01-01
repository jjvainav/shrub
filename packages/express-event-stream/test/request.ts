import { Request, Response } from "express";
import { IncomingMessage, ServerResponse } from "http";
import { Socket } from "net";

export interface IRequestOptions {
    /** Whether the response waits behind another one on its connection. */
    readonly isQueued?: boolean;
    readonly url?: string;
}

/** How long a client has to catch up with what its stream was sent. */
export const timeToCatchUp = 30000;

/** Lets a test decide when a timeout ends, while the connections it uses keep their own time. */
export function useFakeTimeouts(): void {
    jest.useFakeTimers({ doNotFake: ["Date", "hrtime", "nextTick", "performance", "queueMicrotask", "setImmediate", "clearImmediate", "setInterval", "clearInterval"] });
}

/** Waits for a close, which a stream raises after the call that caused it has returned. */
export function settle(): Promise<void> {
    return new Promise(resolve => setImmediate(resolve));
}

/** Creates a request that isn't sent over the network and captures what toReceived returns for each data line written to its response. */
export function createRequest({ isQueued = false, url = "/" }: IRequestOptions = {}, toReceived = (data: any) => data) {
    const received: any[] = [];
    const socket = new Socket();
    const req = <Request>Object.assign(new IncomingMessage(socket), { method: "GET", url });
    const res = <Response>new ServerResponse(req);
    // a server gives a response the socket once the responses ahead of it on the connection have ended
    if (!isQueued) {
        res.assignSocket(socket);
    }

    /** Disconnects the client and waits for the connection to close. */
    const disconnect = () => new Promise<void>(resolve => {
        socket.once("close", () => resolve());
        socket.destroy();
        req.destroy();
    });
    /** Reads the request as a middleware does and calls onRead where it would call next, at the end of the body and just before the request closes. */
    const read = (onRead: () => void) => new Promise<void>(resolve => {
        req.once("end", () => {
            onRead();
            resolve();
        });
        // a server marks a request complete once all of it has arrived, and reading one that is not destroys its connection
        req.complete = true;
        req.push("body");
        req.push(null);
        req.resume();
    });
    /** Closes the response and keeps the connection open, as a server does once a response has ended. */
    const endResponse = () => {
        res.emit("finish");
        res.emit("close");
    };
    const opened = new Promise<void>(resolve => {
        res.write = (chunk: string) => {
            if (chunk.startsWith("data: ")) {
                received.push(toReceived(JSON.parse(chunk.substring("data: ".length))));
            }

            resolve();
            return true;
        };
    });

    return { disconnect, endResponse, opened, read, received, req, res, socket };
}
