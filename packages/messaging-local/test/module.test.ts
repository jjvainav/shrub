import { IServiceCollection, ModuleLoader } from "@shrub/core";
import { IMessage, IMessageService } from "@shrub/messaging";
import { IMessagingLocalConfiguration, IMessagingLocalOptions, MessagingLocalModule } from "../src/module";

interface ITestContext {
    readonly services: IServiceCollection;
}

function setupTest(options?: IMessagingLocalOptions): Promise<ITestContext> {
    return ModuleLoader.load([{
        name: "Test Module",
        dependencies: [MessagingLocalModule],
        configure: ({ config }) => {
            config.get(IMessagingLocalConfiguration).useLocalMessaging(options);
        }
    }])
    .then(collection => ({ services: collection.services }));
}

describe("module", () => {
    test("verify sending and receiving message", async () => {
        const context = await setupTest();
        const messaging = context.services.get(IMessageService);

        let messageReceived: (message: IMessage) => void;
        const consumerPromise = new Promise<IMessage>(resolve => messageReceived = resolve);

        await messaging.getConsumer().subscribe("*", { 
            subscriptionId: "1",
            handler: message => messageReceived(message)
        });

        messaging.getProducer().send("foo", { data: "Hello" });

        const message = await consumerPromise;
        expect(message.data).toBe("Hello");
    });

    test("verify await message send", async () => {
        const context = await setupTest();
        const messaging = context.services.get(IMessageService);

        let message: IMessage | undefined;
        await messaging.getConsumer().subscribe("*", { 
            subscriptionId: "1",
            handler: m => new Promise(resolve => setTimeout(() => {
                message = m;
                resolve();
            }, 
            0))
        });

        await messaging.getProducer().send("foo", { data: "Hello" });

        expect(message!.data).toBe("Hello");
    });

    test("verify producer doesn't send message to subscriber of a different channel", async () => {
        const context = await setupTest();
        const messaging = context.services.get(IMessageService);

        let receivedMessage: IMessage | undefined;
        await messaging.getConsumer().subscribe("foo", { 
            subscriptionId: "1",
            handler: message => { receivedMessage = message; }
        });

        messaging.getProducer().send("bar", { data: "Hello" });
        await new Promise<void>(resolve => setTimeout(resolve, 10));

        expect(receivedMessage).toBeUndefined();
    });

    test("consumers with the same subscription id share messages one at a time", async () => {
        const context = await setupTest();
        const messaging = context.services.get(IMessageService);
        const consumer = messaging.getConsumer();
        const producer = messaging.getProducer();
        const received: string[] = [];

        await consumer.subscribe("orders", {
            subscriptionId: "receipts",
            handler: message => { received.push(`first: ${message.data}`); }
        });
        await consumer.subscribe("orders", {
            subscriptionId: "receipts",
            handler: message => { received.push(`second: ${message.data}`); }
        });

        const random = jest.spyOn(Math, "random");
        try {
            random.mockReturnValue(0);
            await producer.send("orders", { data: 1 });
            random.mockReturnValue(0.99);
            await producer.send("orders", { data: 2 });
        } finally {
            random.mockRestore();
        }

        expect(received).toEqual(["first: 1", "second: 2"]);
    });

    test("unsubscribing leaves the other consumer with the same subscription id active", async () => {
        const context = await setupTest();
        const messaging = context.services.get(IMessageService);
        const consumer = messaging.getConsumer();
        const first = jest.fn();
        const second = jest.fn();

        const subscription = await consumer.subscribe("orders", { subscriptionId: "receipts", handler: first });
        await consumer.subscribe("orders", { subscriptionId: "receipts", handler: second });

        await subscription.unsubscribe();
        await messaging.getProducer().send("orders", { data: 1 });

        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });
});