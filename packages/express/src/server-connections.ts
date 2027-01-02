import { IncomingMessage, Server, ServerResponse } from "http";
import { Socket } from "net";

const gracePeriodInMilliseconds = 1000;

/** 
 * The open connections of an HTTP server, tracked so they can be closed together with it. Closing only the 
 * server would wait for connections that may never end, such as an event stream or a WebSocket. A client 
 * that keeps its connection open is told to stop using it, so its next request is not cut off.
 */
export class ServerConnections {
    private readonly connections = new Set<Socket>();
    private closing = false;

    /** Create this before the server starts listening, since it can only close the connections it saw open. */
    constructor(private readonly server: Server) {
        server.on("connection", (connection: Socket) => {
            this.connections.add(connection);
            connection.once("close", () => this.connections.delete(connection));
        });

        // run before the other listeners, since one may send the response right away
        server.prependListener("request", (request: IncomingMessage, response: ServerResponse) => {
            // Node raises no event before it writes a response's headers, so writeHead is replaced. Node calls it
            // as it writes the headers of any response, so none has to be kept until closing starts.
            const writeHead = response.writeHead;
            response.writeHead = (...args: any) => {
                if (this.closing) {
                    response.shouldKeepAlive = false;
                }

                return writeHead.apply(response, args);
            };
        });
    }

    async close(): Promise<void> {
        if (!this.server.listening) {
            return;
        }

        this.closing = true;
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => this.connections.forEach(connection => connection.destroy()), gracePeriodInMilliseconds);
            this.server.close(err => {
                clearTimeout(timer);
                err ? reject(err) : resolve();
            });
        });
    }
}
