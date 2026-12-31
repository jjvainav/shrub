import { IExpressApplication } from "@shrub/express";
import { once } from "events";
import { createServer } from "http";
import { AddressInfo, connect } from "net";

/** More than a connection holds for a client that isn't reading. */
export const largeText = "x".repeat(12 * 1024 * 1024);

/** Starts the app on a free port and gets its url; close also disconnects its clients. */
export async function listen(app: IExpressApplication) {
    const server = createServer(app);
    const sockets = new Set<{ destroy(): void }>();
    server.on("connection", socket => sockets.add(socket));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");

    const { port } = <AddressInfo>server.address();
    const close = async () => {
        sockets.forEach(socket => socket.destroy());
        server.close();
        await once(server, "close");
    };

    return { close, port, url: `http://127.0.0.1:${port}` };
}

/** Sends a request for each url at once over one connection, and leaves what comes back unread until readUntil is called. */
export async function requestUnread(port: number, urls: string[]) {
    const socket = connect(port, "127.0.0.1");
    socket.pause();
    socket.setEncoding("utf8");
    await once(socket, "connect");
    socket.write(urls.map(url => `GET ${url} HTTP/1.1\r\nHost: localhost\r\n\r\n`).join(""));

    const received: string[] = [];
    /** Reads until the text arrives, stops reading, and gets everything read so far. */
    const readUntil = async (text: string) => {
        socket.resume();
        do {
            received.push((await once(socket, "data"))[0]);
        }
        while (!received.slice(-2).join("").includes(text));

        socket.pause();
        return received.join("");
    };

    return { disconnect: () => { socket.destroy(); }, readUntil };
}
