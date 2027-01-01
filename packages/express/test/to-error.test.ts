import { toError } from "../src/to-error";

describe("toError", () => {
    test.each([new Error("Test"), { status: 503 }])("passes on %p as it is", value => {
        expect(toError(value, "The check")).toBe(value);
    });

    test.each([undefined, null, false, 0, "", "route", "router"])("wraps %p in an error", value => {
        const error = toError(value, "The check");

        expect(error).toBeInstanceOf(Error);
        expect(error.message).toBe(`The check failed with a value that is not an error: ${value}`);
        expect(error.cause).toBe(value);
    });
});
