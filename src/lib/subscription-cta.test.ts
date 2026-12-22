import { describe, expect, it } from "vitest";
import type { SubscriptionData, TrialData } from "@/auth/types";
import {
  canStartFreeTrial,
  canSwitchStripeToTwoYear,
  canUpgradeStripeToAnnual,
  canUpgradeToBusinessPlan,
  getDashboardNavbarPlanLabel,
  getDashboardNavbarPlanLabelWhenReady,
  getNewUserHomeStep1Copy,
  getDashboardPlanCardLabel,
  isEligibleToUpgradeToBusinessPlan,
  hasScheduledAnnualBilling,
  hasScheduledTwoYearBilling,
  isTwoYearSubscription,
  resolveMembershipPlanTier,
  resolveSubscriptionBillingPeriod,
} from "@/lib/subscription-cta";

function stripeSub(
  overrides: Partial<SubscriptionData> = {},
): SubscriptionData {
  return {
    status: "active",
    endDate: "2027-01-01T00:00:00.000Z",
    canManageBilling: true,
    subscriptionType: "stripe",
    cancelAtPeriodEnd: false,
    ...overrides,
  };
}

describe("membership plan tier helpers", () => {
  it("resolves tiers from plan name or id", () => {
    expect(
      resolveMembershipPlanTier(
        stripeSub({ plan: "Premium VPN - Monthly", planId: "premium_monthly" }),
      ),
    ).toBe("individual");
    expect(
      resolveMembershipPlanTier(
        stripeSub({
          plan: "KeenVPN Family - Annual",
          planId: "family_yearly",
        }),
      ),
    ).toBe("family");
    expect(
      resolveMembershipPlanTier(
        stripeSub({
          plan: "KeenVPN Business - Monthly",
          planId: "team_monthly",
        }),
      ),
    ).toBe("business");
  });

  it("allows Business upgrades for eligible owners", () => {
    const individual = stripeSub({
      plan: "Premium VPN - Monthly",
      planId: "premium_monthly",
    });
    const family = stripeSub({
      plan: "KeenVPN Family - Monthly",
      planId: "family_monthly",
    });
    const business = stripeSub({
      plan: "KeenVPN Business - Monthly",
      planId: "team_monthly",
    });
    const apple = stripeSub({
      plan: "Premium VPN - Annual",
      planId: "premium_yearly",
      subscriptionType: "apple_iap",
    });
    const google = stripeSub({
      plan: "Premium VPN - Monthly",
      planId: "premium_monthly",
      subscriptionType: "google_play",
    });

    expect(canUpgradeToBusinessPlan(individual)).toBe(true);
    expect(canUpgradeToBusinessPlan(family)).toBe(true);
    expect(canUpgradeToBusinessPlan(apple)).toBe(true);
    expect(canUpgradeToBusinessPlan(google)).toBe(false);
    expect(canUpgradeToBusinessPlan(business)).toBe(false);
  });

  it("detects Business upgrade eligibility independent of the pause flag", () => {
    const individual = stripeSub({
      plan: "Premium VPN - Monthly",
      planId: "premium_monthly",
    });
    const family = stripeSub({
      plan: "KeenVPN Family - Monthly",
      planId: "family_monthly",
    });
    const business = stripeSub({
      plan: "KeenVPN Business - Monthly",
      planId: "team_monthly",
    });
    const apple = stripeSub({
      plan: "Premium VPN - Annual",
      planId: "premium_yearly",
      subscriptionType: "apple_iap",
    });
    const cancelling = stripeSub({
      plan: "Premium VPN - Monthly",
      planId: "premium_monthly",
      cancelAtPeriodEnd: true,
    });
    const memberOnly = stripeSub({
      plan: "Premium VPN - Monthly",
      planId: "premium_monthly",
      canManageBilling: false,
    });

    expect(isEligibleToUpgradeToBusinessPlan(individual)).toBe(true);
    expect(isEligibleToUpgradeToBusinessPlan(family)).toBe(true);
    expect(isEligibleToUpgradeToBusinessPlan(apple)).toBe(true);
    expect(isEligibleToUpgradeToBusinessPlan(business)).toBe(false);
    expect(isEligibleToUpgradeToBusinessPlan(cancelling)).toBe(false);
    expect(isEligibleToUpgradeToBusinessPlan(memberOnly)).toBe(false);
  });

  it("uses the backend billing period before legacy plan-name fallbacks", () => {
    expect(
      resolveSubscriptionBillingPeriod(
        stripeSub({
          billingPeriod: "year",
          plan: "Premium VPN",
          planId: "premium",
        }),
      ),
    ).toBe("year");
    expect(
      resolveSubscriptionBillingPeriod(
        stripeSub({
          billingPeriod: "month",
          plan: "Premium VPN - Annual",
          planId: "premium_yearly",
        }),
      ),
    ).toBe("month");
    expect(
      resolveSubscriptionBillingPeriod(
        stripeSub({
          plan: "Premium VPN - Annual",
          planId: null,
        }),
      ),
    ).toBe("year");
  });

  it("resolves the 2-year term and offers the switch to shorter-term subscribers", () => {
    const twoYear = stripeSub({
      billingPeriod: "2year",
      plan: "Premium VPN - 2 Years",
      planId: "premium_2year",
    });
    const annual = stripeSub({
      billingPeriod: "year",
      plan: "Premium VPN - Annual",
      planId: "premium_yearly",
    });

    expect(resolveSubscriptionBillingPeriod(twoYear)).toBe("2year");
    expect(isTwoYearSubscription(twoYear)).toBe(true);
    // Annual/monthly stay unchanged: no 2-year false positive on "yearly".
    expect(resolveSubscriptionBillingPeriod(annual)).toBe("year");
    expect(isTwoYearSubscription(annual)).toBe(false);
    expect(
      resolveSubscriptionBillingPeriod(
        stripeSub({
          billingPeriod: "month",
          plan: "Legacy Premium 2 Year",
          planId: "legacy_2year",
        }),
      ),
    ).toBe("month");

    expect(canSwitchStripeToTwoYear(annual)).toBe(true);
    expect(
      canSwitchStripeToTwoYear(
        stripeSub({
          ...annual,
          scheduledPlanChange: {
            from: "year",
            to: "2year",
            planId: "premium_2year",
            planName: "Premium VPN - 2 Years",
            effectiveAt: "2027-08-27T00:00:00.000Z",
          },
        }),
      ),
    ).toBe(false);
    expect(
      canSwitchStripeToTwoYear(stripeSub({ billingPeriod: "month" })),
    ).toBe(true);
    expect(
      canSwitchStripeToTwoYear(
        stripeSub({
          billingPeriod: "month",
          plan: "KeenVPN Family - Monthly",
          planId: "family_monthly",
        }),
      ),
    ).toBe(true);
    // Already on the 2-year term, or leaving at period end.
    expect(canSwitchStripeToTwoYear(twoYear)).toBe(false);
    expect(
      canSwitchStripeToTwoYear(
        stripeSub({ billingPeriod: "year", cancelAtPeriodEnd: true }),
      ),
    ).toBe(false);
    expect(
      canSwitchStripeToTwoYear(
        stripeSub({ billingPeriod: "year", subscriptionType: "apple_iap" }),
      ),
    ).toBe(false);
    expect(
      canSwitchStripeToTwoYear(
        stripeSub({
          billingPeriod: "year",
          plan: "KeenVPN Business - Annual",
          planId: "team_yearly",
        }),
      ),
    ).toBe(false);
  });

  it("hides annual upgrade CTA when annual billing is already scheduled", () => {
    const scheduled = stripeSub({
      plan: "KeenVPN Business - Monthly",
      planId: "team_monthly",
      billingPeriod: "month",
      status: "trialing",
      scheduledBillingInterval: {
        from: "month",
        to: "year",
        effectiveAt: "2026-08-27T00:00:00.000Z",
      },
    });

    expect(hasScheduledAnnualBilling(scheduled)).toBe(true);
    expect(canUpgradeStripeToAnnual(scheduled)).toBe(false);
  });

  it("still hides annual upgrade CTA when scheduled effectiveAt is empty", () => {
    const scheduled = stripeSub({
      plan: "KeenVPN Business - Monthly",
      planId: "team_monthly",
      billingPeriod: "month",
      status: "active",
      scheduledBillingInterval: {
        from: "month",
        to: "year",
        effectiveAt: "",
      },
    });

    expect(hasScheduledAnnualBilling(scheduled)).toBe(true);
    expect(canUpgradeStripeToAnnual(scheduled)).toBe(false);
  });

  it("recognizes a scheduled Business 2-year billing interval", () => {
    const scheduled = stripeSub({
      plan: "KeenVPN Business - Annual",
      planId: "team_yearly",
      billingPeriod: "year",
      scheduledBillingInterval: {
        from: "year",
        to: "2year",
        effectiveAt: "2027-08-27T00:00:00.000Z",
      },
    });

    expect(hasScheduledTwoYearBilling(scheduled)).toBe(true);
  });
});

