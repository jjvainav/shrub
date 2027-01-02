import { once } from "events";
import http from "http";
import { AddressInfo, connect, createServer, Socket } from "net";
import { setFlagsFromString } from "v8";
import { runInNewContext } from "vm";
import { IHttpServer } from "@shrub/http";
import { ExpressFactory, ExpressModule, IExpressApplication, IExpressConfiguration } from "../src";

const lessThanGracePeriod = 900;
const gracePeriodWithSlack = 2500;

describe("express factory", () => {
    test("create multiple instances", async () => {
        const factory = new ExpressFactory();

        const app1 = await factory.create();
        const app2 = await factory.create();

        expect(app1).not.toBe(app2);
    });

    test("dispose app and ensure modules are disposed", async () => {
        let flag = false;
        const app = await new ExpressFactory().useModules([{
            name: "test",
            dispose: () => {
                flag = true;
                return Promise.resolve();
            }
        }])
        .create();

        await app.dispose();

        expect(flag).toBe(true);
    });

    test("load multiple settings objects", async () => {
        let result: any;
        const factory = new ExpressFactory().useModules([{
            name: "test",
            configure: ({ settings }) => {
                result = settings;
            }
        }]);

        factory.useSettings({ test: { foo: "foo" } });
        factory.useSettings({ test: { foo: "bar" } });

        await factory.create();

        expect(result.foo).toBe("bar");
    });
});

describe("connections handed to an app by another server", () => {
    test("can be reused by clients", async () => {
        const front = createServer();
        const app = await ExpressFactory.useModules([{
            name: "test",
            dependencies: [ExpressModule],
            configure: ({ config, services }) => {
                config.get(IExpressConfiguration).get("/", (req, res) => res.send("done"));
                front.on("connection", connection => services.get(IHttpServer).emit("connection", connection));
            }
        }])
        .create();
        await new Promise<void>(resolve => front.listen(0, "127.0.0.1", resolve));

        const [response] = await once(sendKeepAliveRequest(<http.Server>front), "response");
        response.socket.destroy();
        front.close();
        await app.dispose();

        expect(response.headers.connection).toBe("keep-alive");
    });
});

describe("a response", () => {
    test("arrives with the status and headers it is written with", async () => {
        const { app, server } = await startApp(app => app.get("/", (req, res) => {
            res.writeHead(202, { "x-order": "1" }).end();
        }));

        const [response] = await once(sendKeepAliveRequest(server), "response");
        response.socket.destroy();
        await app.dispose();

        expect(response.statusCode).toBe(202);
        expect(response.headers["x-order"]).toBe("1");
    });
});

describe("a closed connection", () => {
    test("leaves nothing in the app of its requests", async () => {
        const references: WeakRef<object>[] = [];
        let onReceived: () => void;
        const received = new Promise<void>(resolve => onReceived = resolve);
        let count = 0;
        // no request is answered, so all but the first are waiting behind another when the connection closes
        const { app, server } = await startApp(app => app.get("/", (req, res) => {
            references.push(new WeakRef(req.socket), new WeakRef(req), new WeakRef(res), new WeakRef(req.context));
            if (++count === 3) {
                onReceived();
            }
        }));
        const connection = connect((<AddressInfo>server.address()).port, "127.0.0.1");
        connection.write("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n".repeat(3));
        await received;

        connection.destroy();

        const kept = await countKept(references);
        await app.dispose();
        expect(kept).toBe(0);
    });

    test("leaves nothing in the app of a request that arrives after its connection closed", async () => {
        const references: WeakRef<object>[] = [];
        const { app, server } = await startApp(app => app.get("/", (req, res) => {
            references.push(new WeakRef(req.socket), new WeakRef(req), new WeakRef(res), new WeakRef(req.context));
        }));

        await passOnAfterClose(server);

        const kept = await countKept(references);
        await app.dispose();
        expect(kept).toBe(0);
    });
});

