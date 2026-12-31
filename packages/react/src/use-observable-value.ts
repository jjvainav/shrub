import { useCallback, useSyncExternalStore } from "react";

/** A value that says when it changes. */
export interface IObservableValue<T> {
    /** The same value until it changes, and another one after that, also when it is an object or an array. */
    readonly value: T;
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
