import { ModuleLoader } from "@shrub/core";
import { ITracingService } from "@shrub/tracing";
import { IConsoleTraceFilter, ITracingConsoleConfiguration, TracingConsoleModule } from "../src";

async function trace(...filters: IConsoleTraceFilter[]) {
    const modules = await ModuleLoader.load([{
        name: "test",
        dependencies: [TracingConsoleModule],
        configure: ({ config }) => {
            const tracing = config.get(ITracingConsoleConfiguration);
            filters.forEach(filter => tracing.addFilter(filter));
        }
    }]);
    const output = jest.spyOn(console, "log").mockImplementation(() => {});
    try {
        const span = modules.services.get(ITracingService).getTracer().startSpan("example");
        span.tag("shown", 1);
        span.tag("hidden", 2);
        span.logInfo("message");
        span.done();
        return output.mock.calls.map(([line]) => line);
    }
    finally {
        output.mockRestore();
        await modules.dispose();
    }
}

describe("console trace filters", () => {
    const noSpans = { printSpan: () => false };
    const noLogs = { printLog: () => false };
    const shownOnly: IConsoleTraceFilter = { printTag: (_, key) => key !== "hidden" };

    test("filters without callbacks allow all output", async () => {
        expect(await trace({}, {})).toEqual(
            ["[start]", "key=shown", "key=hidden", "message", "[end]"].map(text => expect.stringContaining(text))
        );
    });

    test("each filter applies regardless of registration order", async () => {
        for (const filters of [[noSpans, noLogs, shownOnly], [shownOnly, noLogs, noSpans]]) {
            expect(await trace(...filters)).toEqual([expect.stringContaining("key=shown value=1")]);
        }
    });

    test("a later tag filter can reject a value allowed by the first", async () => {
        const hideOne: IConsoleTraceFilter = { printTag: (_, _key, value) => value !== 1 };
        expect(await trace(shownOnly, hideOne, noSpans, noLogs)).toEqual([]);
    });
});
