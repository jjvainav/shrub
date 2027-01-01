import { ExpressFactory } from "@shrub/express";
import { ILogEntry, ILoggingConfiguration } from "@shrub/logging";
import { IMessageService, ISubscription } from "@shrub/messaging";
import { ExpressEventStreamModule, IExpressEventStreamConfiguration } from "../../src";
import { EventStreamConsumerService, IEventStreamChannelConsumerOptions } from "../../src/services/consumer";
import { largeText, listen } from "../connection";
import { settle, timeToCatchUp, useFakeTimeouts } from "../request";

/** The internal consumer created by the service. */
interface IEventStreamChannelConsumer {
    readonly options: IEventStreamChannelConsumerOptions;
}

describe("consumer service", () => { 
    afterEach(() => {
        jest.useRealTimers();
    });

    test("get message channel consumer for endpoint configured to handle all channels", async () => {
        const service = new EventStreamConsumerService();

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
        const service = new EventStreamConsumerService();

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
        const service = new EventStreamConsumerService();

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
        const service = new EventStreamConsumerService();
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