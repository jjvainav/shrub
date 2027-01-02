import { ModuleLoader } from "@shrub/core";
import { ILoggingService } from "@shrub/logging";
import { LoggingConsoleModule } from "../src";

describe("console logging", () => {
    test.each([
        ["logDebug", "debug"],
        ["logInfo", "info"],
        ["logWarn", "warn"],
        ["logError", "error"]
    ] as const)("%s prints the %s level", async (method, level) => {
        const modules = await ModuleLoader.load([LoggingConsoleModule]);
        const output = jest.spyOn(console, "log").mockImplementation(() => {});
        try {
            const logger = modules.services.get(ILoggingService).createLogger();
            logger[method]("message");
            expect(output).toHaveBeenCalledWith(`[${level}]: data="message"`);
        }
        finally {
            output.mockRestore();
            await modules.dispose();
        }
    });
});
