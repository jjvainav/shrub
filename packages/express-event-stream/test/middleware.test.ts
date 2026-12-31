import { controller, ExpressFactory, IExpressApplication, IExpressConfiguration, Route } from "@shrub/express";
import { NextFunction, Request, Response } from "express";
import { EventStream, EventStreamChannel, ExpressEventStreamModule, IEventStream, IEventStreamChannel, IExpressEventStreamConfiguration } from "../src";
import { createRequest, settle } from "./request";
import { subscribe } from "./subscribe";

type EventStreamChannelDecorator = ReturnType<typeof EventStreamChannel>;

function createApp(decorator: EventStreamChannelDecorator): Promise<IExpressApplication> {
    @Route("/")
    class TestController {
        @decorator
        bind(req: Request, res: Response, next: NextFunction): void {
            next();
        }
    }

    return createAppWithController(TestController);
}

function createAppWithController(testController: Parameters<typeof controller>[0]): Promise<IExpressApplication> {
    return ExpressFactory
        .useModules([{
            name: "test",
            dependencies: [ExpressEventStreamModule],
            configure: ({ config }) => {
                config.get(IExpressEventStreamConfiguration).useProducer();
                config.get(IExpressConfiguration).use(controller(testController));
            }
        }])
        .create();
}

interface IHandledRequest {
    readonly channel?: IEventStreamChannel;
    readonly next: NextFunction;
    readonly stream?: IEventStream;
}

/** Sends a request to a route with the decorator and waits for its handler, which leaves the stream for the test to open. */
async function handleRequest(decorator: EventStreamChannelDecorator, request: ReturnType<typeof createRequest>): Promise<IHandledRequest> {
    let handled: (value: IHandledRequest) => void;
    const promise = new Promise<IHandledRequest>(resolve => handled = resolve);

    @Route("/")
    class TestController {
        @decorator
        bind(req: Request, res: Response, next: NextFunction): void {
            handled({ channel: req.context.eventStreamChannel, next, stream: req.context.eventStream });
        }
    }

    const app = await createAppWithController(TestController);
    app(request.req, request.res);

    return promise;
}

describe("EventStreamChannel decorator", () => {
    test("does nothing when a closed stream is opened again", async () => {
        const request = createRequest({ url: "/bind?channel=orders&subscriptionId=a" });
        const { channel, next } = await handleRequest(EventStreamChannel("/bind"), request);
        const onOpen = jest.fn();
        const onClose = jest.fn();
        channel!.onOpen(onOpen);
        channel!.onClose(onClose);
        channel!.open();
        await request.disconnect();

        channel!.open();
        next();

        expect(onOpen).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(channel!.isOpen()).toBe(false);
    });

    describe.each<[string, EventStreamChannelDecorator]>([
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

    test.each<[string, EventStreamChannelDecorator]>([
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

    describe.each<[string, EventStreamChannelDecorator]>([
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

describe("EventStream decorator", () => {
    describe.each([
        ["a connection of its own", false],
        ["a connection where another response is ahead of it", true]
    ])("with a response on %s", (_, isQueued) => {
        async function setupTest() {
            const request = createRequest({ isQueued, url: "/bind" });
            const { next, stream } = await handleRequest(EventStream("/bind"), request);
            const onClose = jest.fn();

            return { ...request, next, onClose, stream: stream! };
        }

        test("sends what was sent before opening, closes once when the client disconnects and drops what is sent later", async () => {
            const { disconnect, next, onClose, received, stream } = await setupTest();
            stream.send({ id: 1 });
            next();
            stream.onClose(onClose);

            await disconnect();
            stream.send({ id: 2 });

            expect(onClose).toHaveBeenCalledTimes(1);
            expect(stream.isOpen()).toBe(false);
            expect(received).toEqual([{ id: 1 }]);
            expect((<any>stream).pending).toEqual([]);
        });

        test("opens and then closes a stream whose client disconnected before it opened", async () => {
            const { disconnect, next, onClose, stream } = await setupTest();
            const onOpen = jest.fn();
            stream.onOpen(onOpen);
            await disconnect();

            next();
            stream.onClose(onClose);
            await settle();

            expect(onOpen).toHaveBeenCalledTimes(1);
            expect(onClose).toHaveBeenCalledTimes(1);
            expect(stream.isOpen()).toBe(false);
        });

        test("keeps the stream open when the request was read before it opened", async () => {
            const { disconnect, next, onClose, received, req, stream } = await setupTest();
            const read = new Promise<void>(resolve => req.on("end", () => {
                stream.send({ id: 1 });
                next();
                stream.onClose(onClose);
                resolve();
            }));
            // a server marks a request complete once all of it has arrived, and reading one that is not destroys its connection
            req.complete = true;
            req.on("data", () => {});
            req.push("body");
            req.push(null);

            await read;
            await settle();
            stream.send({ id: 2 });

            expect(onClose).not.toHaveBeenCalled();
            expect(stream.isOpen()).toBe(true);
            expect(received).toEqual([{ id: 1 }, { id: 2 }]);

            await disconnect();

            expect(onClose).toHaveBeenCalledTimes(1);
        });

        test("does nothing when a closed stream is opened again", async () => {
            const { disconnect, next, onClose, stream } = await setupTest();
            const onOpen = jest.fn();
            stream.onOpen(onOpen);
            stream.open();
            stream.onClose(onClose);
            await disconnect();

            stream.open();
            next();

            expect(onOpen).toHaveBeenCalledTimes(1);
            expect(onClose).toHaveBeenCalledTimes(1);
            expect(stream.isOpen()).toBe(false);
        });
    });
});
