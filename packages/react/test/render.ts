import { act, ReactNode } from "react";
import { createRoot } from "react-dom/client";

export function render(node: ReactNode) {
    const element = document.createElement("div");
    const root = createRoot(element);
    const rerender = (node: ReactNode) => act(() => root.render(node));

    rerender(node);

    return {
        get text() {
            return element.textContent;
        },
        rerender,
        unmount: () => act(() => root.unmount())
    };
}
