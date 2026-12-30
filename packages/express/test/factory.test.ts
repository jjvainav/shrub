import { once } from "events";
import http from "http";
import { AddressInfo, connect, createServer, Socket } from "net";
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

async function disposeAndTime(app: IExpressApplication): Promise<number> {
    const start = Date.now();
    await app.dispose();
    return Date.now() - start;
}
