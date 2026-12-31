import { ExpressFactory, IExpressApplication } from "@shrub/express";
import { IMessageService } from "@shrub/messaging";
import { ExpressEventStreamModule, IEventStreamProducerOptions, IExpressEventStreamConfiguration } from "../src";
import { subscribe } from "./subscribe";

interface ITestContext {
    readonly app: IExpressApplication;
    readonly messageService: IMessageService;
}

async function createContext(options: IEventStreamProducerOptions): Promise<ITestContext> {
    let messageService: IMessageService;
    const app = await ExpressFactory
        .useModules([{
            name: "test",
            dependencies: [ExpressEventStreamModule],
            configure: ({ config, services }) => {
                config.get(IExpressEventStreamConfiguration).useProducer(options);
                messageService = services.get(IMessageService);
            }
        }])
        .create();

    return { app, messageService: messageService! };
}

describe("producer route", () => {
    describe.each([
        ["no pattern", undefined],
        ["a '*' pattern", "*"]
    ])("with %s", (_, channelNamePattern) => {
        test.each(["foo", "*", ""])("allows channel '%s'", async channel => {
            const { app } = await createContext({ routes: [{ path: "/bind", channelNamePattern }] });

            const response = await subscribe(app, channel);

            expect(response.status).toBe(200);
        });

        test("lets the producer send on every channel", async () => {
            const { messageService } = await createContext({ channelNamePatterns: [], routes: [{ path: "/bind", channelNamePattern }] });

            await expect(messageService.getProducer().send("foo", { data: {} })).resolves.toBeUndefined();
        });
    });

    test("with a pattern allows only channels that match", async () => {
        const { app } = await createContext({ routes: [{ path: "/bind", channelNamePattern: "foo:*" }] });

        const match = await subscribe(app, "foo:1");
        const other = await subscribe(app, "bar:1");

        expect(match.status).toBe(200);
        expect(other.status).toBe(400);
        expect(other.body.message).toBe("Invalid consumer channel (bar:1), name is not supported by this endpoint.");
    });

    test.each(["foo", "*", ""])("with an empty pattern refuses channel '%s'", async channel => {
        const { app } = await createContext({ routes: [{ path: "/bind", channelNamePattern: "" }] });

        const response = await subscribe(app, channel);

        expect(response.status).toBe(400);
        expect(response.body.message).toBe(`Invalid consumer channel (${channel}), name is not supported by this endpoint.`);
    });

    test("with an empty pattern does not let the producer send on every channel", async () => {
        const { messageService } = await createContext({ channelNamePatterns: ["foo"], routes: [{ path: "/bind", channelNamePattern: "" }] });

        await expect(messageService.getProducer().send("foo", { data: {} })).resolves.toBeUndefined();
        await expect(messageService.getProducer().send("bar", { data: {} })).rejects.toThrow("(bar)");
    });
});
