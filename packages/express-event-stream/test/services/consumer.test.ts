import { ExpressFactory } from "@shrub/express";
import { ILogEntry, ILoggingConfiguration, ILogger } from "@shrub/logging";
import { IMessageService, ISubscription, MessageHandler } from "@shrub/messaging";
import { RequestEventStream } from "@sprig/request-client-events";
import { ExpressEventStreamModule, IExpressEventStreamConfiguration } from "../../src";
import { EventStreamConsumerService, IEventStreamChannelConsumerOptions } from "../../src/services/consumer";
import { largeText, listen } from "../connection";
import { settle, timeToCatchUp, useFakeTimeouts } from "../request";

/** The internal consumer created by the service. */
interface IEventStreamChannelConsumer {
    readonly options: IEventStreamChannelConsumerOptions;
}

function createLogger() {
    return { log: jest.fn(), logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() } satisfies ILogger;
}

describe("consumer service", () => { 
    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    test("get message channel consumer for endpoint configured to handle all channels", async () => {
        const service = new EventStreamConsumerService(createLogger());

        service.addConsumer({
            endpoints: [
                { 
                    channelNamePatterns: ["myChannel"],
                    url: "http://localhost:3000/bind" 
                },
                { url: "http://localhost:3000/bind2" }
            ]
        });

        const consumer: IEventStreamChannelConsumer = <any>service.getMessageChannelConsumer("channel");

        expect(consumer.options.channelNamePattern).toBe("channel");
        expect(consumer.options.url).toBe("http://localhost:3000/bind2");
    });

    test("get message channel consumer for endpoint configured to handle a channel pattern with a wildcard", async () => {
        const service = new EventStreamConsumerService(createLogger());

        service.addConsumer({
            endpoints: [
                { 
                    channelNamePatterns: ["chan*"],
                    url: "http://localhost:3000/bind" 
                },
                { url: "http://localhost:3000/bind2" }
            ]
        });

        const consumer: IEventStreamChannelConsumer = <any>service.getMessageChannelConsumer("channel");

        expect(consumer.options.channelNamePattern).toBe("channel");
        expect(consumer.options.url).toBe("http://localhost:3000/bind");
    });

    test("get message channel consumer when multiple endpoints are configured to handle all channels", async () => {
        const service = new EventStreamConsumerService(createLogger());

        service.addConsumer({
            endpoints: [
                { url: "http://localhost:3000/bind" },
                { url: "http://localhost:3000/bind2" }
            ]
        });

        const consumer: IEventStreamChannelConsumer = <any>service.getMessageChannelConsumer("channel");

        // if there are multiple endpoints that match a channel the first one wins
        expect(consumer.options.channelNamePattern).toBe("channel");
        expect(consumer.options.url).toBe("http://localhost:3000/bind");
    });

    function setupSubscription(appLogger: ILogger, handler: MessageHandler, logger?: ILogger) {
        const onMessage = jest.fn();
        jest.spyOn(RequestEventStream.prototype as { onMessage: unknown }, "onMessage", "get").mockReturnValue(onMessage);
        const service = new EventStreamConsumerService(appLogger);
        service.addConsumer({ endpoints: [{ url: "http://localhost/bind" }] });
        const subscribed = service.getMessageChannelConsumer("*")!.subscribe({ subscriptionId: "a", handler, logger });

        return { receive: (id: string): Promise<void> => onMessage.mock.calls[0][0]({ data: { ch: "orders", msg: { id } } }), subscribed };
    }

    test.each(["subscription", "application"])("handles the next message after a handler fails, and logs the failure to the %s logger", async target => {
        const appLogger = createLogger();
        const logger = createLogger();
        const handled: string[] = [];
        const { receive, subscribed } = setupSubscription(appLogger, async message => {
            handled.push(message.id);
            if (message.id === "1") {
                throw new Error("order 1 failed");
            }
        }, target === "subscription" ? logger : undefined);

        await Promise.all([receive("1"), receive("2")]);
        await (await subscribed).unsubscribe();

        const [used, unused] = target === "subscription" ? [logger, appLogger] : [appLogger, logger];
        expect(handled).toEqual(["1", "2"]);
        expect(used.logError.mock.calls).toEqual([[expect.objectContaining({ channel: "orders", messageId: "1", "error.message": "order 1 failed" })]]);
        expect(unused.logError).not.toHaveBeenCalled();
    });

    test("shows an error from the logger, and handles the next message", async () => {
        const logger = createLogger();
        logger.logError.mockImplementation(() => { throw new Error("writer failed"); });
        const handled: string[] = [];
        const { receive, subscribed } = setupSubscription(logger, message => {
            handled.push(message.id);
            if (message.id === "1") {
                throw new Error("order 1 failed");
            }
        });

        const results = await Promise.allSettled([receive("1"), receive("2")]);
        await (await subscribed).unsubscribe();

        expect(results).toEqual([{ status: "rejected", reason: new Error("writer failed") }, { status: "fulfilled", value: undefined }]);
        expect(handled).toEqual(["1", "2"]);
    });

    test("connects again after its connection closed because it fell behind", async () => {
        useFakeTimeouts();
        const logs: ILogEntry[] = [];
        let messages: IMessageService;
        const app = await ExpressFactory
            .useModules([{
                name: "test",
                dependencies: [ExpressEventStreamModule],
                configure: ({ config, services }) => {
                    config.get(IExpressEventStreamConfiguration).useProducer({ routes: [{ path: "/bind" }] });
                    config.get(ILoggingConfiguration).useWriter({ writeLog: entry => logs.push(entry) });
                    messages = services.get(IMessageService);
                }
            }])
            .create();
        const port = await listen(app);
        const service = new EventStreamConsumerService(createLogger());
        service.addConsumer({ endpoints: [{ url: `http://127.0.0.1:${port}/bind` }] });
        const received: any[] = [];
        const send = (data: any) => messages.getProducer().send("orders", { data });
        /** Sends the data again until the consumer gets it, since it misses what is sent while it isn't connected. */
        const sendUntilReceived = async (data: any) => {
            for (let attempt = 0; attempt < 1000 && !received.includes(data); attempt++) {
                await send(data);
                await settle();
                jest.advanceTimersByTime(100);
            }

            expect(received).toContain(data);
        };

        let subscription: ISubscription | undefined;
        try {
            subscription = await service.getMessageChannelConsumer("orders")!.subscribe({
                subscriptionId: "a",
                handler: message => { received.push(message.data); }
            });
            await sendUntilReceived("before");
            // the time passes before the consumer can read any of it
            await send(largeText);
            jest.advanceTimersByTime(timeToCatchUp);

            await sendUntilReceived("after");

            expect(logs).toEqual([expect.objectContaining({
                data: expect.objectContaining({ name: "event-stream-client-behind", path: "/bind" })
            })]);
        }
        finally {
            // the app waits for its connections with a timeout of its own
            jest.useRealTimers();
            await subscription?.unsubscribe();
            await app.dispose();
        }
    });
});