import { controller, ControllerRequestHandler, ExpressFactory, ExpressModule, IExpressApplication, IExpressConfiguration, Route } from "@shrub/express";
import { ILogEntry, ILoggingConfiguration, LogLevel } from "@shrub/logging";
import { IMessageService } from "@shrub/messaging";
import { NextFunction, Request, Response } from "express";
import { EventStream, EventStreamChannel, ExpressEventStreamModule, IEventStream, IEventStreamChannel, IExpressEventStreamConfiguration } from "../src";
import { largeText, listen, requestUnread } from "./connection";
import { createRequest, settle, timeToCatchUp, useFakeTimeouts } from "./request";
import { subscribe } from "./subscribe";

type RouteDecorator = ReturnType<typeof EventStreamChannel>;

function createApp(decorator: RouteDecorator, handler: ControllerRequestHandler = (req, res, next) => next(), logs: ILogEntry[] = []): Promise<IExpressApplication> {
    @Route("/")
    class TestController {
        @decorator
        async bind(req: Request, res: Response, next: NextFunction): Promise<void> {
            await handler(req, res, next);
        }
    }

    return ExpressFactory
        .useModules([{
            name: "test",
            dependencies: [ExpressEventStreamModule],
            configure: ({ config }) => {
                config.get(IExpressEventStreamConfiguration).useProducer();
                config.get(ILoggingConfiguration).useWriter({ writeLog: entry => logs.push(entry) });
                config.get(IExpressConfiguration).use(controller(TestController));
            }
        }])
        .create();
}

/** Sends the request to a route with the decorator and waits for its handler, which leaves the stream for the test to open. */
async function handleRequest(decorator: RouteDecorator, request: ReturnType<typeof createRequest>): Promise<NextFunction> {
    let handled: (next: NextFunction) => void;
    const promise = new Promise<NextFunction>(resolve => handled = resolve);
    const app = await createApp(decorator, (req, res, next) => handled(next));
    app(request.req, request.res);

    return promise;
}

/** Gets the stream that either decorator gave the request. */
function getStream(req: Request): IEventStream | IEventStreamChannel {
    return (req.context.eventStream || req.context.eventStreamChannel)!;
}

describe("EventStreamChannel decorator", () => {
    describe.each<[string, RouteDecorator]>([
        ["no pattern", EventStreamChannel("/bind")],
        ["options without a pattern", EventStreamChannel("/bind", {})],
        ["a '*' pattern", EventStreamChannel("/bind", "*")],
        ["a '*' pattern option", EventStreamChannel("/bind", { pattern: "*" })],
        ["a builder that returns '*'", EventStreamChannel("/bind", () => "*")]
    ])("with %s", (_, decorator) => {
        test.each(["foo", "*", ""])("allows channel '%s'", async channel => {
            const app = await createApp(decorator);

            const response = await subscribe(app, channel);

            expect(response.status).toBe(200);
        });
    });

    test.each<[string, RouteDecorator]>([
        ["a pattern", EventStreamChannel("/bind", "foo:*")],
        ["a pattern option", EventStreamChannel("/bind", { pattern: "foo:*" })],
        ["a builder", EventStreamChannel("/bind", () => "foo:*")]
    ])("with %s allows only channels that match", async (_, decorator) => {
        const app = await createApp(decorator);

        const match = await subscribe(app, "foo:1");
        const other = await subscribe(app, "bar:1");

        expect(match.status).toBe(200);
        expect(other.status).toBe(400);
        expect(other.body.message).toBe("Invalid consumer channel (bar:1), name is not supported by this endpoint.");
    });

    describe.each<[string, RouteDecorator]>([
        ["an empty pattern", EventStreamChannel("/bind", "")],
        ["an empty pattern option", EventStreamChannel("/bind", { pattern: "" })],
        ["a builder that returns an empty string", EventStreamChannel("/bind", () => "")],
        ["a builder option that returns an empty string", EventStreamChannel("/bind", { builder: () => "" })],
        ["a builder that returns nothing", EventStreamChannel("/bind", () => <any>undefined)],
        ["a builder that returns nothing beside a pattern", EventStreamChannel("/bind", { builder: () => <any>undefined, pattern: "*" })]
    ])("with %s", (_, decorator) => {
        test.each(["foo", "*", ""])("refuses channel '%s'", async channel => {
            const app = await createApp(decorator);

            const response = await subscribe(app, channel);

            expect(response.status).toBe(400);
            expect(response.body.message).toBe(`Invalid consumer channel (${channel}), name is not supported by this endpoint.`);
        });
    });
});

const connections: [string, boolean][] = [
    ["a connection of its own", false],
    ["a connection where another response is ahead of it", true]
];

/** A url that both decorators accept. */
const streamUrl = "/bind?channel=orders&subscriptionId=a";

