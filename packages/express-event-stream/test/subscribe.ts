import { IExpressApplication } from "@shrub/express";
import { createServer, get, IncomingMessage } from "http";
import { AddressInfo } from "net";
import { json } from "stream/consumers";

interface ISubscribeResponse {
    readonly message?: string;
    readonly status?: number;
}

/** Subscribes to a channel at the '/bind' endpoint and closes the event-stream if it opens. */
export async function subscribe(app: IExpressApplication, channel: string): Promise<ISubscribeResponse> {
    const server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));

    try {
        const { port } = server.address() as AddressInfo;
        const url = `http://127.0.0.1:${port}/bind?subscriptionId=1&channel=${encodeURIComponent(channel)}`;
        const response = await new Promise<IncomingMessage>((resolve, reject) => get(url, { agent: false }, resolve).on("error", reject));
        const message = response.statusCode === 200 ? undefined : (<any>await json(response)).message;

        response.destroy();
        return { message, status: response.statusCode };
    }
    finally {
        await new Promise(resolve => server.close(resolve));
    }
}
