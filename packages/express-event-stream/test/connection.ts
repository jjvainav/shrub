import { IExpressApplication } from "@shrub/express";
import { once } from "events";
import { AddressInfo, connect } from "net";

/** More than a connection holds for a client that isn't reading. */
export const largeText = "x".repeat(12 * 1024 * 1024);

/** Starts the app on a free port and gets the port. */
export async function listen(app: IExpressApplication): Promise<number> {
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");

    return (<AddressInfo>server.address()).port;
}

/** Sends a request for each url at once over one connection, and leaves what comes back unread until readUntil is called. */
export async function requestUnread(port: number, urls: string[]) {
    const socket = connect(port, "127.0.0.1");
    socket.pause();
    socket.setEncoding("utf8");
    await once(socket, "connect");
    socket.write(urls.map(url => `GET ${url} HTTP/1.1\r\nHost: localhost\r\n\r\n`).join(""));

    const received: string[] = [];
    socket.on("data", (text: string) => received.push(text));
    /** Reads until the text arrives, stops reading, and gets everything read so far. */
    const readUntil = async (text: string) => {
        let searched = 0;
        socket.resume();
        while (!received.slice(searched).join("").includes(text)) {
            // the text can start in the last chunk and end in the next
            searched = Math.max(received.length - 1, 0);
            await once(socket, "data");
        }

        socket.pause();
        return received.join("");
    };

    return { disconnect: () => { socket.destroy(); }, readUntil };
}
