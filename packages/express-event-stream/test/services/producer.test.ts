import { ModuleLoader } from "@shrub/core";
import { ILogEntry, ILoggingConfiguration, LogLevel } from "@shrub/logging";
import { IMessage, IMessageService } from "@shrub/messaging";
import { EventEmitter } from "events";
import { ExpressEventStreamModule, IEventStreamMessageFilter, IExpressEventStreamConfiguration } from "../../src";
import { IEventStreamProducerService } from "../../src/services/producer";

interface IClientOptions {
    readonly channel?: string;
    readonly filter?: IEventStreamMessageFilter;
    readonly subscriptionId: string;
}

const isPublic: IEventStreamMessageFilter = message => message.data.isPublic;
const refuseAll: IEventStreamMessageFilter = () => false;

describe("producer service", () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    async function createProducer() {
        const logs: ILogEntry[] = [];
        const { services } = await ModuleLoader.load([{
            name: "test",
            dependencies: [ExpressEventStreamModule],
            configure: ({ config }) => {
                config.get(IExpressEventStreamConfiguration).useProducer();
                config.get(ILoggingConfiguration).useWriter({ writeLog: entry => logs.push(entry) });
            }
        }]);

        return {
            logs,
            /** Opens a stream for a client and returns the data for the messages it gets. */
            openClient: ({ channel = "orders", filter, subscriptionId }: IClientOptions) => {
                const received: any[] = [];
                const socket = { setKeepAlive: () => {}, setNoDelay: () => {}, setTimeout: () => {} };
                const req = Object.assign(new EventEmitter(), { context: {}, socket });
                const res = {
                    set: () => res,
                    status: () => res,
                    write: (chunk: string) => {
                        if (chunk.startsWith("data: ")) {
                            received.push(JSON.parse(chunk.substring("data: ".length)).msg.data);
                        }
                    }
                };

                services.get(IEventStreamProducerService).openStream(channel, subscriptionId, <any>req, <any>res, filter);
                return received;
            },
            send: (data: any) => services.get(IMessageService).getProducer().send("orders", { data })
        };
    }

    test("send message to a client without a filter", async () => {
        const { openClient, send } = await createProducer();
        const received = openClient({ subscriptionId: "a" });

        await send({ id: 1 });

        expect(received).toEqual([{ id: 1 }]);
    });

    test.each(["orders", "ord*"])("send messages to a client subscribed to '%s' with a filter", async channel => {
        const { openClient, send } = await createProducer();
        const received = openClient({ channel, subscriptionId: "a", filter: isPublic });

        await send({ id: 1, isPublic: false });
        await send({ id: 2, isPublic: true });

        expect(received).toEqual([{ id: 2, isPublic: true }]);
    });

    test("send message to clients with different filters", async () => {
        const { openClient, send } = await createProducer();
        const refused = openClient({ subscriptionId: "a", filter: refuseAll });
        const accepted = openClient({ subscriptionId: "b", filter: isPublic });

        await send({ id: 1, isPublic: true });

        expect(refused).toEqual([]);
        expect(accepted).toEqual([{ id: 1, isPublic: true }]);
    });

    test("send message to a client with a filter that returns a value other than true", async () => {
        const { openClient, send } = await createProducer();
        const received = openClient({ subscriptionId: "a", filter: <any>(async () => false) });

        await send({ id: 1 });

        expect(received).toEqual([]);
    });

    // the producer picks a client at random, so these cover both ends of the range
    test.each([0, 0.99])("send message to clients that share a subscription id when only one accepts it (random: %d)", async random => {
        jest.spyOn(Math, "random").mockReturnValue(random);
        const { openClient, send } = await createProducer();
        const first = openClient({ subscriptionId: "shared", filter: refuseAll });
        const accepted = openClient({ channel: "ord*", subscriptionId: "shared", filter: isPublic });
        const last = openClient({ channel: "ord*", subscriptionId: "shared", filter: refuseAll });

        await send({ id: 1, isPublic: true });

        expect(accepted).toEqual([{ id: 1, isPublic: true }]);
        expect(first).toEqual([]);
        expect(last).toEqual([]);
    });

    test("send message to clients that share a subscription id when several accept it", async () => {
        const { openClient, send } = await createProducer();
        const clients = [1, 2, 3].map(() => openClient({ subscriptionId: "shared", filter: isPublic }));

        await send({ id: 1, isPublic: true });

        expect(clients.flat()).toEqual([{ id: 1, isPublic: true }]);
    });

    test("send message to clients that share a subscription id when none accept it", async () => {
        const { openClient, send } = await createProducer();
        const clients = [1, 2].map(() => openClient({ subscriptionId: "shared", filter: refuseAll }));

        await send({ id: 1 });

        expect(clients.flat()).toEqual([]);
    });

    test.each([
        ["an error", new Error("No region."), "No region."],
        ["a value that is not an error", undefined, "undefined"]
    ])("send message to clients when a filter throws %s", async (_, thrown, errorMessage) => {
        const { logs, openClient, send } = await createProducer();
        const messages: IMessage[] = [];
        const filter: IEventStreamMessageFilter = message => {
            messages.push(message);
            throw thrown;
        };
        const failed = openClient({ subscriptionId: "a", filter });
        const failedShared = openClient({ subscriptionId: "shared", filter });
        const shared = openClient({ subscriptionId: "shared" });
        const other = openClient({ subscriptionId: "b" });

        await send({ id: 1 });

        expect(failed).toEqual([]);
        expect(failedShared).toEqual([]);
        expect(shared).toEqual([{ id: 1 }]);
        expect(other).toEqual([{ id: 1 }]);
        expect(logs).toMatchObject(["a", "shared"].map(subscriptionId => ({
            level: LogLevel.error,
            data: { name: "event-stream-filter-error", channel: "orders", subscriptionId, messageId: messages[0].id, "error.message": errorMessage }
        })));
    });
});