describe("dashboard free-trial labels", () => {
  const user = { uid: "user_1" };
  const unusedTrial: TrialData = {
    active: false,
    endsAt: null,
    daysRemaining: null,
  };
  const exhaustedTrial: TrialData = {
    active: false,
    endsAt: "2026-01-01T00:00:00.000Z",
    daysRemaining: 0,
  };

  it("offers a free trial only before any trial or subscription", () => {
    expect(canStartFreeTrial(user, null, unusedTrial)).toBe(true);
    expect(canStartFreeTrial(user, stripeSub(), unusedTrial)).toBe(false);
    expect(canStartFreeTrial(user, null, exhaustedTrial)).toBe(false);
  });

  it("labels the navbar from trial and plan state", () => {
    expect(getDashboardNavbarPlanLabel(user, null, unusedTrial)).toBe(
      "Start free trial",
    );
    expect(getDashboardNavbarPlanLabel(user, stripeSub(), unusedTrial)).toBe(
      "Upgrade plan",
    );
    expect(
      getDashboardNavbarPlanLabel(user, null, {
        active: true,
        endsAt: "2026-12-29T00:00:00.000Z",
        daysRemaining: 7,
      }),
    ).toBe("Upgrade plan");
    expect(getDashboardNavbarPlanLabel(user, null, exhaustedTrial)).toBe(
      "Upgrade Plan",
    );
    expect(getDashboardNavbarPlanLabelWhenReady(user, null, unusedTrial, "loading")).toBe(
      "Upgrade plan",
    );
    expect(
      getDashboardNavbarPlanLabelWhenReady(user, stripeSub(), unusedTrial, "loading"),
    ).toBe("Upgrade plan");
    expect(
      getDashboardNavbarPlanLabelWhenReady(
        user,
        null,
        {
          active: true,
          endsAt: "2026-12-29T00:00:00.000Z",
          daysRemaining: 7,
        },
        "error",
      ),
    ).toBe("Upgrade plan");
    expect(
      getDashboardNavbarPlanLabelWhenReady(user, null, exhaustedTrial, "loading"),
    ).toBe("Upgrade Plan");
    expect(
      getDashboardNavbarPlanLabelWhenReady(user, null, unusedTrial, "ready"),
    ).toBe("Start free trial");
  });

  it("labels the new-user home step for trial states", () => {
    const user = { uid: "user_1" };
    const unusedTrial: TrialData = {
      active: false,
      endsAt: null,
      daysRemaining: null,
    };
    const activeTrial: TrialData = {
      active: true,
      endsAt: "2026-12-29T00:00:00.000Z",
      daysRemaining: 7,
    };
    const exhaustedTrial: TrialData = {
      active: false,
      endsAt: "2026-01-01T00:00:00.000Z",
      daysRemaining: 0,
    };

    expect(getNewUserHomeStep1Copy(user, null, unusedTrial, "ready").button).toBe(
      "Start free trial",
    );
    expect(getNewUserHomeStep1Copy(user, null, activeTrial, "ready").button).toBe(
      "Upgrade plan",
    );
    expect(
      getNewUserHomeStep1Copy(user, null, exhaustedTrial, "ready").button,
    ).toBe("Upgrade Plan");
  });

  it("keeps home step copy aligned with navbar until entitlements settle", () => {
    const user = { uid: "user_1" };
    const unusedTrial: TrialData = {
      active: false,
      endsAt: null,
      daysRemaining: null,
    };
    const activeTrial: TrialData = {
      active: true,
      endsAt: "2026-12-29T00:00:00.000Z",
      daysRemaining: 7,
    };
    const exhaustedTrial: TrialData = {
      active: false,
      endsAt: "2026-01-01T00:00:00.000Z",
      daysRemaining: 0,
    };

    expect(
      getNewUserHomeStep1Copy(user, null, unusedTrial, "loading").button,
    ).toBe("Upgrade plan");
    expect(
      getNewUserHomeStep1Copy(user, stripeSub(), unusedTrial, "idle").button,
    ).toBe("Upgrade plan");
    expect(
      getNewUserHomeStep1Copy(user, null, activeTrial, "error").button,
    ).toBe("Upgrade plan");
    expect(
      getNewUserHomeStep1Copy(user, null, exhaustedTrial, "loading").button,
    ).toBe("Upgrade Plan");
    expect(
      getNewUserHomeStep1Copy(user, null, unusedTrial, "loading").button,
    ).not.toBe("Start free trial");
  });

  it("labels plan cards for trial, current plan, and exhausted trial", () => {
    expect(
      getDashboardPlanCardLabel({
        isCurrentPlan: false,
        canOpenStripePortal: false,
        offerFreeTrial: true,
        cta: "Choose monthly",
      }),
    ).toBe("Start free trial");
    expect(
      getDashboardPlanCardLabel({
        isCurrentPlan: true,
        canOpenStripePortal: true,
        offerFreeTrial: false,
        cta: "Choose monthly",
      }),
    ).toBe("Manage Billing");
    expect(
      getDashboardPlanCardLabel({
        isCurrentPlan: false,
        canOpenStripePortal: false,
        offerFreeTrial: false,
        cta: "Choose 1-year",
      }),
    ).toBe("Choose 1-year");
    expect(
      getDashboardPlanCardLabel({
        isCurrentPlan: false,
        canOpenStripePortal: false,
        offerFreeTrial: false,
        cta: "Choose Business monthly",
      }),
    ).toBe("Choose Business monthly");
    expect(
      getDashboardPlanCardLabel({
        isCurrentPlan: false,
        canOpenStripePortal: false,
        offerFreeTrial: false,
        cta: "Choose Business annual",
      }),
    ).toBe("Choose Business annual");
  });
});
