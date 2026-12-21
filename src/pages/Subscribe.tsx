import { useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  PricingPlan,
  ApiPlan,
  getApiPlanPaidMonths,
  isClassicFamilyPlanId,
  isTwoYearApiPlan,
  OFFER_TWO_YEAR_PLANS,
} from "@/lib/pricing";
import { Check, Gift, Loader2, ExternalLink, LayoutGrid } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import PricingNoticeTooltip from "@/components/PricingNoticeTooltip";
import {
  fetchSubscriptionPlanById,
  fetchSubscriptionPlans,
  createCheckoutSession,
  getSessionToken,
  recordSignupStarted,
  recordTrialCtaEvent,
  CHECKOUT_ERROR_OFFER_INVALID,
  CHECKOUT_ERROR_SESSION_EXPIRED,
} from "@/auth/backend";
import {
  clearFirstYearOfferToken,
  getFirstYearOfferToken,
} from "@/auth/first-year-offer";
import { queuePostHogSignupMethodSelected } from "@/lib/posthog-analytics";
import {
  canStartFreeTrial,
  getSubscriptionCtaLabel,
  hasManageableSubscription,
} from "@/lib/subscription-cta";

const getPlanBillingPeriod = (plan: ApiPlan) =>
  plan.billingPeriod || plan.period;

const isAnnualPlan = (plan: ApiPlan) =>
  !isTwoYearApiPlan(plan) && getPlanBillingPeriod(plan) === "year";

/** Checkout copy spelling out the initial term and how it renews. */
const twoYearCheckoutTermDetail = (plan: ApiPlan) => {
  const paidMonths = getApiPlanPaidMonths(plan);
  return `$${plan.price} today covers ${paidMonths} months, then renews every 2 years.`;
};

const getPlanTier = (plan: ApiPlan) => {
  const id = plan.id.toLowerCase();
  if (
    id.includes("team") ||
    id.includes("business") ||
    id.includes("family_plus") ||
    id.includes("familyplus")
  ) {
    return "team";
  }
  if (isClassicFamilyPlanId(id)) {
    return "family";
  }
  if (id.includes("premium")) return "premium";
  return id.replace(/[-_]?(monthly|month|annual|yearly|year)$/, "");
};

const PLAN_TIER_OPTIONS = [
  { id: "premium", label: "Individual" },
  { id: "family", label: "Family" },
] as const;

const isPurchasablePlan = (plan: ApiPlan): boolean => {
  const tier = getPlanTier(plan);
  return tier === "premium" || tier === "family";
};

const isFamilyPlan = (plan: ApiPlan | PricingPlan | null): boolean => {
  if (!plan) return false;
  if ("id" in plan) {
    return isClassicFamilyPlanId(plan.id);
  }
  return "name" in plan && plan.name === "Family";
};

const getTierLabel = (tier: string) =>
  PLAN_TIER_OPTIONS.find((option) => option.id === tier)?.label ?? tier;

const sortPlansByBillingPeriod = (plans: ApiPlan[]) => {
  const getSortPeriod = (plan: ApiPlan) =>
    isTwoYearApiPlan(plan) ? "2year" : getPlanBillingPeriod(plan);
  const order = { month: 0, year: 1, "2year": 2 };
  return [...plans].sort(
    (a, b) =>
      (order[getSortPeriod(a) as keyof typeof order] ?? 99) -
      (order[getSortPeriod(b) as keyof typeof order] ?? 99),
  );
};

const getPlanOptionLabel = (plan: ApiPlan) => {
  if (isTwoYearApiPlan(plan)) return "2 Years";
  return isAnnualPlan(plan) ? "Annual" : "Monthly";
};

const getPlanOptionPrice = (plan: ApiPlan) => {
  const paidMonths = getApiPlanPaidMonths(plan);
  return paidMonths > 1
    ? `$${(plan.price / paidMonths).toFixed(2)}/mo`
    : `$${plan.price}/mo`;
};

const getPlanOptionMeta = (plan: ApiPlan) => {
  if (isTwoYearApiPlan(plan)) {
    return `$${plan.price} every 2 years`;
  }
  return isAnnualPlan(plan) ? `$${plan.price}/year` : "Billed monthly";
};

