import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearTrialWelcomeSession,
  decideSignupSourcePrompt,
  markTrialWelcomeSession,
  rememberFreeTrialWelcomeDismissed,
} from "./free-trial-welcome";

const unusedTrial = {
  active: false,
  endsAt: null,
  daysRemaining: null,
};

describe("decideSignupSourcePrompt", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("waits until the account id and entitlements are ready", () => {
    expect(
      decideSignupSourcePrompt({
        shouldPrompt: true,
        keenUserId: null,
        entitlementsStatus: "ready",
        user: { uid: "user_1" },
        subscription: null,
        trial: unusedTrial,
      }),
    ).toBe("wait");

    expect(
      decideSignupSourcePrompt({
        shouldPrompt: true,
        keenUserId: "keen_1",
        entitlementsStatus: "loading",
        user: { uid: "user_1" },
        subscription: null,
        trial: unusedTrial,
      }),
    ).toBe("wait");

    expect(
      decideSignupSourcePrompt({
        shouldPrompt: true,
        keenUserId: "keen_1",
        entitlementsStatus: "error",
        user: { uid: "user_1" },
        subscription: null,
        trial: unusedTrial,
      }),
    ).toBe("wait");
  });

  it("defers the signup-source question while the trial welcome can still show", () => {
    expect(
      decideSignupSourcePrompt({
        shouldPrompt: true,
        keenUserId: "keen_1",
        entitlementsStatus: "ready",
        user: { uid: "user_1" },
        subscription: null,
        trial: unusedTrial,
      }),
    ).toBe("defer");
  });

  it("keeps the signup-source question deferred for the rest of the trial-welcome session", () => {
    rememberFreeTrialWelcomeDismissed("keen_1");
    markTrialWelcomeSession("keen_1");

    expect(
      decideSignupSourcePrompt({
        shouldPrompt: true,
        keenUserId: "keen_1",
        entitlementsStatus: "ready",
        user: { uid: "user_1" },
        subscription: null,
        trial: unusedTrial,
      }),
    ).toBe("defer");
  });

  it("asks the signup-source question on a later login after the trial welcome", () => {
    rememberFreeTrialWelcomeDismissed("keen_1");
    clearTrialWelcomeSession();

    expect(
      decideSignupSourcePrompt({
        shouldPrompt: true,
        keenUserId: "keen_1",
        entitlementsStatus: "ready",
        user: { uid: "user_1" },
        subscription: null,
        trial: unusedTrial,
      }),
    ).toBe("prompt");
  });

  it("asks immediately when the user can no longer start a trial", () => {
    expect(
      decideSignupSourcePrompt({
        shouldPrompt: true,
        keenUserId: "keen_1",
        entitlementsStatus: "ready",
        user: { uid: "user_1" },
        subscription: { status: "active" },
        trial: unusedTrial,
      }),
    ).toBe("prompt");

    expect(
      decideSignupSourcePrompt({
        shouldPrompt: true,
        keenUserId: "keen_1",
        entitlementsStatus: "ready",
        user: { uid: "user_1" },
        subscription: null,
        trial: {
          active: false,
          endsAt: "2026-01-01T00:00:00.000Z",
          daysRemaining: 0,
        },
      }),
    ).toBe("prompt");
  });

  it("skips the question after it has already been answered or skipped", () => {
    expect(
      decideSignupSourcePrompt({
        shouldPrompt: false,
        keenUserId: "keen_1",
        entitlementsStatus: "ready",
        user: { uid: "user_1" },
        subscription: null,
        trial: unusedTrial,
      }),
    ).toBe("skip");
  });
});
