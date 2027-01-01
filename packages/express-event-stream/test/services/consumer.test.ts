import { ExpressFactory } from "@shrub/express";
import { ILogEntry, ILoggingConfiguration, ILogger } from "@shrub/logging";
import { IMessageService, ISubscription } from "@shrub/messaging";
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

    test.each(["subscription", "application"])("continues in order after handler failures and logs to the %s logger", async target => {
        const appLogger = createLogger();
        const logger = createLogger();
        const appErrors = appLogger.logError;
        const subscriptionErrors = logger.logError;
        // A broken log writer must not turn a handler failure into a skipped message.
        subscriptionErrors.mockImplementationOnce(() => { throw new Error("writer failed"); });
        const service = new EventStreamConsumerService(appLogger);
        service.addConsumer({ endpoints: [{ url: "http://localhost/bind" }] });
        const onMessage = jest.fn();
        jest.spyOn(RequestEventStream.prototype as { onMessage: unknown }, "onMessage", "get")
            .mockReturnValue(onMessage);
        const handled: string[] = [];
        const subscription = await service.getMessageChannelConsumer("*")!.subscribe({
            subscriptionId: "a",
            logger: target === "subscription" ? logger : undefined,
            handler: message => {
                handled.push(message.id);
                if (message.id === "1") {
                    return Promise.resolve().then(() => {
                        handled.push("failed");
                        throw new Error("async failure");
                    });
                }
                if (message.id === "2") {
                    throw Object.create(null);
                }
                return;
            }
        });

        try {
            const receive = onMessage.mock.calls[0][0];
            await Promise.all(["1", "2", "3"].map(id => receive({ data: { ch: "orders", msg: { id } } })));
            expect(handled).toEqual(["1", "failed", "2", "3"]);
            const errors = target === "subscription" ? subscriptionErrors : appErrors;
            expect(errors.mock.calls).toEqual([
                [expect.objectContaining({ channel: "orders", messageId: "1", "error.message": "async failure" })],
                [expect.objectContaining({ channel: "orders", messageId: "2", "error.message": "Unknown handler error" })]
            ]);
            expect(target === "subscription" ? appErrors : subscriptionErrors).not.toHaveBeenCalled();
        }
        finally {
            await subscription.unsubscribe();
        }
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