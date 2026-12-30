import { Server } from "http";
import { Socket } from "net";

const gracePeriodInMilliseconds = 1000;

/** 
 * Closes an HTTP server together with its open connections. Closing only the server would wait for 
 * connections that may never end, such as an event stream or a WebSocket.
 */
export class ServerCloser {
    private readonly connections = new Set<Socket>();

    /** Create this before the server starts listening, since it can only close the connections it saw open. */
    constructor(private readonly server: Server) {
        server.on("connection", (connection: Socket) => {
            this.connections.add(connection);
            connection.once("close", () => this.connections.delete(connection));
        });
    }

    /** Stops accepting connections, and closes any that are still open after a grace period. */
    async close(): Promise<void> {
        if (!this.server.listening) {
            return;
        }

        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => this.connections.forEach(connection => connection.destroy()), gracePeriodInMilliseconds);
            this.server.close(err => {
                clearTimeout(timer);
                err ? reject(err) : resolve();
            });
        });
    }
}
