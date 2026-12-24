import { act, createElement, type FunctionComponent } from "react";
import type { Root } from "react-dom/client";

/** Just enough of a browser for React to run a component that draws nothing. */
class Node extends EventTarget {
  nodeType = 1;
  nodeName = "DIV";
  tagName = "DIV";
  namespaceURI = "http://www.w3.org/1999/xhtml";
  textContent = "";
  ownerDocument: unknown;
}
export const page = Object.assign(new Node(), {
  nodeType: 9,
  activeElement: null,
  querySelectorAll: () => [],
});
Object.assign(globalThis, {
  window: Object.assign(new EventTarget(), {
    document: page,
    event: undefined,
    HTMLIFrameElement: class {},
  }),
  document: page,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import("react-dom/client");

/** Runs a component with its effects; it must return null. */
export async function mount(component: FunctionComponent): Promise<Root> {
  const root = createRoot(
    Object.assign(new Node(), { ownerDocument: page }) as unknown as Element,
  );
  await act(async () => root.render(createElement(component)));
  return root;
}