describe("dispose a listening app", () => {
    test("closes right away with no open connections", async () => {
        const { app, server } = await startApp();

        expect(await disposeAndTime(app)).toBeLessThan(lessThanGracePeriod);
        expect(server.listening).toBe(false);
    });

    test("closes an idle connection", async () => {
        const { app, server } = await startApp();
        const closed = waitForClose(await openIdleConnection(server));

        expect(await disposeAndTime(app)).toBeLessThan(gracePeriodWithSlack);
        await closed;
    });

    test("closes an open event stream", async () => {
        const { app, server } = await startApp(app => app.get("/", (req, res) => {
            res.setHeader("Content-Type", "text/event-stream");
            res.flushHeaders();
        }));
        const closed = waitForClose(await openEventStream(server));

        expect(await disposeAndTime(app)).toBeLessThan(gracePeriodWithSlack);
        await closed;
    });

    test("closes an open WebSocket", async () => {
        const { app, server } = await startApp();
        server.on("upgrade", (req, socket) => socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n"));
        const closed = waitForClose(await openWebSocket(server));

        expect(await disposeAndTime(app)).toBeLessThan(gracePeriodWithSlack);
        await closed;
    });

    test("lets a request finish within a second before the modules are disposed", async () => {
        const events: string[] = [];
        const { app, response } = await startAppWithRequest(500, events);

        await app.dispose();

        expect(events).toEqual(["request finished", "modules disposed"]);
        expect(await response).toBe("done");
    });

    test("closes a connection as soon as its request finishes", async () => {
        const { app, response } = await startAppWithRequest(300);

        expect(await disposeAndTime(app)).toBeLessThan(lessThanGracePeriod);
        expect(await response).toBe("done");
    });

    test("closes a connection as soon as it answers a request that was still arriving when closing started", async () => {
        const { app, server } = await startApp(app => app.get("/", (req, res) => res.send("done")));
        const accepted = once(server, "connection");
        const connection = connect((<AddressInfo>server.address()).port, "127.0.0.1");
        const closed = waitForClose(connection);
        let response = "";
        connection.on("data", data => response += data);
        const [serverConnection]: Socket[] = await accepted;
        // on Node 26, closing a server closes a connection that has sent nothing, so part of the request is sent first
        connection.write("GET / HTTP/1.1\r\n");
        await waitForRead(serverConnection);

        const time = disposeAndTime(app);
        connection.write("Host: localhost\r\n\r\n");

        expect(await time).toBeLessThan(lessThanGracePeriod);
        await closed;
        expect(response).toContain("done");
    });

    test("cuts off a request that takes longer than a second", async () => {
        const { app, response } = await startAppWithRequest(10000);
        const failed = expect(response).rejects.toThrow("socket hang up");

        const time = await disposeAndTime(app);

        expect(time).toBeGreaterThan(lessThanGracePeriod);
        expect(time).toBeLessThan(gracePeriodWithSlack);
        await failed;
    });

    test("disposes the modules once when disposed again while closing", async () => {
        const events: string[] = [];
        const { app, response } = await startAppWithRequest(500, events);

        await Promise.all([app.dispose(), app.dispose()]);

        expect(events).toEqual(["request finished", "modules disposed"]);
        expect(await response).toBe("done");
    });

    test("refuses new connections while a request is still in progress", async () => {
        const { app, server, response } = await startAppWithRequest(500);
        const { port } = <AddressInfo>server.address();

        const disposed = app.dispose();

        await expect(once(connect(port, "127.0.0.1"), "connect")).rejects.toThrow("ECONNREFUSED");
        await disposed;
        expect(await response).toBe("done");
    });
});

async function startApp(configure: (app: IExpressConfiguration) => void = () => {}, onDispose: () => void = () => {}): Promise<{ app: IExpressApplication, server: http.Server }> {
    let server: http.Server | undefined;
    const app = await ExpressFactory.useModules([{
        name: "test",
        dependencies: [ExpressModule],
        configure: ({ config, services }) => {
            configure(config.get(IExpressConfiguration));
            server = services.get(IHttpServer);
        },
        dispose: async () => onDispose()
    }])
    .create();

    await new Promise<void>(resolve => app.listen(0, "127.0.0.1", resolve));
    return { app, server: server! };
}

/** Starts an app with a request in progress that takes the specified time to finish. */
async function startAppWithRequest(duration: number, events: string[] = []): Promise<{ app: IExpressApplication, server: http.Server, response: Promise<string> }> {
    let onReceived: () => void;
    const received = new Promise<void>(resolve => onReceived = resolve);
    const { app, server } = await startApp(
        app => app.get("/", (req, res) => {
            const timer = setTimeout(() => {
                events.push("request finished");
                res.send("done");
            }, duration);
            res.on("close", () => clearTimeout(timer));
            onReceived();
        }),
        () => events.push("modules disposed"));

    const response = new Promise<string>((resolve, reject) => sendKeepAliveRequest(server)
        .on("error", reject)
        .on("response", async res => {
            let body = "";
            for await (const chunk of res) {
                body += chunk;
            }
            resolve(body);
        }));

    await received;
    return { app, server, response };
}

function sendKeepAliveRequest(server: http.Server, headers?: http.OutgoingHttpHeaders): http.ClientRequest {
    const { port } = <AddressInfo>server.address();
    return http.get({ host: "127.0.0.1", port, headers, agent: new http.Agent({ keepAlive: true }) });
}

function openIdleConnection(server: http.Server): Promise<Socket> {
    return new Promise((resolve, reject) => sendKeepAliveRequest(server)
        .on("error", reject)
        .on("response", res => {
            const { socket } = res;
            res.resume().on("end", () => resolve(socket));
        }));
}

function openEventStream(server: http.Server): Promise<Socket> {
    return new Promise((resolve, reject) => sendKeepAliveRequest(server)
        .on("error", reject)
        .on("response", res => {
            // closing the stream also ends the response with an error
            res.on("error", () => {}).resume();
            resolve(res.socket);
        }));
}

function openWebSocket(server: http.Server): Promise<Socket> {
    return new Promise((resolve, reject) => sendKeepAliveRequest(server, { Connection: "Upgrade", Upgrade: "websocket" })
        .on("error", reject)
        .on("upgrade", (res, socket) => resolve(socket)));
}

function waitForClose(socket: Socket): Promise<void> {
    return new Promise(resolve => socket.on("error", () => {}).on("close", () => resolve()));
}

/** Waits up to a second for something to be read from the socket. */
async function waitForRead(socket: Socket): Promise<void> {
    // Waiting for a "data" event would be simpler, but on a server's connection the listener stops Node giving what
    // arrives straight to its HTTP parser, so the test would no longer read the connection the way an app does.
    const deadline = Date.now() + 1000;
    while (socket.bytesRead === 0 && Date.now() < deadline) {
        await new Promise(resolve => setImmediate(resolve));
    }

    expect(socket.bytesRead).toBeGreaterThan(0);
}

/** 
 * Gives the server a request once its connection has closed, as another server might that had to wait for something first.
 * This is apart from its test, whose own variables would keep the request in memory.
 */
async function passOnAfterClose(server: http.Server): Promise<void> {
    const socket = new Socket();
    socket.destroy();
    await once(socket, "close");
    const req = Object.assign(new http.IncomingMessage(socket), { method: "GET", url: "/" });
    server.emit("request", req, new http.ServerResponse(req));
}

// V8 gives gc only to a context made after the flag is set
setFlagsFromString("--expose-gc");
const collectGarbage: () => void = runInNewContext("gc");

/** Gets how many of the objects are still in memory, after giving them up to a second to be collected. */
async function countKept(references: WeakRef<object>[]): Promise<number> {
    // an empty list would pass for nothing kept, as when a request never reaches its route
    expect(references).not.toHaveLength(0);

    const deadline = Date.now() + 1000;
    let kept = references.length;
    while (kept > 0 && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 10));
        collectGarbage();
        kept = references.filter(reference => reference.deref() !== undefined).length;
    }

    return kept;
}

async function disposeAndTime(app: IExpressApplication): Promise<number> {
    const start = Date.now();
    await app.dispose();
    return Date.now() - start;
}
