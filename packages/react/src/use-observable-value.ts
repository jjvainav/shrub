import { useCallback, useSyncExternalStore } from "react";

/** A value that says when it changes. */
export interface IObservableValue<T> {
    /** The same object or array until it changes, and a new one when it does, since React only compares which one it is. */
    readonly value: T;
    /** Calls back each time value has changed. */
    onChanged(callback: () => void): { remove(): void };
}

/** Gets the current value, and renders the component again each time it changes. */
export function useObservableValue<T>(observable: IObservableValue<T>): T {
    const subscribe = useCallback((notify: () => void) => {
        const listener = observable.onChanged(notify);
        return () => listener.remove();
    }, [observable]);

    return useSyncExternalStore(subscribe, () => observable.value);
}
