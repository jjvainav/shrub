import { act, ReactNode } from "react";
import { createRoot } from "react-dom/client";

export function render(initialNode: ReactNode) {
    const element = document.createElement("div");
    const root = createRoot(element);
    const rerender = (node: ReactNode) => act(() => root.render(node));

    rerender(initialNode);

    return {
        get text() {
            return element.textContent;
        },
        rerender,
        unmount: () => act(() => root.unmount())
    };
}
