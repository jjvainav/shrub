import { IncomingMessage, Server, ServerResponse } from "http";
import { Socket } from "net";

const gracePeriodInMilliseconds = 1000;

/** 
 * Closes an HTTP server together with its open connections. Closing only the server would wait for 
 * connections that may never end, such as an event stream or a WebSocket. A client that keeps its 
 * connection open is told to stop using it, so its next request is not cut off.
 */
export class ServerCloser {
    private readonly connections = new Set<Socket>();
    private readonly responses = new Set<ServerResponse>();
    private closing = false;

    /** Create this before the server starts listening, since it can only close the connections it saw open. */
    constructor(private readonly server: Server) {
        server.on("connection", (connection: Socket) => {
            this.connections.add(connection);
            connection.once("close", () => this.connections.delete(connection));
        });

        // run before the other listeners, since one may send the response right away
        server.prependListener("request", (request: IncomingMessage, response: ServerResponse) => {
            if (this.closing) {
                response.shouldKeepAlive = false;
            }

            this.responses.add(response);
            response.once("close", () => this.responses.delete(response));
        });
    }

    async close(): Promise<void> {
        if (!this.server.listening) {
            return;
        }

        this.closing = true;
        this.responses.forEach(response => response.shouldKeepAlive = false);
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => this.connections.forEach(connection => connection.destroy()), gracePeriodInMilliseconds);
            this.server.close(err => {
                clearTimeout(timer);
                err ? reject(err) : resolve();
            });
        });
    }
}