describe.each<[string, RouteDecorator]>([
    ["EventStream", EventStream("/bind")],
    ["EventStreamChannel", EventStreamChannel("/bind")]
])("opening and closing with %s", (_, decorator) => {
    describe.each(connections)("with a response on %s", (_, isQueued) => {
        async function setupTest() {
            const request = createRequest({ isQueued, url: streamUrl });
            const next = await handleRequest(decorator, request);
            const stream = getStream(request.req);
            const onOpen = jest.fn();
            const onClose = jest.fn();
            stream.onOpen(onOpen);
            stream.onClose(onClose);

            return { ...request, next, onClose, onOpen, stream };
        }

        test("tells a handler added right after opening that the client had already disconnected", async () => {
            const { disconnect, next, onOpen, stream } = await setupTest();
            const onClose = jest.fn();
            await disconnect();

            next();
            stream.onClose(onClose);
            await settle();

            expect(onOpen).toHaveBeenCalledTimes(1);
            expect(onClose).toHaveBeenCalledTimes(1);
            expect(stream.isOpen()).toBe(false);
        });

        test("does nothing when a closed stream is opened again", async () => {
            const { disconnect, next, onClose, onOpen, stream } = await setupTest();
            stream.open();
            await disconnect();

            stream.open();
            next();
            await settle();

            expect(onOpen).toHaveBeenCalledTimes(1);
            expect(onClose).toHaveBeenCalledTimes(1);
            expect(stream.isOpen()).toBe(false);
        });
    });

    test("does not open a stream when the handler passes an error to next", async () => {
        const error = new Error("Not allowed.");
        const onOpen = jest.fn();
        const app = await createApp(decorator, (req, res, next) => {
            getStream(req).onOpen(onOpen);
            next(error);
        });
        const passedOn = new Promise(resolve => app.use((err: any, req: Request, res: Response, next: NextFunction) => resolve(err)));
        const { req, res } = createRequest({ url: streamUrl });

        app(req, res);

        await expect(passedOn).resolves.toBe(error);
        expect(onOpen).not.toHaveBeenCalled();
    });

    test("passes an error to the app's error handler when the handler rejects with undefined", async () => {
        const onOpen = jest.fn();
        const app = await createApp(decorator, (req, res, next) => {
            getStream(req).onOpen(onOpen);
            return Promise.reject();
        });
        app.use((err: Error, req: Request, res: Response, next: NextFunction) => res.status(500).json({ isError: err instanceof Error }));

        const response = await subscribe(app, "orders");

        expect(response.status).toBe(500);
        expect(response.body.isError).toBe(true);
        expect(onOpen).not.toHaveBeenCalled();
    });
});

describe.each<[string, RouteDecorator, object]>([
    ["EventStream", EventStream("/bind"), {}],
    ["EventStreamChannel", EventStreamChannel("/bind"), { channel: "orders", subscriptionId: "a" }]
])("a client's time to catch up with %s", (_, decorator, logDetails) => {
    describe.each(connections)("with a response on %s", (_, isQueued) => {
        const cleanup: (() => Promise<void> | void)[] = [];

        beforeEach(useFakeTimeouts);

        afterEach(async () => {
            jest.useRealTimers();
            for (const clean of cleanup.splice(0).reverse()) {
                await clean();
            }
        });

        async function setupTest() {
            const logs: ILogEntry[] = [];
            let opened: (req: Request) => void;
            const promise = new Promise<Request>(resolve => opened = resolve);
            const app = await createApp(decorator, (req, res, next) => {
                next();
                opened(req);
            }, logs);
            const ahead = new Promise<Response>(resolve => app.get("/ahead", (req, res) => resolve(res)));

            const port = await listen(app);
            cleanup.push(() => app.dispose());
            const client = await requestUnread(port, isQueued ? ["/ahead", streamUrl] : [streamUrl]);
            cleanup.push(client.disconnect);

            const req = await promise;
            const stream = getStream(req);
            const closed = new Promise<void>(resolve => stream.onClose(resolve));
            const onClose = jest.fn();
            stream.onClose(onClose);

            const send = async (data: any) => {
                if (req.context.eventStream) {
                    req.context.eventStream.send(data);
                }
                else {
                    await req.context.services.get(IMessageService).getProducer().send("orders", { data });
                }
                await settle();
            };

            /** Ends the response ahead of the stream's on its connection, if there is one, so the client can get the stream's. */
            const endAhead = async () => {
                if (isQueued) {
                    (await ahead).end();
                }
            };

            return { ...client, closed, endAhead, logs, onClose, send, stream };
        }

        test("closes its connection and logs why once the time is up", async () => {
            const { closed, logs, onClose, send, stream } = await setupTest();
            await send(largeText);
            jest.advanceTimersByTime(timeToCatchUp - 1);
            await send("more");

            expect(stream.isOpen()).toBe(true);

            jest.advanceTimersByTime(1);
            await closed;

            expect(onClose).toHaveBeenCalledTimes(1);
            expect(stream.isOpen()).toBe(false);
            expect(logs).toEqual([{
                level: LogLevel.warn,
                timestamp: expect.any(Number),
                data: {
                    name: "event-stream-client-behind",
                    message: "Closed the connection because the client did not catch up with its event stream within 30 seconds.",
                    path: "/bind",
                    ...logDetails
                }
            }]);
        });

        test("stays open when the client catches up in time, each time it falls behind", async () => {
            const { endAhead, logs, readUntil, send, stream } = await setupTest();
            await send(largeText);
            jest.advanceTimersByTime(timeToCatchUp - 1);
            await send("first");
            await endAhead();
            await readUntil('"first"');

            await send(largeText);
            jest.advanceTimersByTime(timeToCatchUp - 1);
            await send("second");
            const received = await readUntil('"second"');
            await settle();
            jest.advanceTimersByTime(timeToCatchUp);
            await settle();

            expect(received.split(largeText).length - 1).toBe(2);
            expect(stream.isOpen()).toBe(true);
            expect(logs).toEqual([]);
        });

        test("ends without a log entry when the client disconnects", async () => {
            const { closed, disconnect, logs, send } = await setupTest();
            await send(largeText);

            disconnect();
            await closed;
            jest.advanceTimersByTime(timeToCatchUp);

            expect(logs).toEqual([]);
        });
    });
});

