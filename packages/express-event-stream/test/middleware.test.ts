import { controller, ExpressFactory, IExpressApplication, IExpressConfiguration, Route } from "@shrub/express";
import { NextFunction, Request, Response } from "express";
import { EventStreamChannel, ExpressEventStreamModule, IExpressEventStreamConfiguration } from "../src";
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

describe("EventStreamChannel decorator", () => {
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