const matchesRequestedPlan = (plan: ApiPlan, requestedPlanId: string) => {
  if (plan.id === requestedPlanId) return true;
  if (
    requestedPlanId === "premium_annual" ||
    requestedPlanId === "premium_yearly"
  ) {
    return isAnnualPlan(plan) && plan.id.toLowerCase().includes("premium");
  }
  if (
    requestedPlanId === "premium_2year" ||
    requestedPlanId === "premium_two_year" ||
    requestedPlanId === "premium-2year"
  ) {
    if (OFFER_TWO_YEAR_PLANS) {
      return isTwoYearApiPlan(plan) && plan.id.toLowerCase().includes("premium");
    }
    return isAnnualPlan(plan) && plan.id.toLowerCase().includes("premium");
  }
  if (
    requestedPlanId === "family_2year" ||
    requestedPlanId === "family_two_year" ||
    requestedPlanId === "family-2year" ||
    requestedPlanId === "family-two-year"
  ) {
    if (OFFER_TWO_YEAR_PLANS) {
      return isTwoYearApiPlan(plan) && isClassicFamilyPlanId(plan.id);
    }
    return isAnnualPlan(plan) && isClassicFamilyPlanId(plan.id);
  }
  if (requestedPlanId === "premium_monthly") {
    return (
      !isAnnualPlan(plan) &&
      !isTwoYearApiPlan(plan) &&
      plan.id.toLowerCase().includes("premium")
    );
  }
  return false;
};

/** When 2-year isn't offered, deep-link aliases resolve to the annual catalog id. */
const resolveOfferedSubscribePlanId = (requestedPlanId: string): string => {
  if (OFFER_TWO_YEAR_PLANS) return requestedPlanId;
  const id = requestedPlanId.toLowerCase();
  if (
    id === "premium_2year" ||
    id === "premium_two_year" ||
    id === "premium-2year"
  ) {
    return "premium_yearly";
  }
  if (
    id === "family_2year" ||
    id === "family_two_year" ||
    id === "family-2year" ||
    id === "family-two-year"
  ) {
    return "family_yearly";
  }
  return requestedPlanId;
};

const isOfferedPurchasablePlan = (plan: ApiPlan): boolean => {
  if (!isPurchasablePlan(plan)) return false;
  if (!OFFER_TWO_YEAR_PLANS && isTwoYearApiPlan(plan)) return false;
  return true;
};

interface PlanTierSelectorProps {
  tiers: string[];
  selectedTier: string;
  onSelect: (tier: string) => void;
  className?: string;
}

