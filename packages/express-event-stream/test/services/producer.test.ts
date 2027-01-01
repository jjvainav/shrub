import { IServiceCollection } from "@shrub/core";
import { controller, ExpressFactory, Route } from "@shrub/express";
import { ILogEntry, ILoggingConfiguration, LogLevel } from "@shrub/logging";
import { IMessage, IMessageService } from "@shrub/messaging";
import { NextFunction, Request, Response } from "express";
import { EventStreamChannel, ExpressEventStreamModule, IEventStreamMessageFilter, IExpressEventStreamConfiguration } from "../../src";
import { EventStreamProducerService, IEventStreamProducerService } from "../../src/services/producer";
import { createRequest, IRequestOptions, settle } from "../request";

interface IConsumerOptions {
    readonly channel?: string;
    readonly filter?: IEventStreamMessageFilter;
    readonly request?: ReturnType<typeof createConsumerRequest>;
    readonly subscriptionId: string;
}

const isPublic: IEventStreamMessageFilter = message => message.data.isPublic;
const refuseAll: IEventStreamMessageFilter = () => false;
const regionError = new Error("No region.");

/** Creates a request that captures the data of each message a producer sends to its consumer. */
function createConsumerRequest(options: IRequestOptions = {}) {
    return createRequest(options, envelope => envelope.msg.data);
}

async function setupTest() {
    const logs: ILogEntry[] = [];
    let services: IServiceCollection;
    const app = await ExpressFactory
        .useModules([{
            name: "test",
            dependencies: [ExpressEventStreamModule],
            configure: context => {
                context.config.get(IExpressEventStreamConfiguration).useProducer();
                context.config.get(ILoggingConfiguration).useWriter({ writeLog: entry => logs.push(entry) });
                services = context.services;
            }
        }])
        .create();

    return {
        app,
        countNamesAndPatternsKept: () => {
            const service = <EventStreamProducerService>services.get(IEventStreamProducerService);
            return service["streams"].size + service["patterns"].size;
        },
        logs,
        send: (data: any) => services.get(IMessageService).getProducer().send("orders", { data }),
        subscribe: ({ channel = "orders", filter, request = createConsumerRequest(), subscriptionId }: IConsumerOptions) => {
            const { disconnect, received, req, res } = request;
            const onClose = jest.fn();
            const service = services.get(IEventStreamProducerService);

            // express adds these to a response when it handles the request
            res.status = () => res;
            res.set = () => res;
            service.openStream(channel, subscriptionId, Object.assign(req, { context: {} }), res, filter).onClose(onClose);
            return { disconnect, onClose, received };
        }
    };
}

