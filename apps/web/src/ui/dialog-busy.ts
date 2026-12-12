import { createElement, type JSX } from "react";

/**
 * The render function for React Aria's Dialog that marks it busy. Dialog
 * keeps only a fixed list of attributes and drops `aria-busy`, so a prop on it
 * never reaches the page (#942). This draws the same `<section>` with
 * everything Dialog passes (its ref included), plus `aria-busy` while busy.
 */
export function busyDialog(isBusy: boolean) {
  return (props: JSX.IntrinsicElements["section"]) =>
    createElement("section", { ...props, "aria-busy": isBusy || undefined });
}
