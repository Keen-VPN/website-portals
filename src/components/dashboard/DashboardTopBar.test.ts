import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  user: { uid: "user_1" } as null | { uid: string },
  subscription: null as null | { status: string },
  trial: {
    active: false,
    endsAt: null,
    daysRemaining: null,
  } as null | { active: boolean; endsAt: string | null; daysRemaining: number | null },
  loading: false,
  entitlementsStatus: "ready" as "idle" | "loading" | "ready" | "error",
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => authState,
}));

import DashboardTopBar from "./DashboardTopBar";

function renderTopBar() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(
      createElement(
        MemoryRouter,
        null,
        createElement(DashboardTopBar, { title: "Home" }),
      ),
    );
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("DashboardTopBar plan button", () => {
  beforeEach(() => {
    authState.user = { uid: "user_1" };
    authState.subscription = null;
    authState.trial = { active: false, endsAt: null, daysRemaining: null };
    authState.loading = false;
    authState.entitlementsStatus = "ready";
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("says Start free trial before a trial or plan", () => {
    const view = renderTopBar();
    expect(view.container.textContent).toContain("Start free trial");
    view.unmount();
  });

  it("says Upgrade plan while a subscription is active", () => {
    authState.subscription = { status: "active" };
    const view = renderTopBar();
    expect(view.container.textContent).toContain("Upgrade plan");
    expect(view.container.textContent).not.toContain("Start free trial");
    view.unmount();
  });

  it("says Upgrade plan while an active trial has no subscription", () => {
    authState.trial = {
      active: true,
      endsAt: "2026-12-29T00:00:00.000Z",
      daysRemaining: 7,
    };
    const view = renderTopBar();
    expect(view.container.textContent).toContain("Upgrade plan");
    expect(view.container.textContent).not.toContain("Start free trial");
    view.unmount();
  });

  it("says Upgrade Plan after the trial is exhausted with no plan", () => {
    authState.trial = {
      active: false,
      endsAt: "2026-01-01T00:00:00.000Z",
      daysRemaining: 0,
    };
    const view = renderTopBar();
    expect(view.container.textContent).toContain("Upgrade Plan");
    view.unmount();
  });

  it("avoids trial copy until entitlements are ready", () => {
    authState.entitlementsStatus = "loading";
    const view = renderTopBar();
    expect(view.container.textContent).toContain("Upgrade plan");
    expect(view.container.textContent).not.toContain("Start free trial");
    view.unmount();
  });

  it("keeps Upgrade Plan for a known exhausted trial while entitlements load", () => {
    authState.entitlementsStatus = "loading";
    authState.trial = {
      active: false,
      endsAt: "2026-01-01T00:00:00.000Z",
      daysRemaining: 0,
    };
    const view = renderTopBar();
    expect(view.container.textContent).toContain("Upgrade Plan");
    expect(view.container.textContent).not.toContain("Start free trial");
    view.unmount();
  });
});