describe("EventStream decorator", () => {
    describe.each(connections)("with a response on %s", (_, isQueued) => {
        async function setupTest() {
            const request = createRequest({ isQueued, url: "/bind" });
            const next = await handleRequest(EventStream("/bind"), request);
            const stream = request.req.context.eventStream!;
            const onClose = jest.fn();
            stream.onClose(onClose);

            return { ...request, next, onClose, stream };
        }

        test("sends buffered data before data sent by an onOpen handler", async () => {
            const { disconnect, next, received, stream } = await setupTest();
            stream.onOpen(() => stream.send({ id: 2 }));
            stream.send({ id: 1 });
            next();
            stream.send({ id: 3 });

            await disconnect();

            expect(received).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
        });

        test("sends what was sent before it opened and closes once when the client disconnects", async () => {
            const { disconnect, next, onClose, received, stream } = await setupTest();
            stream.send({ id: 1 });
            next();

            await disconnect();

            expect(received).toEqual([{ id: 1 }]);
            expect(onClose).toHaveBeenCalledTimes(1);
            expect(stream.isOpen()).toBe(false);
        });

        test("keeps nothing that is sent after it closed", async () => {
            const { disconnect, next, received, stream } = await setupTest();
            next();
            await disconnect();

            stream.send({ id: 1 });

            expect(received).toEqual([]);
            expect((<any>stream).pending).toEqual([]);
        });

        test("keeps the stream open when next is called as soon as the request has been read", async () => {
            const { disconnect, next, onClose, read, received, stream } = await setupTest();
            stream.send({ id: 1 });

            await read(() => next());
            await settle();
            stream.send({ id: 2 });

            expect(onClose).not.toHaveBeenCalled();
            expect(stream.isOpen()).toBe(true);
            expect(received).toEqual([{ id: 1 }, { id: 2 }]);

            await disconnect();

            expect(onClose).toHaveBeenCalledTimes(1);
        });
    });

    describe("with a write that says whether the client is behind", () => {
        beforeEach(useFakeTimeouts);
        afterEach(() => { jest.useRealTimers(); });

        test("stays open when middleware replaced write with one that returns nothing", async () => {
            const request = createRequest({ url: "/bind" });
            request.res.write = <any>(() => {});
            const next = await handleRequest(EventStream("/bind"), request);
            next();

            request.req.context.eventStream!.send({ id: 1 });
            jest.advanceTimersByTime(timeToCatchUp);
            await settle();

            expect(request.req.context.eventStream!.isOpen()).toBe(true);
        });

        test("disconnects a client that falls behind again after it caught up", async () => {
            const request = createRequest({ url: "/bind" });
            request.res.write = () => false;
            const next = await handleRequest(EventStream("/bind"), request);
            next();
            request.res.emit("drain");

            request.req.context.eventStream!.send({ id: 1 });
            jest.advanceTimersByTime(timeToCatchUp);

            expect(request.socket.destroyed).toBe(true);
        });
    });

    test("opens a stream in an app without logging", async () => {
        @Route("/")
        class TestController {
            @EventStream("/bind")
            bind(req: Request, res: Response, next: NextFunction): void {
                next();
            }
        }
        const app = await ExpressFactory
            .useModules([{
                name: "test",
                dependencies: [ExpressModule],
                configure: ({ config }) => { config.get(IExpressConfiguration).use(controller(TestController)); }
            }])
            .create();
        const { opened, req, res } = createRequest({ url: "/bind" });

        app(req, res);
        await opened;

        expect(req.context.eventStream!.isOpen()).toBe(true);
    });
});