describe("producer service", () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("sends a message to a consumer without a filter", async () => {
        const { send, subscribe } = await setupTest();
        const consumer = subscribe({ subscriptionId: "a" });

        await send({ id: 1 });

        expect(consumer.received).toEqual([{ id: 1 }]);
    });

    test.each(["orders", "ord*"])("sends a consumer subscribed to '%s' only the messages its filter accepts", async channel => {
        const { send, subscribe } = await setupTest();
        const consumer = subscribe({ channel, subscriptionId: "a", filter: isPublic });

        await send({ id: 1, isPublic: false });
        await send({ id: 2, isPublic: true });

        expect(consumer.received).toEqual([{ id: 2, isPublic: true }]);
    });

    test("sends only the messages accepted by the filter given to EventStreamChannel", async () => {
        const { app, send } = await setupTest();

        @Route("/")
        class TestController {
            @EventStreamChannel("/bind", "*", isPublic)
            bind(req: Request, res: Response, next: NextFunction): void {
                next();
            }
        }

        app.use(controller(TestController));
        const { opened, received, req, res } = createConsumerRequest({ url: "/bind?channel=orders&subscriptionId=a" });
        app(req, res);
        await opened;

        await send({ id: 1, isPublic: false });
        await send({ id: 2, isPublic: true });

        expect(received).toEqual([{ id: 2, isPublic: true }]);
    });

    test("uses each consumer's own filter", async () => {
        const { send, subscribe } = await setupTest();
        const refusing = subscribe({ subscriptionId: "a", filter: refuseAll });
        const accepting = subscribe({ subscriptionId: "b", filter: isPublic });

        await send({ id: 1, isPublic: true });

        expect(refusing.received).toEqual([]);
        expect(accepting.received).toEqual([{ id: 1, isPublic: true }]);
    });

    test("asks a filter once per message and uses its answer for every consumer", async () => {
        const { send, subscribe } = await setupTest();
        let lastPrice: number | undefined;
        const isPriceChanged = jest.fn<boolean, [IMessage]>(message => {
            const isChanged = message.data.price !== lastPrice;
            lastPrice = message.data.price;
            return isChanged;
        });
        const consumers = ["a", "b", "c"].map(subscriptionId => subscribe({ subscriptionId, filter: isPriceChanged }));

        await send({ price: 10 });
        await send({ price: 10 });
        await send({ price: 11 });

        expect(isPriceChanged).toHaveBeenCalledTimes(3);
        for (const consumer of consumers) {
            expect(consumer.received).toEqual([{ price: 10 }, { price: 11 }]);
        }
    });

    test.each([
        ["first", 0],
        ["last", 0.99]
    ])("sends a message to the consumer that accepts it when the %s one with its subscription id refuses it", async (_, random) => {
        jest.spyOn(Math, "random").mockReturnValue(random);
        const { send, subscribe } = await setupTest();
        const first = subscribe({ subscriptionId: "shared", filter: refuseAll });
        const accepting = subscribe({ subscriptionId: "shared", filter: isPublic });
        const last = subscribe({ subscriptionId: "shared", filter: refuseAll });

        await send({ id: 1, isPublic: true });

        expect(accepting.received).toEqual([{ id: 1, isPublic: true }]);
        expect(first.received).toEqual([]);
        expect(last.received).toEqual([]);
    });

    test("turns a message into text once, however many consumers there are", async () => {
        const { send, subscribe } = await setupTest();
        const consumers = ["a", "b", "c"].map(subscriptionId => subscribe({ subscriptionId }));
        const toJSON = jest.fn(() => ({ id: 1 }));

        await send({ toJSON });

        expect(toJSON).toHaveBeenCalledTimes(1);
        for (const consumer of consumers) {
            expect(consumer.received).toEqual([{ id: 1 }]);
        }
    });

    test("sends a message to only one of the consumers that accept it and share a subscription id", async () => {
        const { send, subscribe } = await setupTest();
        const consumers = [1, 2, 3].map(() => subscribe({ subscriptionId: "shared", filter: isPublic }));

        await send({ id: 1, isPublic: true });

        expect(consumers.flatMap(consumer => consumer.received)).toEqual([{ id: 1, isPublic: true }]);
    });

    test("sends a message to none of the consumers that share a subscription id when they all refuse it", async () => {
        const { send, subscribe } = await setupTest();
        const consumers = [1, 2].map(() => subscribe({ subscriptionId: "shared", filter: refuseAll }));

        await send({ id: 1 });

        expect(consumers.flatMap(consumer => consumer.received)).toEqual([]);
    });

    test.each<[string, () => any, string, any]>([
        ["throws an error", () => { throw regionError; }, regionError.message, regionError.stack],
        ["throws a value that is not an error", () => { throw undefined; }, "undefined", undefined],
        ["returns a value other than true or false", () => 1, "Expected the filter to return true or false, but the type it returned was number.", expect.any(String)]
    ])("logs one error and sends the message to the other consumers when a filter %s", async (_, getAnswer, errorMessage, errorStack) => {
        const { logs, send, subscribe } = await setupTest();
        let messageId: string | undefined;
        const needsRegion: IEventStreamMessageFilter = message => {
            messageId = message.id;
            return getAnswer();
        };
        const failing = subscribe({ channel: "ord*", subscriptionId: "a", filter: needsRegion });
        const failingShared = subscribe({ subscriptionId: "shared", filter: needsRegion });
        const shared = subscribe({ subscriptionId: "shared" });
        const other = subscribe({ subscriptionId: "b" });

        await send({ id: 1 });

        expect(failing.received).toEqual([]);
        expect(failingShared.received).toEqual([]);
        expect(shared.received).toEqual([{ id: 1 }]);
        expect(other.received).toEqual([{ id: 1 }]);
        expect(logs).toEqual([{
            level: LogLevel.error,
            timestamp: expect.any(Number),
            data: {
                name: "event-stream-filter-error",
                channel: "orders",
                filter: "needsRegion",
                messageId,
                "error.message": errorMessage,
                "error.stack": errorStack
            }
        }]);
    });

    describe.each([
        ["a connection of its own", false],
        ["a connection where another response is ahead of it", true]
    ])("with a response on %s", (_, isQueued) => {
        test.each(["orders", "ord*"])("keeps the channel '%s' only until its last consumer disconnects", async channel => {
            const { countNamesAndPatternsKept, send, subscribe } = await setupTest();
            const first = subscribe({ channel, request: createConsumerRequest({ isQueued }), subscriptionId: "a" });
            const second = subscribe({ channel, request: createConsumerRequest({ isQueued }), subscriptionId: "b" });

            await first.disconnect();
            await send({ id: 1 });

            expect(first.received).toEqual([]);
            expect(second.received).toEqual([{ id: 1 }]);
            expect(countNamesAndPatternsKept()).toBe(1);

            await second.disconnect();

            expect(countNamesAndPatternsKept()).toBe(0);
        });

        test.each(["orders", "ord*"])("closes the stream of a consumer of '%s' that disconnected before it opened", async channel => {
            // picks the first consumer of a subscription id
            jest.spyOn(Math, "random").mockReturnValue(0);
            const { countNamesAndPatternsKept, send, subscribe } = await setupTest();
            const request = createConsumerRequest({ isQueued });
            await request.disconnect();

            const disconnected = subscribe({ channel, request, subscriptionId: "shared" });
            const connected = subscribe({ channel, subscriptionId: "shared" });
            await settle();
            await send({ id: 1 });

            expect(disconnected.onClose).toHaveBeenCalledTimes(1);
            expect(connected.received).toEqual([{ id: 1 }]);

            await connected.disconnect();

            expect(countNamesAndPatternsKept()).toBe(0);
        });
    });

    test("sends messages to a consumer that subscribes after the last one disconnected", async () => {
        const { send, subscribe } = await setupTest();
        await subscribe({ subscriptionId: "a" }).disconnect();
        const consumer = subscribe({ subscriptionId: "a" });

        await send({ id: 1 });

        expect(consumer.received).toEqual([{ id: 1 }]);
    });

    test("closes the stream and stops watching the connection when the server ends the response", async () => {
        const { countNamesAndPatternsKept, subscribe } = await setupTest();
        const request = createConsumerRequest();
        const countListeners = () => request.socket.eventNames().map(name => [name, request.socket.listenerCount(name)]);
        const listenersBefore = countListeners();
        const consumer = subscribe({ request, subscriptionId: "a" });

        request.endResponse();

        expect(consumer.onClose).toHaveBeenCalledTimes(1);
        expect(countNamesAndPatternsKept()).toBe(0);
        expect(countListeners()).toEqual(listenersBefore);
    });
});
