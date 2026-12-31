import { IncomingMessage, Server, ServerResponse } from "http";
import { Socket } from "net";
import { finished } from "stream";

const gracePeriodInMilliseconds = 1000;

/** 
 * The open connections of an HTTP server, tracked so they can be closed together with it. Closing only the 
 * server would wait for connections that may never end, such as an event stream or a WebSocket. A client 
 * that keeps its connection open is told to stop using it, so its next request is not cut off.
 */
export class ServerConnections {
    private readonly connections = new Set<Socket>();
    /** 
     * The open responses, by the socket of their request, so they are let go of together when it closes. For 
     * an HTTPS server, this is not the socket of the "connection" event.
     */
    private readonly responses = new Map<Socket, Set<ServerResponse>>();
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

            this.track(request.socket, response);
        });
    }

    async close(): Promise<void> {
        if (!this.server.listening) {
            return;
        }

        this.closing = true;
        this.responses.forEach(responses => responses.forEach(response => response.shouldKeepAlive = false));
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => this.connections.forEach(connection => connection.destroy()), gracePeriodInMilliseconds);
            this.server.close(err => {
                clearTimeout(timer);
                err ? reject(err) : resolve();
            });
        });
    }

    private track(socket: Socket, response: ServerResponse): void {
        const responses = this.responses.get(socket) ?? this.addSocket(socket);
        responses.add(response);
        response.once("close", () => responses.delete(response));
    }

    // apart from track, so the callback that lasts as long as the socket can't hold on to a response
    private addSocket(socket: Socket): Set<ServerResponse> {
        const responses = new Set<ServerResponse>();
        this.responses.set(socket, responses);
        // unlike the close event, this also calls back for a socket that has already closed
        finished(socket, () => this.responses.delete(socket));
        return responses;
    }
}
