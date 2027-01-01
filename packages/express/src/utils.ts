/** Gets the error for a value that was thrown or passed to next; anything but an object is wrapped because Express gives some values, such as "route", a meaning of their own. */
export function toError(value: unknown, whatFailed: string): Error {
    return typeof value === "object" && value
        ? <Error>value
        : new Error(`${whatFailed} failed with a value that is not an error: ${String(value)}`, { cause: value });
}
