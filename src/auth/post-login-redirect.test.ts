import { describe, expect, it } from "vitest";
import { peekClassActionAttribution } from "@/lib/class-action-attribution";
import {
  buildSignInUrl,
  buildSignInUrlForCurrentLocation,
  claimPostLoginNavigation,
  consumePostLoginRedirect,
  capturePostLoginRedirectFromSearch,
  resetPostLoginNavigationClaim,
  restorePostLoginStateAfterPageShow,
  sanitizePostLoginRedirect,
} from "./post-login-redirect";

describe("sanitizePostLoginRedirect", () => {
  it("allows internal paths", () => {
    expect(sanitizePostLoginRedirect("/perks")).toBe("/perks");
    expect(sanitizePostLoginRedirect("/account?tab=billing")).toBe(
      "/account?tab=billing",
    );
  });

  it("blocks external and auth-loop targets", () => {
    expect(sanitizePostLoginRedirect("https://evil.com/perks")).toBeNull();
    expect(sanitizePostLoginRedirect("//evil.com/perks")).toBeNull();
    expect(sanitizePostLoginRedirect("/signin")).toBeNull();
    expect(sanitizePostLoginRedirect("/auth/magic")).toBeNull();
  });
});

function createStorage() {
  const values = new Map<string, string>();
  return {
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    removeItem(key: string) {
      values.delete(key);
    },
  };
}

describe("claimPostLoginNavigation", () => {
  it("lets the first sign-in completion keep the return URL", () => {
    resetPostLoginNavigationClaim();
    expect(claimPostLoginNavigation()).toBe(true);
    expect(claimPostLoginNavigation()).toBe(false);
    resetPostLoginNavigationClaim();
    expect(claimPostLoginNavigation()).toBe(true);
  });

  it("allows another redirect after the sign-in page is restored from cache", () => {
    resetPostLoginNavigationClaim();
    expect(claimPostLoginNavigation()).toBe(true);

    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));

    expect(claimPostLoginNavigation()).toBe(true);
  });

  it("reads the return URL from the sign-in address again after cache restore", () => {
    const storage = createStorage();
    const search = "?redirect=%2Femail%2Fpreferences%3Fintent%3Dunsubscribe";
    capturePostLoginRedirectFromSearch(search, storage);
    expect(consumePostLoginRedirect(storage)).toBe(
      "/email/preferences?intent=unsubscribe",
    );
    resetPostLoginNavigationClaim();
    expect(claimPostLoginNavigation()).toBe(true);

    restorePostLoginStateAfterPageShow(
      { persisted: true },
      { pathname: "/signin", search },
      storage,
    );

    expect(claimPostLoginNavigation()).toBe(true);
    expect(consumePostLoginRedirect(storage)).toBe(
      "/email/preferences?intent=unsubscribe",
    );
  });

  it("leaves class-action attribution alone when the sign-in page is restored", () => {
    const storage = createStorage();
    const capturedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    storage.setItem(
      "keenvpn_class_action_attribution",
      JSON.stringify({
        path: "/class-actions/disney",
        slug: "disney",
        capturedAt,
      }),
    );
    const before = peekClassActionAttribution(storage);

    restorePostLoginStateAfterPageShow(
      { persisted: true },
      {
        pathname: "/signin",
        search: "?redirect=%2Fclass-actions%2Fdisney",
      },
      storage,
    );

    expect(peekClassActionAttribution(storage)).toEqual(before);
    expect(consumePostLoginRedirect(storage)).toBe("/class-actions/disney");
  });
});

describe("post-login redirect storage", () => {
  it("captures and consumes a redirect from sign-in query params", () => {
    const storage = createStorage();

    capturePostLoginRedirectFromSearch("?redirect=%2Fperks", storage);
    expect(consumePostLoginRedirect(storage)).toBe("/perks");
    expect(consumePostLoginRedirect(storage)).toBeNull();
  });

  it("clears stale redirect when sign-in has no redirect param", () => {
    const storage = createStorage();
    storage.setItem("keenvpn_post_login_redirect", "/perks");

    capturePostLoginRedirectFromSearch("", storage);

    expect(storage.getItem("keenvpn_post_login_redirect")).toBeNull();
  });

  it("keeps stored redirect during oauth round-trips without query params", () => {
    const storage = createStorage();
    storage.setItem("keenvpn_post_login_redirect", "/perks");
    storage.setItem("auth_redirect_pending", "true");

    capturePostLoginRedirectFromSearch("", storage);

    expect(storage.getItem("keenvpn_post_login_redirect")).toBe("/perks");
  });

  it("clears redirect when query param is invalid", () => {
    const storage = createStorage();
    storage.setItem("keenvpn_post_login_redirect", "/perks");

    capturePostLoginRedirectFromSearch(
      "?redirect=https%3A%2F%2Fevil.com",
      storage,
    );

    expect(storage.getItem("keenvpn_post_login_redirect")).toBeNull();
  });

  it("also stores class-action attribution for signup funnel", () => {
    const storage = createStorage();
    capturePostLoginRedirectFromSearch(
      "?redirect=%2Fclass-actions%2Fdisney",
      storage,
    );
    expect(storage.getItem("keenvpn_post_login_redirect")).toBe(
      "/class-actions/disney",
    );
    const raw = storage.getItem("keenvpn_class_action_attribution");
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw as string)).toMatchObject({
      path: "/class-actions/disney",
      slug: "disney",
    });
  });
});

describe("buildSignInUrl", () => {
  it("includes redirect and asweb params when valid", () => {
    expect(buildSignInUrl({ redirect: "/perks", asweb: true })).toBe(
      "/signin?asweb=1&redirect=%2Fperks",
    );
  });

  it("builds a sign-in URL that returns to the current page", () => {
    expect(
      buildSignInUrlForCurrentLocation({
        pathname: "/account/membership-sharing/accept",
        search: "?inviteId=invite-1",
        hash: "#team",
      }),
    ).toBe(
      "/signin?redirect=%2Faccount%2Fmembership-sharing%2Faccept%3FinviteId%3Dinvite-1%23team",
    );
  });
});