const PlanTierSelector = ({
  tiers,
  selectedTier,
  onSelect,
  className = "",
}: PlanTierSelectorProps) => {
  if (tiers.length <= 1) return null;

  return (
    <div className={className}>
      <p className="mb-2 text-sm font-medium text-foreground">Plan type</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {tiers.map((tier) => {
          const isSelected = selectedTier === tier;
          return (
            <button
              key={tier}
              type="button"
              onClick={() => onSelect(tier)}
              className={`rounded-lg border px-4 py-3 text-left transition-all ${
                isSelected
                  ? "border-primary bg-primary/10 shadow-glow"
                  : "border-border bg-background hover:border-primary/50"
              }`}
              aria-pressed={isSelected}
            >
              <div className="font-semibold text-foreground">
                {getTierLabel(tier)}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface PlanOptionSelectorProps {
  plans: ApiPlan[];
  selectedPlan: PricingPlan | ApiPlan;
  onSelect: (plan: ApiPlan) => void;
  className?: string;
}

const PlanOptionSelector = ({
  plans,
  selectedPlan,
  onSelect,
  className = "",
}: PlanOptionSelectorProps) => {
  if (plans.length <= 1) return null;

  return (
    <div className={className}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {plans.map((plan) => {
          const isSelected =
            "id" in selectedPlan && selectedPlan.id === plan.id;

          return (
            <button
              key={plan.id}
              type="button"
              onClick={() => onSelect(plan)}
              className={`rounded-lg border p-4 text-left transition-all ${
                isSelected
                  ? "border-primary bg-primary/10 shadow-glow"
                  : "border-border bg-background hover:border-primary/50"
              }`}
              aria-pressed={isSelected}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-foreground">
                    {getPlanOptionLabel(plan)}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {getPlanOptionMeta(plan)}
                  </div>
                </div>
                {isSelected && <Check className="h-5 w-5 text-primary" />}
              </div>
              <div className="mt-3 text-2xl font-bold text-foreground">
                {getPlanOptionPrice(plan)}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

const Subscribe = () => {
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<
    PricingPlan | ApiPlan | null
  >(null);
  const [planOptions, setPlanOptions] = useState<ApiPlan[]>([]);
  const [allPlans, setAllPlans] = useState<ApiPlan[]>([]);
  const [selectedTier, setSelectedTier] = useState("premium");
  const [planLoading, setPlanLoading] = useState(true);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();

  const {
    user,
    loading,
    isAuthenticating,
    signIn,
    logout,
    subscription,
    trial,
    refreshSubscription,
  } = useAuth();
  const [sessionInvalidHandled, setSessionInvalidHandled] = useState(false);
  const [initialStatusChecked, setInitialStatusChecked] = useState(false);
  const [statusRefreshing, setStatusRefreshing] = useState(false);
  const subscriptionCtaLabel = getSubscriptionCtaLabel(
    user,
    subscription,
    trial,
  );
  const hasTrialHistory = Boolean(trial?.active || trial?.endsAt);
  const startsWithFreeTrial = canStartFreeTrial(user, subscription, trial);
  const subscribePageTitle = startsWithFreeTrial
    ? "Start Free VPN Trial"
    : hasTrialHistory && !subscription
      ? "Subscribe to Keen VPN"
      : "Re-subscribe to Keen VPN";
  const isManageableSubscription = hasManageableSubscription(subscription);

  // True while we are waiting for the first confirmed-fresh subscription status.
  // Guards the redirect effect so a stale "active" value in AuthContext state
  // (e.g. from a previous navigation within the SPA) can never trigger a premature
  // redirect before we have verified the current state from the backend.
  const initialStatusLoading = Boolean(user) && !initialStatusChecked;
  const subscriptionLoading =
    loading || isAuthenticating || statusRefreshing || initialStatusLoading;

  useEffect(() => {
    if (loading || !user || initialStatusChecked) return;
    if (!getSessionToken()) {
      setInitialStatusChecked(true);
      return;
    }

    // We need an explicit refresh here even though AuthContext fires a
    // fire-and-forget fetchSubscriptionFromBackend after verifySessionToken.
    // That background refresh only runs on page load — when the user navigates
    // to /subscribe within the SPA, AuthContext's loading is already false and
    // no new refresh is triggered, leaving subscription state potentially stale.
    let cancelled = false;
    const refreshStatus = async () => {
      setStatusRefreshing(true);
      try {
        await refreshSubscription();
      } finally {
        if (!cancelled) {
          setStatusRefreshing(false);
          setInitialStatusChecked(true);
        }
      }
    };

    void refreshStatus();

    return () => {
      cancelled = true;
    };
  }, [user, loading, initialStatusChecked, refreshSubscription]);

  // If user already has manageable access, don't show subscribe UI.
  // Guard on both initialStatusLoading and statusRefreshing so we never
  // redirect based on state that hasn't been confirmed fresh yet.
  useEffect(() => {
    if (loading || initialStatusLoading || statusRefreshing) return;
    if (user && isManageableSubscription) {
      navigate("/account", { replace: true });
    }
  }, [
    user,
    isManageableSubscription,
    loading,
    initialStatusLoading,
    statusRefreshing,
    navigate,
  ]);

  // Prefer planId (Pricing CTAs); also accept plan for documented deep links.
  const planIdParam =
    searchParams.get("planId")?.trim() ||
    searchParams.get("plan")?.trim() ||
    null;

  // Single place for "session expired" flow: show one toast and attempt logout without rethrowing,
  // so the outer catch never runs and we avoid double toasts.
  const handleSessionExpiredAndLogout = useCallback(async (): Promise<void> => {
    toast({
      title: "Session expired",
      description: "Please sign in again to continue to checkout.",
      variant: "destructive",
    });
    try {
      await logout();
    } catch {
      toast({
        title: "Sign out failed",
        description: "Please try again or refresh the page.",
        variant: "destructive",
      });
    }
  }, [toast, logout]);

  // If user is signed in (Firebase) but has no backend session token, sign them out
  // so the sign-in card is shown and they can re-authenticate to get a fresh session.
  // Skip while sign-in is in progress (isAuthenticating). After redirect (Apple/Google),
  // the backend call (apple/signin or login) can take several seconds (e.g. Apple key fetch),
  // so we wait long enough before treating "no token" as expired to avoid logging out mid-sign-in.
  // Also skip when we have subscription: we just got a valid session (login/verify), so token
  // may not be visible yet due to timing; never log out in that case.
  const SESSION_EXPIRED_CHECK_DELAY_MS = 10_000;
  useEffect(() => {
    if (
      loading ||
      isAuthenticating ||
      !user ||
      sessionInvalidHandled ||
      subscription
    )
      return;
    if (!getSessionToken()) {
      const timeoutId = window.setTimeout(() => {
        if (!getSessionToken() && !subscription) {
          const runLogout = async () => {
            await handleSessionExpiredAndLogout();
            setSessionInvalidHandled(true);
          };
          runLogout();
        }
      }, SESSION_EXPIRED_CHECK_DELAY_MS);
      return () => clearTimeout(timeoutId);
    }
  }, [
    user,
    loading,
    isAuthenticating,
    sessionInvalidHandled,
    subscription,
    handleSessionExpiredAndLogout,
  ]);

  // Reset so we can run the invalid-session flow again if they later end up without a token.
  useEffect(() => {
    if (user && getSessionToken()) {
      setSessionInvalidHandled(false);
    }
  }, [user]);

  const availableTiers = PLAN_TIER_OPTIONS.map((option) => option.id).filter(
    (tier) => allPlans.some((plan) => getPlanTier(plan) === tier),
  );

  const applyTierSelection = useCallback(
    (tier: string, plans: ApiPlan[], preferredPlanId?: string | null) => {
      const options = sortPlansByBillingPeriod(
        plans.filter((plan) => getPlanTier(plan) === tier),
      );
      const requestedPlan = preferredPlanId
        ? options.find((plan) => matchesRequestedPlan(plan, preferredPlanId))
        : null;
      const defaultPlan =
        requestedPlan ||
        options.find((plan) => getPlanBillingPeriod(plan) === "month") ||
        options[0] ||
        null;

      setSelectedTier(tier);
      setPlanOptions(options);
      setSelectedPlan(defaultPlan);
    },
    [],
  );

  const handleTierChange = (tier: string) => {
    applyTierSelection(tier, allPlans);
  };

  // Fetch available subscription plans. The subscribe page should show both
  // monthly and annual options, while still respecting a planId from /pricing.
  useEffect(() => {
    const loadPlans = async () => {
      try {
        setPlanLoading(true);
        setPlanOptions([]);

        const response = await fetchSubscriptionPlans();

        if (response.success && response.plans && response.plans.length > 0) {
          const purchasablePlans = response.plans.filter(isOfferedPurchasablePlan);
          setAllPlans(purchasablePlans);

          const requestedReturnedPlan = planIdParam
            ? purchasablePlans.find((plan) =>
                matchesRequestedPlan(plan, planIdParam),
              )
            : null;
          const tierOrder = ["premium", "family"];
          const initialTier = requestedReturnedPlan
            ? getPlanTier(requestedReturnedPlan)
            : (tierOrder.find((tier) =>
                purchasablePlans.some((plan) => getPlanTier(plan) === tier),
              ) ?? "premium");

          applyTierSelection(
            initialTier,
            purchasablePlans,
            planIdParam,
          );
        } else {
          console.error("Failed to load plan:", response.error);
          if (planIdParam) {
            const lookupPlanId = resolveOfferedSubscribePlanId(planIdParam);
            const planResponse = await fetchSubscriptionPlanById(lookupPlanId);
            const fallbackPlan =
              planResponse.success && planResponse.plan
                ? (planResponse.plan as unknown as ApiPlan)
                : null;
            setSelectedPlan(
              fallbackPlan && isOfferedPurchasablePlan(fallbackPlan)
                ? fallbackPlan
                : null,
            );
          } else {
            setSelectedPlan(null);
          }
        }
      } catch (err) {
        console.error("Failed to load plan:", err);
        setSelectedPlan(null);
      } finally {
        setPlanLoading(false);
      }
    };

    loadPlans();
  }, [planIdParam, applyTierSelection]);

  const handleSignIn = async () => {
    await recordSignupStarted();
    queuePostHogSignupMethodSelected("google");
    const result = await signIn();
    if (result.success && result.shouldRedirect) {
      navigate(result.shouldRedirect);
    }
  };

  const handleSubscribe = async () => {
    if (!user) {
      toast({
        title: "Authentication required",
        description: "Please sign in to subscribe",
        variant: "destructive",
      });
      return;
    }

    if (!selectedPlan) {
      toast({
        title: "No plan selected",
        description: "Please select a plan to subscribe",
        variant: "destructive",
      });
      return;
    }

    // Check if user already has subscription access that should be managed.
    if (isManageableSubscription) {
      toast({
        title: "Already subscribed",
        description: "You already have a subscription to manage",
      });
      navigate("/account");
      return;
    }

    try {
      setCheckoutLoading(true);

      // Determine plan ID based on plan type
      const planId =
        "id" in selectedPlan
          ? selectedPlan.id
          : selectedPlan.monthlyId || selectedPlan.annualId;

      if (!planId) {
        throw new Error("Plan ID is required");
      }

      const sessionToken = getSessionToken();

      if (!sessionToken) {
        await handleSessionExpiredAndLogout();
        setCheckoutLoading(false);
        return;
      }

      const aswebSuffix =
        sessionStorage.getItem("asweb_session") === "1" ? "&asweb=1" : "";
      const familyCheckout = isFamilyPlan(selectedPlan);
      const successUrl = familyCheckout
        ? `${window.location.origin}/dashboard?session_id={CHECKOUT_SESSION_ID}&family=activated${aswebSuffix}`
        : `${window.location.origin}/dashboard?session_id={CHECKOUT_SESSION_ID}${aswebSuffix}`;
      const cancelUrl = `${window.location.origin}/pricing`;

      const offerToken = getFirstYearOfferToken() ?? undefined;
      const result = await createCheckoutSession(
        sessionToken,
        planId,
        successUrl,
        cancelUrl,
        undefined,
        offerToken,
      );
      if (!result.success) {
        if (result.errorCode === CHECKOUT_ERROR_SESSION_EXPIRED) {
          await handleSessionExpiredAndLogout();
          setCheckoutLoading(false);
          return;
        }
        if (
          offerToken &&
          (result.errorCode === CHECKOUT_ERROR_OFFER_INVALID ||
            /offer/i.test(result.error))
        ) {
          clearFirstYearOfferToken();
          throw new Error(
            "This offer could not be applied. Subscribe again to continue at the regular price.",
          );
        }
        throw new Error(result.error || "Failed to create checkout session");
      }

      if (result.url) {
        // Count click only when checkout actually starts; await so PostHog
        // fires before this page unloads on redirect.
        if (startsWithFreeTrial) {
          await recordTrialCtaEvent({
            eventName: "trial_cta_clicked",
            userId: user.id,
            sourcePage: "/subscribe",
            cta: "start_free_trial",
          });
        }
        window.location.href = result.url;
      } else {
        throw new Error("No checkout URL received");
      }
    } catch (error) {
      console.error("Checkout error:", error);
      toast({
        title: "Checkout failed",
        description:
          error instanceof Error ? error.message : "Please try again",
        variant: "destructive",
      });
      setCheckoutLoading(false);
    }
  };

  // Create plan display object from selectedPlan
  const planDisplay = selectedPlan
    ? {
        name: selectedPlan.name || "KeenVPN Premium",
        price:
          "period" in selectedPlan
            ? isTwoYearApiPlan(selectedPlan)
              ? `$${(selectedPlan.price / getApiPlanPaidMonths(selectedPlan)).toFixed(2)}`
              : isAnnualPlan(selectedPlan)
                ? `$${(selectedPlan.price / 12).toFixed(2)}`
                : `$${selectedPlan.price}`
            : selectedPlan.monthlyPriceDisplay,
        period:
          "period" in selectedPlan
            ? isTwoYearApiPlan(selectedPlan)
              ? "/month, billed every 2 years"
              : isAnnualPlan(selectedPlan)
                ? "/month, billed annually"
                : "/month"
            : "/month", // Default
        termDetail:
          "period" in selectedPlan && isTwoYearApiPlan(selectedPlan)
            ? twoYearCheckoutTermDetail(selectedPlan)
            : null,
        description:
          selectedPlan.description ||
          `${selectedPlan.name} - Complete VPN protection`,
        features:
          selectedPlan.features
            ?.filter((f) => f.included)
            ?.map((f) => f.name) || [],
      }
    : null;

  if (loading || planLoading || initialStatusLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="ml-2 text-muted-foreground">
          {loading
            ? "Loading..."
            : initialStatusLoading
              ? "Checking subscription status..."
              : "Loading plans..."}
        </span>
      </div>
    );
  }

  if (!selectedPlan || !planDisplay) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <p className="text-muted-foreground mb-4">No plan selected</p>
          <Button onClick={() => navigate("/pricing")}>Back to Pricing</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 py-20 bg-gradient-hero">
        <div className="container mx-auto px-4 max-w-2xl">
          <div className="text-center mb-8">
            <h1 className="text-4xl md:text-5xl font-bold text-foreground mb-4">
              {subscribePageTitle}
            </h1>
            <div className="inline-flex items-center gap-2 bg-primary/10 border border-primary/20 rounded-full px-4 py-2 mt-2">
              <Gift className="h-4 w-4 text-primary" />
              <span className="text-sm text-primary font-medium">
                Every membership includes access to exclusive rewards and
                discounts
              </span>
            </div>
          </div>

          {!user ? (
            <Card className="border-accent/50 shadow-glow">
              <CardHeader>
                <CardTitle>Sign In to Continue</CardTitle>
                <CardDescription>
                  You need to sign in before subscribing to KeenVPN
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <PlanTierSelector
                    tiers={availableTiers}
                    selectedTier={selectedTier}
                    onSelect={handleTierChange}
                  />
                  <PlanOptionSelector
                    plans={planOptions}
                    selectedPlan={selectedPlan}
                    onSelect={setSelectedPlan}
                    className="pb-3"
                  />

                  <Button
                    onClick={handleSignIn}
                    disabled={loading}
                    className="w-full bg-primary text-primary-foreground hover:bg-primary/90 shadow-lg"
                    size="lg"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Signing in...
                      </>
                    ) : (
                      "Sign in with Google"
                    )}
                  </Button>

                  <Button
                    onClick={() => navigate("/pricing")}
                    variant="outline"
                    className="w-full"
                  >
                    <LayoutGrid className="mr-2 h-4 w-4" />
                    View All Plans
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="border-accent/50 shadow-glow">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-2xl">
                      {planDisplay.name}
                    </CardTitle>
                    <CardDescription className="mt-2">
                      {planDisplay.description}
                    </CardDescription>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-4xl font-bold text-foreground">
                    {planDisplay.price}
                  </span>
                  <span className="text-muted-foreground">
                    {planDisplay.period}
                  </span>
                  <PricingNoticeTooltip />
                </div>
                {planDisplay.termDetail && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {planDisplay.termDetail}
                  </p>
                )}
              </CardHeader>
              <CardContent>
                <PlanTierSelector
                  tiers={availableTiers}
                  selectedTier={selectedTier}
                  onSelect={handleTierChange}
                  className="mb-6"
                />
                <PlanOptionSelector
                  plans={planOptions}
                  selectedPlan={selectedPlan}
                  onSelect={setSelectedPlan}
                  className="mb-6"
                />

                {isFamilyPlan(selectedPlan) ? (
                  <div className="mb-6 space-y-2 rounded-lg border border-border/80 bg-muted/30 p-4">
                    <p className="text-sm font-medium text-foreground">
                      Share with up to 5 people total
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {startsWithFreeTrial
                        ? "After checkout, invite friends or family by email. Each accepted invite adds one Individual seat (you + up to 4 others); seat billing follows your trial and renewal."
                        : "After checkout, invite friends or family by email. You are billed one more Individual seat when they accept (you + up to 4 others)."}
                    </p>
                  </div>
                ) : null}

                <div className="mb-6 p-4 bg-accent/10 rounded-lg border border-accent/20">
                  <p className="text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      Signed in as:
                    </span>{" "}
                    {user.email}
                  </p>
                </div>

                <ul className="space-y-3 mb-8">
                  {planDisplay.features.map((feature, index) => (
                    <li key={index} className="flex items-start space-x-3">
                      <div className="p-1 bg-primary/20 rounded-full mt-0.5">
                        <Check className="h-4 w-4 text-primary flex-shrink-0" />
                      </div>
                      <span className="text-muted-foreground">{feature}</span>
                    </li>
                  ))}
                </ul>

                <div className="space-y-3">
                  <Button
                    onClick={handleSubscribe}
                    disabled={checkoutLoading || subscriptionLoading}
                    className="w-full bg-gradient-primary text-primary-foreground hover:opacity-90 shadow-glow"
                    size="lg"
                  >
                    {checkoutLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Redirecting to checkout...
                      </>
                    ) : subscriptionLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Checking subscription status...
                      </>
                    ) : (
                      subscriptionCtaLabel
                    )}
                  </Button>

                  <div className="grid grid-cols-2 gap-3">
                    <Button
                      onClick={() => navigate("/pricing")}
                      variant="outline"
                      className="w-full"
                    >
                      <LayoutGrid className="mr-2 h-4 w-4" />
                      View All Plans
                    </Button>

                    <Button
                      onClick={() => navigate("/account")}
                      variant="outline"
                      className="w-full"
                    >
                      <ExternalLink className="mr-2 h-4 w-4" />
                      Manage Account
                    </Button>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground text-center mt-4">
                  You will be redirected to Stripe's secure checkout page
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default Subscribe;
