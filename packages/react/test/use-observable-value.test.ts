import { EventEmitter } from "@sprig/event-emitter";
import { act, createElement, Fragment, useEffect } from "react";

import { IObservableValue, useObservableValue } from "../src";
import { render } from "./render";

class ObservableName implements IObservableValue<string> {
    private readonly changed = new EventEmitter("name-changed");

    readonly onChanged = this.changed.event;

    constructor(public value: string) {
    }

    get listenerCount(): number {
        return this.changed.count;
    }

    set(value: string): void {
        this.value = value;
        this.changed.emit();
    }
}

interface INameProps {
    readonly name: IObservableValue<string>;
}

function Name({ name }: INameProps) {
    return useObservableValue(name);
}

describe("useObservableValue", () => {
    test("shows the current value, and follows it as it changes", () => {
        const name = new ObservableName("Ada");
        const rendered = render(createElement(Name, { name }));

        expect(rendered.text).toBe("Ada");

        act(() => name.set("Grace"));

        expect(rendered.text).toBe("Grace");
    });

    test("shows a value that changed before the component started listening", () => {
        const name = new ObservableName("Ada");
        function ChangeName() {
            useEffect(() => name.set("Grace"), []);
            return null;
        }

        const rendered = render(createElement(Fragment, null, createElement(ChangeName), createElement(Name, { name })));

        expect(rendered.text).toBe("Grace");
    });

    test("follows another observable when it is given one", () => {
        const first = new ObservableName("Ada");
        const second = new ObservableName("Grace");
        const rendered = render(createElement(Name, { name: first }));

        rendered.rerender(createElement(Name, { name: second }));
        act(() => second.set("Edith"));

        expect(rendered.text).toBe("Edith");
        expect(first.listenerCount).toBe(0);
    });

    test("listens once, until the component is removed", () => {
        const name = new ObservableName("Ada");
        const rendered = render(createElement(Name, { name }));

        rendered.rerender(createElement(Name, { name }));
        expect(name.listenerCount).toBe(1);

        rendered.unmount();
        expect(name.listenerCount).toBe(0);
    });
});
