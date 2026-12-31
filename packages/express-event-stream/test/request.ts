import { Request, Response } from "express";
import { IncomingMessage, ServerResponse } from "http";
import { Socket } from "net";

/** Waits for what a stream does after the call that caused it has returned. */
export function settle(): Promise<void> {
    return new Promise(resolve => setImmediate(resolve));
}

export interface IRequestOptions {
    /** Whether the response waits behind another one on its connection. */
    readonly isQueued?: boolean;
    readonly url?: string;
}

/** Creates a request that isn't sent over the network and captures what toReceived returns for each data line written to its response. */
export function createRequest({ isQueued = false, url = "/", toReceived = (data: any) => data }: IRequestOptions & { toReceived?: (data: any) => any } = {}) {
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
        req.destroy();
        // destroying a request that has been read leaves its connection open
        socket.destroy();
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

    return { disconnect, endResponse, opened, received, req, res, socket };
}
