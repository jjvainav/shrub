import { controller, ExpressFactory, IExpressApplication, IExpressConfiguration, Route } from "@shrub/express";
import { NextFunction, Request, RequestHandler, Response } from "express";
import { EventStream, EventStreamChannel, ExpressEventStreamModule, IEventStream, IEventStreamChannel, IExpressEventStreamConfiguration } from "../src";
import { createRequest, settle } from "./request";
import { subscribe } from "./subscribe";

type RouteDecorator = ReturnType<typeof EventStreamChannel>;

function createApp(decorator: RouteDecorator, handler: RequestHandler = (req, res, next) => next()): Promise<IExpressApplication> {
    @Route("/")
    class TestController {
        @decorator
        bind(req: Request, res: Response, next: NextFunction): void {
            handler(req, res, next);
        }
    }

    return ExpressFactory
        .useModules([{
            name: "test",
            dependencies: [ExpressEventStreamModule],
            configure: ({ config }) => {
                config.get(IExpressEventStreamConfiguration).useProducer();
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
});
