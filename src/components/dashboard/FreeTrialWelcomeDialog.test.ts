import { createElement, type ReactElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  user: { uid: "user_1" } as null | { uid: string },
  keenUserId: "keen_1" as string | null,
  subscription: null as null | { status: string },
  trial: {
    active: false,
    endsAt: null,
    daysRemaining: null,
  } as null | { active: boolean; endsAt: string | null; daysRemaining: number | null },
  loading: false,
  entitlementsStatus: "ready" as "idle" | "loading" | "ready" | "error",
  accountSetupPending: false,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => authState,
}));

import FreeTrialWelcomeDialog from "./FreeTrialWelcomeDialog";

function LocationProbe(): ReactElement {
  const location = useLocation();
  return createElement(
    "div",
    { "data-testid": "location" },
    `${location.pathname}${location.search}`,
  );
}

function renderDialog() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const render = () => {
    act(() => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ["/dashboard"] },
          createElement(
            Routes,
            null,
            createElement(Route, {
              path: "*",
              element: createElement(
                "div",
                null,
                createElement(FreeTrialWelcomeDialog),
                createElement(LocationProbe),
              ),
            }),
          ),
        ),
      );
    });
  };
  render();
  return {
    container,
    rerender: render,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("FreeTrialWelcomeDialog", () => {
  beforeEach(() => {
    localStorage.clear();
    authState.user = { uid: "user_1" };
    authState.keenUserId = "keen_1";
    authState.subscription = null;
    authState.trial = { active: false, endsAt: null, daysRemaining: null };
    authState.loading = false;
    authState.entitlementsStatus = "ready";
    authState.accountSetupPending = false;
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("shows the first-visit trial offer for a new signed-in user", () => {
    const view = renderDialog();
    expect(document.body.textContent).toContain(
      "Unlock the full KeenVPN experience",
    );
    expect(document.body.textContent).toContain("Start free trial");
    expect(document.body.textContent).toContain("Maybe later");
    view.unmount();
  });

  it("waits for the backend account id before opening", () => {
    authState.keenUserId = null;
    const view = renderDialog();
    expect(document.body.textContent).not.toContain(
      "Unlock the full KeenVPN experience",
    );
    view.unmount();
  });

  it("stays closed while account setup dialogs are pending", () => {
    authState.accountSetupPending = true;
    const view = renderDialog();
    expect(document.body.textContent).not.toContain(
      "Unlock the full KeenVPN experience",
    );

    authState.accountSetupPending = false;
    view.rerender();
    expect(document.body.textContent).toContain(
      "Unlock the full KeenVPN experience",
    );
    view.unmount();
  });

  it("stays closed while entitlements are loading or failed", () => {
    authState.entitlementsStatus = "loading";
    const loading = renderDialog();
    expect(document.body.textContent).not.toContain(
      "Unlock the full KeenVPN experience",
    );
    loading.unmount();

    authState.entitlementsStatus = "error";
    const failed = renderDialog();
    expect(document.body.textContent).not.toContain(
      "Unlock the full KeenVPN experience",
    );
    failed.unmount();
  });

  it("sends Start free trial to the subscription plans tab", () => {
    const view = renderDialog();
    const start = Array.from(document.body.querySelectorAll("button")).find(
      (button) => button.textContent === "Start free trial",
    );
    expect(start).toBeTruthy();
    act(() => {
      start?.click();
    });
    expect(view.container.querySelector('[data-testid="location"]')?.textContent).toBe(
      "/subscription?tab=plans",
    );
    view.unmount();
  });

  it("remembers Maybe later for that account", () => {
    const view = renderDialog();
    const later = Array.from(document.body.querySelectorAll("button")).find(
      (button) => button.textContent === "Maybe later",
    );
    act(() => {
      later?.click();
    });
    expect(document.body.textContent).not.toContain(
      "Unlock the full KeenVPN experience",
    );
    view.unmount();

    const again = renderDialog();
    expect(document.body.textContent).not.toContain(
      "Unlock the full KeenVPN experience",
    );
    again.unmount();

    authState.keenUserId = "keen_2";
    const otherAccount = renderDialog();
    expect(document.body.textContent).toContain(
      "Unlock the full KeenVPN experience",
    );
    otherAccount.unmount();
  });

  it("stays closed while a trial is active", () => {
    authState.trial = {
      active: true,
      endsAt: "2026-12-29T00:00:00.000Z",
      daysRemaining: 7,
    };
    const activeTrial = renderDialog();
    expect(document.body.textContent).not.toContain(
      "Unlock the full KeenVPN experience",
    );
    activeTrial.unmount();
  });

  it("stays closed after the trial is used or a plan is active", () => {
    authState.trial = {
      active: false,
      endsAt: "2026-01-01T00:00:00.000Z",
      daysRemaining: 0,
    };
    const exhausted = renderDialog();
    expect(document.body.textContent).not.toContain(
      "Unlock the full KeenVPN experience",
    );
    exhausted.unmount();

    authState.trial = { active: false, endsAt: null, daysRemaining: null };
    authState.subscription = { status: "active" };
    const subscribed = renderDialog();
    expect(document.body.textContent).not.toContain(
      "Unlock the full KeenVPN experience",
    );
    subscribed.unmount();
  });
});