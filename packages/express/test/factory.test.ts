import { once } from "events";
import { readFileSync } from "fs";
import http from "http";
import https from "https";
import { AddressInfo, connect, createServer, Socket } from "net";
import { join } from "path";
import { setFlagsFromString } from "v8";
import { runInNewContext } from "vm";
import { IHttpServer } from "@shrub/http";
import { ExpressFactory, ExpressModule, IExpressApplication, IExpressConfiguration } from "../src";

const lessThanGracePeriod = 900;
const gracePeriodWithSlack = 2500;

// a self-signed certificate made for these tests
const cert = readFileSync(join(__dirname, "certificates/localhost.crt"));
const key = readFileSync(join(__dirname, "certificates/localhost.key"));

setFlagsFromString("--expose-gc");
const collectGarbage: () => void = runInNewContext("gc");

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

describe("an open connection", () => {
    test("leaves nothing of a response already sent in the app", async () => {
        const references: WeakRef<object>[] = [];
        const { app, server } = await startApp(app => app.get("/", (req, res) => {
            references.push(new WeakRef(res));
            res.send("done");
        }));
        const connection = await openIdleConnection(server);

        const kept = await countKept(references);
        connection.destroy();
        await app.dispose();
        expect(kept).toBe(0);
    });
});

describe("a closed connection", () => {
    test("leaves nothing of its requests in the app", async () => {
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

    test("leaves nothing of a request the app gets after it closed", async () => {
        const references: WeakRef<object>[] = [];
        let onReceived: () => void;
        const received = new Promise<void>(resolve => onReceived = resolve);
        const { app, server } = await startApp(app => app.get("/", (req, res) => {
            references.push(new WeakRef(req.socket), new WeakRef(req), new WeakRef(res));
            onReceived();
        }));
        let onForwarding: () => void;
        const forwarding = new Promise<void>(resolve => onForwarding = resolve);
        // passes the request on once its connection has closed, as a server might that had to wait for something first
        const front = http.createServer((req, res) => {
            req.socket.once("close", () => server.emit("request", req, res));
            onForwarding();
        });
        await new Promise<void>(resolve => front.listen(0, "127.0.0.1", resolve));
        const connection = connect((<AddressInfo>front.address()).port, "127.0.0.1");
        connection.write("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");
        await forwarding;

        connection.destroy();
        await received;

        const kept = await countKept(references);
        front.close();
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

    test("tells a client of an HTTPS server to stop using its connection", async () => {
        const server = https.createServer({ cert, key });
        let onReceived: () => void;
        const received = new Promise<void>(resolve => onReceived = resolve);
        const { app } = await startApp(app => app.get("/", (req, res) => {
            setTimeout(() => res.send("done"), 300);
            onReceived();
        }), () => {}, server);
        const { port } = <AddressInfo>server.address();
        const responded = once(https.get({ host: "127.0.0.1", port, ca: cert, agent: new https.Agent({ keepAlive: true }) }), "response");
        await received;

        const disposed = app.dispose();

        const [response] = await responded;
        response.resume();
        expect(response.headers.connection).toBe("close");
        await disposed;
    });

    test("closes a connection as soon as a request sent while closing finishes", async () => {
        const { app, server } = await startApp(app => app.get("/", (req, res) => res.send("done")));
        // Node 22 closes a connection that is idle after a request, so this one hasn't been used yet
        const accepted = once(server, "connection");
        const connection = connect((<AddressInfo>server.address()).port, "127.0.0.1");
        const closed = waitForClose(connection);
        let response = "";
        connection.on("data", data => response += data);
        await accepted;

        const time = disposeAndTime(app);
        connection.write("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");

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

async function startApp(configure: (app: IExpressConfiguration) => void = () => {}, onDispose: () => void = () => {}, customServer?: http.Server): Promise<{ app: IExpressApplication, server: http.Server }> {
    let server: http.Server | undefined;
    const factory = new ExpressFactory();
    if (customServer) {
        factory.configureServices(registration => registration.registerSingleton(IHttpServer, { create: () => customServer }));
    }

    const app = await factory.useModules([{
        name: "test",
        dependencies: [ExpressModule],
        configure: ({ config, services }) => {
            configure(config.get(IExpressConfiguration));
            server = services.get(IHttpServer);
        },
        dispose: async () => onDispose()
    }])
    .create();

    // the app creates its own server with itself as the request listener
    customServer?.on("request", app);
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

/** Gets how many of the objects are still in memory, after giving them up to a second to be collected. */
async function countKept(references: WeakRef<object>[]): Promise<number> {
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
