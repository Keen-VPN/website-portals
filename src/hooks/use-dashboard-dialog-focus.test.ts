import { createElement, useRef } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { useDashboardDialogFocus } from "./use-dashboard-dialog-focus";

function HiddenInputDialog() {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDashboardDialogFocus({
    open: true,
    dialogRef,
    onClose: () => undefined,
    initialFocus: "textarea",
  });

  return createElement(
    "div",
    { ref: dialogRef, tabIndex: -1, "data-testid": "dialog" },
    createElement("textarea", { "data-testid": "message" }),
    createElement("button", { type: "button", "data-testid": "attach" }, "Attach"),
    createElement("input", {
      type: "file",
      style: { display: "none" },
      "data-testid": "file",
    }),
    createElement("button", { type: "button", "data-testid": "discard" }, "Discard"),
  );
}

function renderDialog() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(createElement(HiddenInputDialog));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("useDashboardDialogFocus", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("skips a hidden file input when cycling Tab from the last visible control", async () => {
    const view = renderDialog();
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
    });

    const discard = view.container.querySelector<HTMLButtonElement>(
      '[data-testid="discard"]',
    );
    const message = view.container.querySelector<HTMLTextAreaElement>(
      '[data-testid="message"]',
    );
    expect(discard).toBeTruthy();
    expect(message).toBeTruthy();

    discard?.focus();
    expect(document.activeElement).toBe(discard);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
      );
    });
    expect(document.activeElement).toBe(message);

    message?.focus();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
        }),
      );
    });
    expect(document.activeElement).toBe(discard);

    view.unmount();
  });
});
