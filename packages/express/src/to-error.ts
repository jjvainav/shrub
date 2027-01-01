/** 
 * Gets the error to pass to next when an app's function fails with the value. An object is passed on as it is, so an app's 
 * own errors keep their shape. Anything else is wrapped because Express gives some values, such as "route", a meaning of 
 * their own. Not exported from the package's index because it is only for the packages in this repository.
 */
export function toError(value: unknown, whatFailed: string): Error {
    return typeof value === "object" && value
        ? <Error>value
        : new Error(`${whatFailed} failed with a value that is not an error: ${String(value)}`, { cause: value });
}
