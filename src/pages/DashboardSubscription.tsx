import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Calendar,
  Check,
  ChevronRight,
  CircleCheck,
  CreditCard,
  Laptop,
  Loader2,
  RefreshCw,
  Shield,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { useSubscriptionBillingActions } from '@/hooks/use-subscription-billing-actions';
import { useSubscriptionHistory } from '@/hooks/useSubscriptionHistory';
import {
  createCheckoutSession,
  fetchSubscriptionPlans,
  getSessionToken,
  CHECKOUT_ERROR_SESSION_EXPIRED,
} from '@/auth/backend';
import { resolvePlanDefaultSeats } from '@/constants/pricing';
import {
  ApiPlan,
  getApiPlanPaidMonths,
  isBusinessCatalogPlan,
  isClassicFamilyPlanId,
  isTwoYearApiPlan,
  OFFER_TWO_YEAR_PLANS,
} from '@/lib/pricing';
import {
  formatCurrency,
  formatEventDate,
  fetchSubscriptionEventDetail,
  getEventTypeLabel,
  getProviderInfo,
  getStatusInfo,
  type SubscriptionEvent,
  type SubscriptionEventDetail,
} from '@/lib/subscription-history-api';
import { Skeleton } from '@/components/ui/skeleton';
import { SubscriptionCancellationControls } from '@/components/SubscriptionCancellationControls';
import { SubscriptionAutoRenewSwitch } from '@/components/SubscriptionAutoRenewSwitch';
import { MembershipPlanUpgradeCard } from '@/components/MembershipPlanUpgradeCard';
import { DashboardSlideDialog } from '@/components/DashboardSlideDialog';
import {
  MembershipSharingProvider,
  useMembershipSharingContext,
} from '@/contexts/MembershipSharingContext';
import { useAnnualUpgrade } from '@/hooks/use-annual-upgrade';
import { useTwoYearPlanChange } from '@/hooks/use-plan-change';
import {
  canStartFreeTrial,
  getDashboardPlanCardLabel,
  subscriptionEntitlementsReady,
  canSwitchStripeToTwoYear,
  canUpgradeStripeToAnnual,
  canUpgradeToBusinessPlan,
  hasManageableSubscription,
  hasScheduledAnnualBilling,
  hasScheduledTwoYearBilling,
  isStripeSubscription,
  resolveMembershipPlanTier,
  resolveSubscriptionBillingPeriod,
} from '@/lib/subscription-cta';
import type { SubscriptionData } from '@/auth/types';

type TabId = 'subscription' | 'plans' | 'billing';
type PlanTier = 'premium' | 'family' | 'business';

const TABS: { id: TabId; label: string }[] = [
  { id: 'subscription', label: 'Subscription' },
  { id: 'plans', label: 'Plans' },
  { id: 'billing', label: 'Billing history' },
];

const FEATURES = [
  'Connect up to 3 devices simultaneously',
  '30-day money-back guarantee',
  '40+ servers in 33 countries',
  'Unlimited bandwidth & speed',
  'AES-256 military-grade encryption',
  '24/7 live chat & email support',
  'Strict no-logs privacy policy',
  'Automatic kill switch on all apps',
];

function getPlanBillingPeriod(plan: ApiPlan) {
  return plan.billingPeriod || plan.period;
}

function isAnnualPlan(plan: ApiPlan) {
  return !isTwoYearApiPlan(plan) && getPlanBillingPeriod(plan) === 'year';
}

function getPlanTier(plan: ApiPlan): PlanTier | 'other' {
  const id = plan.id.toLowerCase();
  // Charge-on-accept Family is per seat but stays on the Family tab.
  if (isClassicFamilyPlanId(id)) {
    return 'family';
  }
  if (isBusinessCatalogPlan(plan)) {
    return 'business';
  }
  if (id.includes('premium')) {
    return 'premium';
  }
  return 'other';
}

function businessCheckoutSeatCount(plan: ApiPlan): number {
  return resolvePlanDefaultSeats(plan);
}

function isCurrentCatalogPlan(
  plan: ApiPlan,
  subscription: SubscriptionData | null | undefined,
): boolean {
  if (!subscription || !hasManageableSubscription(subscription)) return false;
  if (subscription.planId && plan.id === subscription.planId) return true;

  const subTier = resolveMembershipPlanTier(subscription);
  const planTier = getPlanTier(plan);
  if (planTier === 'other') return false;

  const tierMatches =
    (subTier === 'individual' && planTier === 'premium') ||
    (subTier === 'family' && planTier === 'family') ||
    (subTier === 'business' && planTier === 'business');
  if (!tierMatches) return false;

  const subPeriod = resolveSubscriptionBillingPeriod(subscription);
  const planPeriod = isTwoYearApiPlan(plan)
    ? '2year'
    : isAnnualPlan(plan)
      ? 'year'
      : 'month';
  return subPeriod === planPeriod;
}

const BILLING_PERIOD_RANK: Record<'month' | 'year' | '2year', number> = {
  month: 0,
  year: 1,
  '2year': 2,
};

function planChangeCtaLabel(
  plan: ApiPlan,
  subscription: SubscriptionData,
): string {
  const targetTier = getPlanTier(plan);
  const targetFamily = targetTier === 'family';
  const targetBusiness = targetTier === 'business';
  const targetPeriod = isTwoYearApiPlan(plan)
    ? '2year'
    : isAnnualPlan(plan)
      ? 'year'
      : 'month';
  const currentTier = resolveMembershipPlanTier(subscription);
  const currentFamily = currentTier === 'family';
  const currentPeriod = resolveSubscriptionBillingPeriod(subscription);

  const isUpgrade =
    (targetBusiness && currentTier !== 'business') ||
    (targetFamily && !currentFamily) ||
    (targetFamily === currentFamily &&
      !targetBusiness &&
      BILLING_PERIOD_RANK[targetPeriod] > BILLING_PERIOD_RANK[currentPeriod]);

  const verb = isUpgrade ? 'Upgrade to' : 'Switch to';

  if (targetBusiness && targetPeriod === 'year') {
    return `${verb} Business annual`;
  }
  if (targetBusiness && targetPeriod === 'month') {
    return `${verb} Business monthly`;
  }
  if (targetBusiness) return `${verb} Business`;
  if (targetFamily && targetPeriod === 'year') {
    return `${verb} Family annual`;
  }
  if (targetFamily && targetPeriod === 'month') {
    return `${verb} Family monthly`;
  }
  if (targetPeriod === '2year') return `${verb} 2-year`;
  if (targetPeriod === 'year') return `${verb} 1-year`;
  return `${verb} monthly`;
}

function isSharedBusinessMember(
  subscription: SubscriptionData | null | undefined,
  membershipRole: string | undefined,
): boolean {
  return (
    membershipRole === 'member' || subscription?.accessRole === 'member'
  );
}

function SharedBusinessMemberPlansNotice({
  ownerEmail,
  onGoToDashboard,
}: {
  ownerEmail?: string | null;
  onGoToDashboard: () => void;
}) {
  return (
    <div className="rounded-[15px] border border-[#e3e8f0] bg-white p-8 text-center shadow-[0px_3px_4px_rgba(15,32,64,0.03)] sm:p-10">
      <p className="text-[18px] font-semibold text-[#0f2040]">
        Plan managed by your team
      </p>
      <p className="mx-auto mt-3 max-w-md text-[14px] leading-relaxed text-[#627086]">
        {ownerEmail
          ? `Your KeenVPN Business access is paid for by ${ownerEmail}. Plan changes and billing are handled by your team admin — not from this account.`
          : 'Your KeenVPN Business access is paid for by your company. Plan changes and billing are handled by your team admin — not from this account.'}
      </p>
      <button
        type="button"
        onClick={onGoToDashboard}
        className="mt-6 rounded-[8px] bg-[#0f2040] px-5 py-2.5 text-[14px] font-semibold text-white transition-opacity hover:opacity-90"
      >
        Go to Dashboard
      </button>
      <p className="mt-4 text-[13px] text-[#627086]">
        To leave this team, use{' '}
        <span className="font-semibold text-[#0f2040]">Leave team</span> on your
        dashboard.
      </p>
    </div>
  );
}

function formatDate(dateString?: string | null) {
  if (!dateString) return '—';
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function monthlyEquivalent(plan: ApiPlan) {
  return plan.price / getApiPlanPaidMonths(plan);
}

function CurrentPlanTab() {
  const { subscription, user, loading, hasSessionToken } = useAuth();
  const navigate = useNavigate();
  const { dashboard: membershipDashboard } = useMembershipSharingContext();
  const {
    openBillingPortal,
    portalLoading,
    cancelling,
    cancelSubscriptionAtPeriodEnd,
    upgradeToBusinessPlan,
    businessUpgradeLoading,
  } = useSubscriptionBillingActions();
  const sessionToken = hasSessionToken ? getSessionToken() : null;

  if (loading) {
    return <Skeleton className="h-56 w-full rounded-[15px]" />;
  }

  if (!subscription || !hasManageableSubscription(subscription)) {
    return (
      <div className="rounded-[15px] border border-[#e3e8f0] bg-white p-8 text-center shadow-[0px_3px_4px_rgba(15,32,64,0.03)]">
        <p className="text-[16px] font-semibold text-[#0f2040]">
          No active subscription
        </p>
        <p className="mt-2 text-[14px] text-[#627086]">
          Choose a plan to protect your devices and unlock all KeenVPN features.
        </p>
        <button
          type="button"
          onClick={() => navigate('/subscription?tab=plans')}
          className="mt-5 rounded-[8px] bg-[#0f2040] px-5 py-2.5 text-[14px] font-semibold text-white"
        >
          View plans
        </button>
      </div>
    );
  }

  const status = (subscription.status || '').toLowerCase();
  const statusLabel =
    status === 'trialing'
      ? 'Trialing'
      : status === 'past_due'
        ? 'Past due'
        : 'Active';
  const statusClass =
    status === 'past_due'
      ? 'bg-[#fff4eb] text-[#c05600]'
      : 'bg-[#e6f9f0] text-[#159653]';

  const isSharedMember = isSharedBusinessMember(
    subscription,
    membershipDashboard?.role,
  );
  const isBusiness =
    isSharedMember ||
    resolveMembershipPlanTier(subscription) === 'business' ||
    (subscription.seatLimit != null && subscription.seatLimit > 1);

  const membershipBillingPeriod = (
    membershipDashboard?.billingPeriod ?? ''
  ).toLowerCase();
  const billingPeriod =
    membershipBillingPeriod === 'year' ||
    membershipBillingPeriod === '2year' ||
    membershipBillingPeriod === 'month'
      ? (membershipBillingPeriod as 'month' | 'year' | '2year')
      : resolveSubscriptionBillingPeriod(subscription);
  const periodLabel =
    billingPeriod === '2year'
      ? '2-year'
      : billingPeriod === 'year'
        ? 'Annual'
        : 'Monthly';

  const tierLabel = isBusiness ? 'Business' : 'Individual';
  const autoRenewOn = !subscription.cancelAtPeriodEnd;
  const canOpenStripePortal =
    isStripeSubscription(subscription) && subscription.canManageBilling;
  const teamOwnerEmail =
    membershipDashboard?.membership?.ownerEmail?.trim() || null;
  const teamBillingEnd =
    membershipDashboard?.currentPeriodEnd ||
    subscription.endDate ||
    subscription.currentPeriodEnd;
  const planTitle = isSharedMember
    ? (
        membershipDashboard?.planName?.trim() ||
        membershipDashboard?.membership?.planName?.trim() ||
        null
      )?.replace(
        /\s*(?:[–—-]\s*)?(monthly|annual|yearly|\d+\s*[- ]?\s*years?)\s*$/i,
        "",
      ) || null
    : null;

  return (
    <>
    <section className="overflow-hidden rounded-[15px] border border-[#e3e8f0] bg-white shadow-[0px_12px_30px_rgba(15,32,64,0.06)]">
      <div className="flex min-h-[96px] items-center justify-between border-b border-[#e3e8f0] px-6 py-5 md:px-9">
        <h2 className="text-[22px] font-bold tracking-[-0.4px] text-[#0f2040]">
          Current plan
        </h2>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold ${statusClass}`}
        >
          <Check className="h-4 w-4" />
          {statusLabel}
        </span>
      </div>

      <div className="px-6 py-6 md:px-9 md:py-7">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#e3e8f0] pb-5">
          <p className="text-[21px] font-bold tracking-[-0.5px] text-[#071f3f] md:text-[24px]">
            {planTitle ? (
              <>
                {planTitle}{' '}
                <span className="text-[#ff7900]">{periodLabel}</span>
              </>
            ) : (
              <>
                KeenVPN - {tierLabel}{' '}
                <span className="text-[#ff7900]">{periodLabel}</span>
              </>
            )}
          </p>
        </div>

        {status === 'past_due' && !isSharedMember ? (
          <div className="mt-5 rounded-[10px] border border-[#f0c2c2] bg-[#fff5f5] px-4 py-3 text-[14px] text-[#d14343]">
            Payment failed. Update your payment method to keep your VPN access.
          </div>
        ) : null}

        {isSharedMember ? (
          <div className="mt-5 rounded-[10px] border border-[#dbeafe] bg-[#f5f9ff] px-4 py-3 text-[14px] text-[#43516a]">
            <p className="font-semibold text-[#0f2040]">Team access</p>
            <p className="mt-1">
              {teamOwnerEmail
                ? `Premium access through ${teamOwnerEmail}. Billing is managed by your team admin.`
                : 'Premium access through your company account. Billing is managed by your team admin.'}
            </p>
          </div>
        ) : null}

        <div className="grid gap-y-7 py-6 sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-[#e3e8f0] lg:py-7">
          <div className="flex gap-4 lg:px-8 lg:first:pl-8">
            <Calendar className="mt-0.5 h-6 w-6 shrink-0 text-[#ff7900]" />
            <div>
              <p className="text-[16px] text-[#627086]">
                {isSharedMember
                  ? 'Team billing cycle'
                  : subscription.cancelAtPeriodEnd
                    ? 'Ends on'
                    : 'Next billing date'}
              </p>
              <p className="mt-2 text-[17px] font-bold text-[#0f2040]">
                {formatDate(teamBillingEnd)}
              </p>
            </div>
          </div>
          <div className="flex gap-4 lg:px-8">
            <RefreshCw className="mt-0.5 h-6 w-6 shrink-0 text-[#ff7900]" />
            <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
              <div>
                <p className="text-[16px] text-[#627086]">Auto-renew</p>
                <p
                  className={
                    isSharedMember
                      ? 'mt-2 text-[17px] font-bold text-[#0f2040]'
                      : autoRenewOn
                        ? 'mt-2 text-[17px] font-bold text-[#159653]'
                        : 'mt-2 text-[17px] font-bold text-[#627086]'
                  }
                >
                  {isSharedMember
                    ? 'Managed by team admin'
                    : autoRenewOn
                      ? 'On'
                      : 'Off'}
                </p>
              </div>
              {!isSharedMember ? (
                <SubscriptionAutoRenewSwitch
                  subscription={subscription}
                  cancelling={cancelling}
                  portalLoading={portalLoading}
                  onCancel={() => cancelSubscriptionAtPeriodEnd()}
                  onManageBilling={() => void openBillingPortal()}
                />
              ) : null}
            </div>
          </div>
          <div className="flex gap-4 lg:px-8">
            <CreditCard className="mt-0.5 h-6 w-6 shrink-0 text-[#ff7900]" />
            <div>
              <p className="text-[16px] text-[#627086]">Payment method</p>
              <p className="mt-2 text-[17px] font-bold text-[#0f2040]">
                {isSharedMember
                  ? 'Paid by your company'
                  : subscription.subscriptionType === 'apple_iap'
                    ? 'App Store billing'
                    : 'Stripe billing'}
              </p>
              {isSharedMember && teamOwnerEmail ? (
                <p className="mt-1 text-[14px] text-[#627086]">
                  Admin: {teamOwnerEmail}
                </p>
              ) : user?.email ? (
                <p className="mt-1 text-[14px] text-[#627086]">{user.email}</p>
              ) : null}
            </div>
          </div>
          <div className="flex gap-4 lg:px-8 lg:pr-0">
            <Laptop className="mt-0.5 h-6 w-6 shrink-0 text-[#ff7900]" />
            <div>
              <p className="text-[16px] text-[#627086]">Devices</p>
              <p className="mt-2 text-[17px] font-bold text-[#0f2040]">
                {isBusiness ? '5 devices per seat' : 'Up to 3 devices'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap justify-center gap-4 border-t border-[#e3e8f0] pt-7">
          {isSharedMember ? (
            <div className="max-w-lg text-center">
              <p className="text-[14px] leading-relaxed text-[#627086]">
                Contact your team admin
                {teamOwnerEmail ? (
                  <>
                    {' '}
                    (<span className="font-medium text-[#0f2040]">{teamOwnerEmail}</span>)
                  </>
                ) : null}{' '}
                for plan or billing changes. To leave this team, go to your
                dashboard.
              </p>
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="mt-4 rounded-[9px] bg-[#0f2040] px-7 py-3.5 text-[16px] font-semibold text-white transition-opacity hover:opacity-90"
              >
                Go to Dashboard
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => navigate('/subscription?tab=plans')}
                className="rounded-[9px] bg-[#0f2040] px-7 py-3.5 text-[16px] font-semibold text-white transition-opacity hover:opacity-90"
              >
                Manage plan
              </button>
              {canOpenStripePortal ? (
                <button
                  type="button"
                  onClick={() => void openBillingPortal()}
                  disabled={portalLoading}
                  className="rounded-[9px] border border-[#cfd9e8] bg-white px-7 py-3.5 text-[16px] font-semibold text-[#0f2040] transition-colors hover:bg-[#f7f9fc]"
                >
                  {portalLoading ? (
                    <Loader2 className="inline h-4 w-4 animate-spin" />
                  ) : (
                    'Change payment method'
                  )}
                </button>
              ) : null}
            </>
          )}
        </div>

        {!isSharedMember ? (
          <div className="mt-6 border-t border-[#e3e8f0] pt-6">
            <SubscriptionCancellationControls
              subscription={subscription}
              cancelling={cancelling}
              onCancel={() => cancelSubscriptionAtPeriodEnd()}
              onManageBilling={() => void openBillingPortal()}
              portalLoading={portalLoading}
              showManageBilling={false}
              showCancelButton={false}
            />
          </div>
        ) : null}
      </div>
    </section>

    {subscription && !isSharedMember ? (
      <div className="mt-5">
        <MembershipPlanUpgradeCard
          subscription={subscription}
          sessionToken={sessionToken}
          upgrading={businessUpgradeLoading}
          onUpgradePlan={upgradeToBusinessPlan}
          variant="dashboard"
        />
      </div>
    ) : null}
    </>
  );
}

function PlansTab() {
  const [tier, setTier] = useState<PlanTier>('premium');
  const [plans, setPlans] = useState<ApiPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [plansReloadKey, setPlansReloadKey] = useState(0);
  const [checkoutLoadingId, setCheckoutLoadingId] = useState<string | null>(
    null,
  );
  const [activeLoadingPlanId, setActiveLoadingPlanId] = useState<string | null>(
    null,
  );
  const { toast } = useToast();
  const { logout, subscription, trial, user, entitlementsStatus } = useAuth();
  const navigate = useNavigate();
  const {
    openBillingPortal,
    openPlanChangePortal,
    portalLoading,
    upgradeToFamilyPlan,
    upgradeToBusinessPlan,
    familyUpgradeLoading,
    businessUpgradeLoading,
  } = useSubscriptionBillingActions();
  const { upgrading: upgradingToAnnual, upgradeToAnnual } = useAnnualUpgrade();
  const { changing: switchingToTwoYear, switchToTwoYear } =
    useTwoYearPlanChange();
  const { dashboard: membershipDashboard } =
    useMembershipSharingContext();
  const isManageable = hasManageableSubscription(subscription);
  const canOpenStripePortal =
    isStripeSubscription(subscription) && Boolean(subscription?.canManageBilling);
  const isIndividualSubscriber =
    resolveMembershipPlanTier(subscription) === 'individual';
  const isFamilySubscriber =
    resolveMembershipPlanTier(subscription) === 'family';
  const canOneClickAnnual =
    (isIndividualSubscriber || isFamilySubscriber) &&
    canUpgradeStripeToAnnual(subscription);
  const canOneClickTwoYear =
    OFFER_TWO_YEAR_PLANS &&
    (isIndividualSubscriber || isFamilySubscriber) &&
    canSwitchStripeToTwoYear(subscription);
  const annualAlreadyScheduled = hasScheduledAnnualBilling(subscription);
  const twoYearAlreadyScheduled = hasScheduledTwoYearBilling(subscription);
  const isSharedMember = isSharedBusinessMember(
    subscription,
    membershipDashboard?.role,
  );
  const teamOwnerEmail =
    membershipDashboard?.membership?.ownerEmail?.trim() || null;
  const hasFamilyCatalog = useMemo(
    () => plans.some((plan) => getPlanTier(plan) === 'family'),
    [plans],
  );
  const hasBusinessCatalog = useMemo(
    () => plans.some((plan) => getPlanTier(plan) === 'business'),
    [plans],
  );
  const planTierOptions = useMemo(
    () =>
      (
        [
          { id: 'premium', label: 'Individual' },
          ...(hasFamilyCatalog
            ? ([{ id: 'family', label: 'Family' }] as const)
            : []),
          ...(hasBusinessCatalog
            ? ([{ id: 'business', label: 'Business' }] as const)
            : []),
        ] as const
      ),
    [hasBusinessCatalog, hasFamilyCatalog],
  );

  useEffect(() => {
    if (!hasFamilyCatalog && tier === 'family') {
      setTier('premium');
    }
    if (!hasBusinessCatalog && tier === 'business') {
      setTier('premium');
    }
  }, [hasBusinessCatalog, hasFamilyCatalog, tier]);

  useEffect(() => {
    if (
      !upgradingToAnnual &&
      !switchingToTwoYear &&
      !portalLoading &&
      !checkoutLoadingId &&
      !familyUpgradeLoading &&
      !businessUpgradeLoading
    ) {
      setActiveLoadingPlanId(null);
    }
  }, [
    upgradingToAnnual,
    switchingToTwoYear,
    portalLoading,
    checkoutLoadingId,
    familyUpgradeLoading,
    businessUpgradeLoading,
  ]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPlansError(null);
    void fetchSubscriptionPlans().then((res) => {
      if (cancelled) return;
      if (res.success && res.plans) {
        setPlans(res.plans);
        setPlansError(null);
      } else {
        setPlans([]);
        setPlansError(
          res.error?.trim() || 'Unable to load plans. Please try again.',
        );
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [plansReloadKey]);

  const loadPlans = useCallback(() => {
    setPlansReloadKey((key) => key + 1);
  }, []);

  const tierPlans = useMemo(() => {
    const filtered = plans.filter((p) => {
      if (getPlanTier(p) !== tier) return false;
      // Hide 2-year purchase cards, but keep the subscriber's current 2-year plan.
      if (
        !OFFER_TWO_YEAR_PLANS &&
        isTwoYearApiPlan(p) &&
        !isCurrentCatalogPlan(p, subscription)
      ) {
        return false;
      }
      return true;
    });
    // Monthly first, then 2-year (current only when not offered), then 1-year.
    return [...filtered].sort((a, b) => {
      const rank = (p: ApiPlan) =>
        isTwoYearApiPlan(p) ? 1 : isAnnualPlan(p) ? 2 : 0;
      return rank(a) - rank(b);
    });
  }, [plans, subscription, tier]);
  const monthlyPlan = tierPlans.find(
    (plan) => !isAnnualPlan(plan) && !isTwoYearApiPlan(plan),
  );
  // Only purchasable 2-year cards count as the featured "best value" term.
  // A retained current 2-year card (offer off) should not suppress Family annual.
  const tierHasPurchasableTwoYear =
    OFFER_TWO_YEAR_PLANS && tierPlans.some(isTwoYearApiPlan);

  const startCheckout = async (plan: ApiPlan) => {
    const sessionToken = getSessionToken();
    if (!sessionToken) {
      toast({
        title: 'Sign in required',
        description: 'Please sign in to subscribe.',
        variant: 'destructive',
      });
      navigate('/signin');
      return;
    }

    try {
      setCheckoutLoadingId(plan.id);
      const aswebSuffix =
        sessionStorage.getItem('asweb_session') === '1' ? '&asweb=1' : '';
      const isFamily = getPlanTier(plan) === 'family';
      const successUrl = isFamily
        ? `${window.location.origin}/dashboard?session_id={CHECKOUT_SESSION_ID}&family=activated${aswebSuffix}`
        : `${window.location.origin}/dashboard?session_id={CHECKOUT_SESSION_ID}${aswebSuffix}`;
      const cancelUrl = `${window.location.origin}/subscription?tab=plans`;

      const result = await createCheckoutSession(
        sessionToken,
        plan.id,
        successUrl,
        cancelUrl,
        getPlanTier(plan) === 'business'
          ? businessCheckoutSeatCount(plan)
          : undefined,
      );

      if (!result.success) {
        if (result.errorCode === CHECKOUT_ERROR_SESSION_EXPIRED) {
          await logout();
          navigate('/signin');
          return;
        }
        throw new Error(result.error || 'Checkout failed');
      }
      if (result.url) window.location.href = result.url;
    } catch (error) {
      toast({
        title: 'Checkout failed',
        description:
          error instanceof Error ? error.message : 'Please try again',
        variant: 'destructive',
      });
      setCheckoutLoadingId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="mx-auto h-10 w-56 rounded-full" />
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-96 rounded-[15px]" />
          <Skeleton className="h-96 rounded-[15px]" />
          <Skeleton className="h-96 rounded-[15px]" />
        </div>
      </div>
    );
  }

  if (isSharedMember) {
    return (
      <SharedBusinessMemberPlansNotice
        ownerEmail={teamOwnerEmail}
        onGoToDashboard={() => navigate('/dashboard')}
      />
    );
  }

  if (plansError) {
    return (
      <div className="rounded-[15px] border border-[#f0c2c2] bg-[#fff5f5] px-6 py-8 text-center">
        <p className="text-[15px] font-semibold text-[#d14343]">{plansError}</p>
        <button
          type="button"
          className="mt-4 rounded-[8px] bg-[#0f2040] px-4 py-2 text-[13px] font-semibold text-white"
          onClick={() => void loadPlans()}
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 text-center">
        <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-[#8d9ab1]">
          {tier === 'business'
            ? 'Teams and organizations'
            : tier === 'family'
              ? 'Households'
              : 'One person'}
        </p>
        <p className="mx-auto mt-2 max-w-xl text-[15px] leading-6 text-[#627086]">
          {tier === 'business'
            ? 'Business is for teams that outgrow five people. Seats are billed per person, and you can buy more when the plan is full.'
            : tier === 'family'
              ? 'Family starts with you and grows to five people. You pay the Individual price for each person who accepts.'
              : 'Individual is a personal plan for up to three devices.'}
        </p>
      </div>
      <div className="mb-8 flex justify-center sm:mb-12">
        <div className="inline-flex w-full max-w-[520px] rounded-[21px] border border-[#0f2040] bg-white p-1.5 sm:w-auto">
          {(
            planTierOptions
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setTier(option.id)}
              className={[
                'flex-1 rounded-[16px] px-4 py-2 text-[15px] font-medium transition-colors sm:px-8 sm:text-[17px]',
                tier === option.id
                  ? 'bg-[#f8f1e9] font-semibold text-[#0f2040]'
                  : 'text-[#0f2040] hover:bg-[#f8fafc]',
              ].join(' ')}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div
        className={[
          'grid gap-6',
          tierPlans.length >= 3
            ? 'md:grid-cols-3'
            : tierPlans.length === 2
              ? 'mx-auto max-w-[904px] md:grid-cols-2'
              : 'mx-auto max-w-md',
        ].join(' ')}
      >
        {tierPlans.map((plan) => {
          const twoYear = isTwoYearApiPlan(plan);
          const annual = isAnnualPlan(plan);
          const isFamily = tier === 'family';
          const isBusinessTier = tier === 'business';
          // One featured purchasable card: offered 2-year, else Family annual.
          // Retained current-only 2-year cards stay unfeatured so annual keeps Best value.
          const featured =
            (twoYear && OFFER_TWO_YEAR_PLANS) ||
            (isFamily && annual && !tierHasPurchasableTwoYear);
          const monthly = monthlyEquivalent(plan);
          const coveredMonths = getApiPlanPaidMonths(plan);
          const standardTermPrice = monthlyPlan
            ? monthlyPlan.price * coveredMonths
            : null;
          const savingsPercent =
            standardTermPrice && standardTermPrice > plan.price
              ? Math.round(
                  ((standardTermPrice - plan.price) / standardTermPrice) * 100,
                )
              : null;
          const planFeatures = isBusinessTier
            ? [
                'For teams and organizations',
                'Buy more seats when five people is not enough',
                '5 connected devices per seat',
                ...FEATURES.slice(2),
                'Invite by email, separate logins',
              ]
            : isFamily
            ? [
                'Share with up to 5 people total',
                ...FEATURES.slice(1),
                'Invite by email, separate logins',
                'Owner manages members anytime',
              ]
            : FEATURES;

          let title = 'Monthly plan';
          let subtitle = 'Maximum flexibility, no long-term commitment.';
          let cta = 'Choose monthly';
          let footer = 'Secure checkout. No hidden fees.';

          if (twoYear) {
            title = '2-year plan';
            subtitle = 'Best value. Lock in the lowest monthly price.';
            cta = 'Get the 2-year plan';
            footer = 'Best savings with full KeenVPN protection.';
          } else if (annual && isBusinessTier) {
            title = 'Business annual';
            subtitle = 'A lower rate for every seat, billed once a year.';
            cta = 'Choose Business annual';
            footer = 'Add seats later without changing plans.';
          } else if (!annual && isBusinessTier) {
            title = 'Business monthly';
            subtitle = 'For teams that need room to add people.';
            cta = 'Choose Business monthly';
            footer = 'Pay per person. Buy more seats when the plan is full.';
          } else if (annual && isFamily) {
            title = 'Annual plan';
            subtitle = 'Best value. Lock in the lowest monthly price.';
            cta = 'Get the 1-year plan';
            footer = 'Best savings with full KeenVPN protection.';
          } else if (annual) {
            title = '1-year plan';
            subtitle = 'A lower monthly rate, billed once a year.';
            cta = 'Choose 1-year';
            footer = 'Protected by our 30-day guarantee.';
          }

          const isCurrentPlan = isCurrentCatalogPlan(plan, subscription);
          const offerFreeTrial =
            subscriptionEntitlementsReady(entitlementsStatus) &&
            canStartFreeTrial(user, subscription, trial);
          // One-click term CTAs only apply when the card matches the owner's tier
          // (Individual cards for Individual, Family cards for Family).
          // Business cards have their own upgrade path.
          const matchesSubscriberTier =
            !isBusinessTier &&
            ((isIndividualSubscriber && !isFamily) ||
              (isFamilySubscriber && isFamily));

          if (isManageable && !isCurrentPlan && subscription) {
            if (twoYear && twoYearAlreadyScheduled) {
              cta = '2-year scheduled';
            } else if (twoYear && canOneClickTwoYear && matchesSubscriberTier) {
              cta = 'Switch to 2-year';
            } else if (annual && canOneClickAnnual && matchesSubscriberTier) {
              cta = 'Upgrade to annual';
            } else if (annual && annualAlreadyScheduled && matchesSubscriberTier) {
              cta = 'Annual scheduled';
            } else {
              cta = planChangeCtaLabel(plan, subscription);
            }
          }

          const useOneClickAnnual =
            !isCurrentPlan &&
            annual &&
            canOneClickAnnual &&
            matchesSubscriberTier;
          const useOneClickTwoYear =
            !isCurrentPlan &&
            twoYear &&
            canOneClickTwoYear &&
            matchesSubscriberTier;
          const isThisPlanLoading = activeLoadingPlanId === plan.id;
          const isAnotherPlanLoading =
            activeLoadingPlanId !== null && activeLoadingPlanId !== plan.id;

          return (
            <div
              key={plan.id}
              className={[
                'relative flex min-h-0 flex-col rounded-[15px] border bg-white p-5 shadow-[0px_12px_28px_rgba(15,32,64,0.07)] sm:p-6 md:min-h-[820px]',
                isBusinessTier ? 'border-[#0f2040]' : 'border-[#dce4f0]',
                featured ? 'md:-mt-1 md:mb-[-4px]' : '',
              ].join(' ')}
            >
              {featured ? (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-[#ed7d36] px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
                  Best value
                </span>
              ) : null}

              {savingsPercent ? (
                <span
                  className={[
                    'absolute right-4 top-4 rounded-full px-2 py-0.5 text-[11px] font-semibold',
                    featured
                      ? 'bg-[#fff4eb] text-[#ed7d36]'
                      : 'bg-[#e6f9f0] text-[#1a9e5a]',
                  ].join(' ')}
                >
                  SAVE {savingsPercent}%
                </span>
              ) : null}

              <h3 className="text-[19px] font-bold text-[#071f3f]">{title}</h3>
              <p className="mt-2 min-h-[42px] text-[16px] leading-6 text-[#627086]">
                {subtitle}
              </p>

              <p className="mt-6 text-[40px] font-bold leading-none tracking-[-1px] text-[#071f3f]">
                <span className="mr-1 text-[22px] align-middle">$</span>
                {monthly.toFixed(2)}{' '}
                <span className="text-[16px] font-medium tracking-normal text-[#8d9ab1]">
                  / month
                </span>
              </p>
              <p className="mt-4 min-h-[21px] text-[14px] text-[#8d9ab1]">
                {twoYear ? (
                  <>
                    {standardTermPrice ? (
                      <span className="line-through opacity-60">
                        ${standardTermPrice.toFixed(2)}
                      </span>
                    ) : null}{' '}
                    ${plan.price.toFixed(2)} billed every 2 years.
                  </>
                ) : annual ? (
                  <>
                    ${plan.price.toFixed(2)} billed once per year.
                    {standardTermPrice && standardTermPrice > plan.price
                      ? ` Save $${(standardTermPrice - plan.price).toFixed(2)} annually.`
                      : ''}
                  </>
                ) : (
                  `Billed monthly at $${plan.price.toFixed(2)}. Cancel anytime.`
                )}
                {plan.isPerSeat ? ' Per seat.' : ''}
              </p>

              <button
                type="button"
                onClick={() => {
                  if (isAnotherPlanLoading) return;

                  const token = getSessionToken();
                  if (!token) {
                    toast({
                      title: 'Session expired',
                      description: 'Please sign in again.',
                      variant: 'destructive',
                    });
                    return;
                  }

                  const currentTier = resolveMembershipPlanTier(subscription);
                  const targetTier = getPlanTier(plan);
                  if (
                    currentTier === 'business' &&
                    targetTier === 'premium' &&
                    !isCurrentPlan
                  ) {
                    toast({
                      title: 'Individual plans unavailable',
                      description:
                        'Business subscriptions cannot switch to Individual in self-serve billing. Manage your Business plan from the Business tab, or contact support if you need to move to Individual.',
                      variant: 'destructive',
                    });
                    return;
                  }

                  setActiveLoadingPlanId(plan.id);
                  if (isCurrentPlan) {
                    if (canOpenStripePortal) {
                      void openBillingPortal();
                      return;
                    }
                    setActiveLoadingPlanId(null);
                    toast({
                      title: 'Already subscribed',
                      description:
                        subscription?.subscriptionType === 'apple_iap'
                          ? 'Manage or change your plan in the App Store.'
                          : 'Open billing to change your plan.',
                    });
                    navigate('/subscription');
                    return;
                  }
                  if (useOneClickTwoYear) {
                    void switchToTwoYear(plan.id, 'dashboard_plans');
                    return;
                  }
                  if (useOneClickAnnual) {
                    void upgradeToAnnual('dashboard_plans');
                    return;
                  }
                  // Individual → Family: same Stripe price, flip entitlement in place.
                  if (
                    isFamily &&
                    isIndividualSubscriber &&
                    isManageable &&
                    canOpenStripePortal
                  ) {
                    void upgradeToFamilyPlan(plan.id);
                    return;
                  }
                  if (isBusinessTier && canUpgradeToBusinessPlan(subscription)) {
                    void upgradeToBusinessPlan(plan.id, 1);
                    return;
                  }
                  if (twoYear && twoYearAlreadyScheduled) {
                    setActiveLoadingPlanId(null);
                    toast({
                      title: '2-year plan already scheduled',
                      description:
                        'Your plan switches to the 2-year term at the next billing date.',
                    });
                    return;
                  }
                  if (annual && annualAlreadyScheduled) {
                    setActiveLoadingPlanId(null);
                    toast({
                      title: 'Annual already scheduled',
                      description:
                        'Your plan switches to annual at the next billing date.',
                    });
                    return;
                  }
                  if (isManageable && canOpenStripePortal) {
                    void openPlanChangePortal();
                    return;
                  }
                  setActiveLoadingPlanId(null);
                  if (isManageable) {
                    toast({
                      title: 'Change plan',
                      description:
                        subscription?.subscriptionType === 'apple_iap'
                          ? 'Manage or change your plan in the App Store.'
                          : 'Open billing to change your plan.',
                    });
                    navigate('/subscription');
                    return;
                  }
                  void startCheckout(plan);
                }}
                disabled={
                  isAnotherPlanLoading ||
                  (twoYearAlreadyScheduled && twoYear && !isCurrentPlan) ||
                  (annualAlreadyScheduled &&
                    annual &&
                    !isCurrentPlan) ||
                  checkoutLoadingId === plan.id ||
                  isThisPlanLoading ||
                  (isCurrentPlan && canOpenStripePortal && portalLoading)
                }
                className={[
                  'mt-4 w-full rounded-[8px] py-3 text-[17px] font-semibold transition-opacity',
                  featured
                    ? 'bg-[#ed7d36] text-white hover:opacity-90'
                    : 'border border-[#dbe2ec] bg-white text-[#0f2040] hover:bg-[#f5f7fb]',
                ].join(' ')}
              >
                {isThisPlanLoading &&
                (checkoutLoadingId === plan.id ||
                  upgradingToAnnual ||
                  switchingToTwoYear ||
                  portalLoading ||
                  familyUpgradeLoading ||
                  businessUpgradeLoading) ? (
                  <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                ) : (
                  getDashboardPlanCardLabel({
                    isCurrentPlan,
                    canOpenStripePortal,
                    offerFreeTrial,
                    cta,
                  })
                )}
              </button>

              <p className="mt-8 text-[15px] font-bold uppercase tracking-[0.8px] text-[#8d9ab1]">
                Everything included
              </p>
              <ul className="mt-4 flex-1 space-y-3">
                {planFeatures.map((feature) => (
                  <li
                    key={feature}
                    className="flex items-start gap-2.5 text-[16px] leading-5 text-[#52627e]"
                  >
                    <CircleCheck
                      className={[
                        'mt-0.5 h-5 w-5 shrink-0',
                        featured ? 'text-[#ff7900]' : 'text-[#0f2040]',
                      ].join(' ')}
                    />
                    {feature}
                  </li>
                ))}
              </ul>

              <p className="mt-5 flex items-center gap-2 border-t border-[#e3e8f0] pt-5 text-[14px] text-[#8d9ab1]">
                <Shield className="h-5 w-5" />
                {footer}
              </p>
            </div>
          );
        })}
      </div>

      {tierPlans.length === 0 ? (
        <p className="mt-6 text-center text-[14px] text-[#627086]">
          No plans available for this tier right now.
        </p>
      ) : null}
    </div>
  );
}

function isReceiptEvent(event: SubscriptionEvent): boolean {
  return event.eventType === 'purchase' || event.eventType === 'renewal';
}

function invoiceHeadline(_event: SubscriptionEvent, dateLabel: string) {
  return `Paid on ${dateLabel}`;
}

function BillingModalClose({
  onClose,
  label,
}: {
  onClose: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClose}
      className="flex items-center gap-2 px-5 pt-5 text-[14px] text-[#627086] hover:text-[#0f2040] sm:px-9 sm:pt-7 sm:text-[15px]"
    >
      <X className="h-5 w-5" />
      {label}
    </button>
  );
}

function InvoiceModal({
  event,
  open,
  onClose,
}: {
  event: SubscriptionEvent | null;
  open: boolean;
  onClose: () => void;
}) {
  const { user } = useAuth();
  if (!event) {
    return (
      <DashboardSlideDialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose();
        }}
        ariaLabelledBy="billing-invoice-title"
      >
        {null}
      </DashboardSlideDialog>
    );
  }
  const amount =
    typeof event.amount === 'number'
      ? formatCurrency(event.amount, event.currency || 'USD')
      : '—';
  const eventDate = formatEventDate(event.eventDate).date;
  const period =
    event.periodStart && event.periodEnd
      ? `${formatEventDate(event.periodStart).date} – ${formatEventDate(event.periodEnd).date}`
      : null;
  const headline = invoiceHeadline(event, eventDate);

  return (
    <DashboardSlideDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      ariaLabelledBy="billing-invoice-title"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <BillingModalClose
          onClose={onClose}
          label="Close invoice and payment details"
        />

        <h2
          id="billing-invoice-title"
          className="break-words px-5 pb-6 pt-4 text-[24px] font-bold leading-tight tracking-[-0.5px] text-[#252525] sm:px-9 sm:pb-8 sm:pt-6 sm:text-[34px] sm:tracking-[-0.8px] md:text-[42px]"
        >
          {headline}
        </h2>

        <div className="border-y border-[#e3e8f0] px-5 py-5 sm:px-9">
          <p className="text-[13px] font-semibold uppercase tracking-[0.4px] text-[#737373]">
            Summary
          </p>
          <div className="mt-5 grid grid-cols-[72px_1fr] gap-y-2 text-[15px] sm:grid-cols-[88px_1fr] sm:text-[16px]">
            <span className="text-[#737373]">To</span>
            <span className="min-w-0 break-words font-medium text-[#303030]">
              {user?.displayName || user?.email || '—'}
            </span>
            <span className="text-[#737373]">From</span>
            <span className="font-medium text-[#303030]">KeenVPN</span>
            <span className="text-[#737373]">Invoice</span>
            <span className="min-w-0 break-all font-medium text-[#303030]">
              #{event.id.slice(0, 12).toUpperCase()}
            </span>
          </div>
        </div>

        <div className="px-5 py-6 sm:px-9">
          <p className="text-[13px] font-semibold uppercase tracking-[0.4px] text-[#737373]">
            Items
          </p>
          {period ? (
            <p className="mt-4 text-[13px] font-semibold uppercase text-[#737373] sm:text-[14px]">
              {period}
            </p>
          ) : null}
          <div className="mt-3 flex items-start justify-between gap-3 border-b border-[#e3e8f0] pb-5 text-[15px] sm:text-[16px]">
            <div className="min-w-0">
              <p className="font-medium text-[#303030]">{event.planName}</p>
              <p className="mt-1 text-[#737373]">
                {getEventTypeLabel(event.eventType)} · Qty 1
              </p>
            </div>
            <p className="shrink-0 font-medium text-[#303030]">{amount}</p>
          </div>

          <div className="mt-4 space-y-3 text-[15px] sm:text-[16px]">
            <div className="flex justify-between gap-3">
              <span className="text-[#454545]">Total excluding tax</span>
              <span className="shrink-0 text-[#454545]">{amount}</span>
            </div>
            <div className="flex justify-between gap-3 border-t border-[#e3e8f0] pt-4">
              <span className="font-semibold text-[#303030]">Total due</span>
              <span className="shrink-0 font-semibold text-[#303030]">
                {amount}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#454545]">Amount paid</span>
              <span className="shrink-0 text-[#454545]">{amount}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#454545]">Amount remaining</span>
              <span className="shrink-0 text-[#454545]">
                {formatCurrency(0, event.currency || 'USD')}
              </span>
            </div>
          </div>
        </div>

        <div className="border-t border-[#e3e8f0] px-5 py-6 sm:px-9">
          <p className="text-[18px] font-medium text-[#303030]">
            Payment history
          </p>
          <div className="mt-5 flex items-center justify-between gap-3 text-[14px] sm:text-[15px]">
            <div className="min-w-0">
              <p className="font-medium text-[#303030]">{amount}</p>
              <p className="mt-1 text-[#737373]">
                {event.provider === 'apple_iap' ? 'App Store' : 'Stripe'}
              </p>
            </div>
            <p className="shrink-0 text-[#737373]">{eventDate}</p>
          </div>
        </div>

        <p className="border-t border-[#e3e8f0] px-5 py-6 text-[14px] text-[#627086] sm:px-9 sm:text-[15px]">
          Questions? Contact{' '}
          <a
            href="mailto:support@vpnkeen.com"
            className="font-semibold text-[#3b6ae8] hover:underline"
          >
            support@vpnkeen.com
          </a>
        </p>
      </div>
    </DashboardSlideDialog>
  );
}

function BillingEventDetailModal({
  event,
  open,
  onClose,
}: {
  event: SubscriptionEvent | null;
  open: boolean;
  onClose: () => void;
}) {
  const [eventDetail, setEventDetail] = useState<SubscriptionEventDetail | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !event) {
      setEventDetail(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchSubscriptionEventDetail(event.id).then((response) => {
      if (cancelled) return;
      if (response.success) {
        setEventDetail(response.data.event);
      } else {
        setError(response.error || 'Failed to load event details');
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [event, open]);

  if (!event) {
    return (
      <DashboardSlideDialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose();
        }}
        ariaLabelledBy="billing-event-title"
      >
        {null}
      </DashboardSlideDialog>
    );
  }

  const dateInfo = formatEventDate(event.eventDate);
  const statusInfo = getStatusInfo(event.status, 'dashboard');
  const providerInfo = getProviderInfo(event.provider);

  const amount =
    typeof event.amount === 'number'
      ? formatCurrency(event.amount, event.currency || 'USD')
      : null;

  return (
    <DashboardSlideDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      ariaLabelledBy="billing-event-title"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <BillingModalClose onClose={onClose} label="Close event details" />

        <div className="px-5 pb-5 pt-4 sm:px-9 sm:pb-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                id="billing-event-title"
                className="text-[22px] font-bold tracking-[-0.4px] text-[#0f2040] sm:text-[28px]"
              >
                {getEventTypeLabel(event.eventType)}
              </h2>
              <p className="mt-1 text-[14px] text-[#627086]">{dateInfo.full}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="rounded-full bg-[#f0f3f8] px-2.5 py-1 text-[11px] font-semibold text-[#0f2040]">
                {providerInfo.label}
              </span>
              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusInfo.className}`}
              >
                {statusInfo.label}
              </span>
            </div>
          </div>

          <p className="mt-4 text-[15px] leading-relaxed text-[#43516a]">
            {event.description}
          </p>
        </div>

        <div className="border-y border-[#e3e8f0] px-5 py-5 sm:px-9">
          <p className="text-[13px] font-semibold uppercase tracking-[0.4px] text-[#737373]">
            Event details
          </p>
          {loading ? (
            <div className="mt-4 space-y-3">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          ) : error ? (
            <p className="mt-4 text-[14px] text-[#b42318]">{error}</p>
          ) : (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-wide text-[#627086]">
                  Plan
                </p>
                <p className="mt-1 text-[15px] font-medium text-[#0f2040]">
                  {event.planName}
                </p>
              </div>
              {amount ? (
                <div>
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-[#627086]">
                    Amount
                  </p>
                  <p className="mt-1 text-[15px] font-medium text-[#0f2040]">
                    {amount}
                  </p>
                </div>
              ) : null}
              {event.periodStart ? (
                <div>
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-[#627086]">
                    Period start
                  </p>
                  <p className="mt-1 text-[15px] font-medium text-[#0f2040]">
                    {formatEventDate(event.periodStart).date}
                  </p>
                </div>
              ) : null}
              {event.periodEnd ? (
                <div>
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-[#627086]">
                    Period end
                  </p>
                  <p className="mt-1 text-[15px] font-medium text-[#0f2040]">
                    {formatEventDate(event.periodEnd).date}
                  </p>
                </div>
              ) : null}
              {eventDetail?.additionalDetails.stripeSubscriptionId ? (
                <div className="sm:col-span-2">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-[#627086]">
                    Subscription reference
                  </p>
                  <p className="mt-1 break-all font-mono text-[13px] text-[#0f2040]">
                    {eventDetail.additionalDetails.stripeSubscriptionId}
                  </p>
                </div>
              ) : null}
              {eventDetail?.additionalDetails.originalTransactionId ? (
                <div className="sm:col-span-2">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-[#627086]">
                    Transaction reference
                  </p>
                  <p className="mt-1 break-all font-mono text-[13px] text-[#0f2040]">
                    {eventDetail.additionalDetails.originalTransactionId}
                  </p>
                </div>
              ) : null}
            </div>
          )}
        </div>

        <p className="border-t border-[#e3e8f0] px-5 py-6 text-[14px] text-[#627086] sm:px-9 sm:text-[15px]">
          Questions? Contact{' '}
          <a
            href="mailto:support@vpnkeen.com"
            className="font-semibold text-[#3b6ae8] hover:underline"
          >
            support@vpnkeen.com
          </a>
        </p>
      </div>
    </DashboardSlideDialog>
  );
}

function BillingHistoryTab() {
  const { events, loading, error, refetch, loadMore, pagination } =
    useSubscriptionHistory({ limit: 25 });
  const [selected, setSelected] = useState<SubscriptionEvent | null>(null);

  if (loading && events.length === 0) {
    return <Skeleton className="h-64 w-full rounded-[15px]" />;
  }

  if (error && events.length === 0) {
    return (
      <div className="rounded-[15px] border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        <p>{error}</p>
        <button
          type="button"
          className="mt-3 font-semibold text-[#0f2040] underline"
          onClick={() => void refetch()}
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="overflow-x-auto rounded-[15px] border border-[#e3e8f0] bg-white shadow-[0px_12px_30px_rgba(15,32,64,0.06)]">
        <table className="w-full min-w-[720px] text-left text-[16px]">
          <thead>
            <tr className="border-b border-[#e3e8f0] text-[#586989]">
              <th className="px-11 py-6 font-semibold">Date</th>
              <th className="px-6 py-6 font-semibold">Plan</th>
              <th className="px-6 py-6 font-semibold">Provider</th>
              <th className="px-6 py-6 font-semibold">Status</th>
              <th className="px-6 py-6 font-semibold">Amount</th>
              <th className="w-12 px-3 py-6">
                <span className="sr-only">View details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {events.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-6 py-12 text-center text-[#627086]"
                >
                  No billing history yet.
                </td>
              </tr>
            ) : (
              events.map((event) => {
                const status = getStatusInfo(event.status, 'dashboard');
                return (
                  <tr
                    key={event.id}
                    className="cursor-pointer border-b border-[#eef2f7] last:border-0 hover:bg-[#fafbfd]"
                    onClick={() => setSelected(event)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelected(event);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={`View details for ${event.planName}`}
                  >
                    <td className="px-11 py-6 text-[#24395f]">
                      {formatEventDate(event.eventDate).date}
                    </td>
                    <td className="px-6 py-6 font-medium text-[#24395f]">
                      {event.planName}
                    </td>
                    <td className="px-6 py-6 capitalize text-[#24395f]">
                      {event.provider === 'apple_iap' ? 'App Store' : 'Stripe'}
                    </td>
                    <td className="px-6 py-6">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          event.eventType === 'cancellation'
                            ? 'bg-[#f0f3f8] text-[#627086]'
                            : status.className
                        }`}
                      >
                        {event.eventType === 'cancellation'
                          ? 'Cancelled'
                          : status.label}
                      </span>
                    </td>
                    <td className="px-6 py-6 font-medium text-[#24395f]">
                      {typeof event.amount === 'number'
                        ? formatCurrency(event.amount, event.currency || 'USD')
                        : '—'}
                    </td>
                    <td className="px-3 py-6 text-[#627086]">
                      <ChevronRight className="h-5 w-5" aria-hidden />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {pagination.hasNextPage ? (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => void loadMore()}
            className="rounded-[8px] border border-[#dbe2ec] bg-white px-4 py-2 text-[13px] font-semibold text-[#0f2040] hover:bg-[#f5f7fb]"
          >
            Load more
          </button>
        </div>
      ) : null}

      <InvoiceModal
        event={selected && isReceiptEvent(selected) ? selected : null}
        open={Boolean(selected && isReceiptEvent(selected))}
        onClose={() => setSelected(null)}
      />
      <BillingEventDetailModal
        event={selected && !isReceiptEvent(selected) ? selected : null}
        open={Boolean(selected && !isReceiptEvent(selected))}
        onClose={() => setSelected(null)}
      />
    </>
  );
}

export default function DashboardSubscription() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasSessionToken } = useAuth();
  const sessionToken = hasSessionToken ? getSessionToken() : null;
  const tabParam = searchParams.get('tab');
  const activeTab: TabId =
    tabParam === 'plans' || tabParam === 'billing' ? tabParam : 'subscription';

  const setTab = (id: TabId) => {
    setSearchParams(id === 'subscription' ? {} : { tab: id }, {
      replace: true,
    });
  };

  return (
    <MembershipSharingProvider sessionToken={sessionToken}>
    <div>
      <div className="border-b border-[#e3e8f0] px-4 pt-4 sm:px-6 sm:pt-5 md:px-10 md:pt-7 xl:px-12">
        <div className="-mx-4 flex gap-6 overflow-x-auto px-4 sm:mx-0 sm:gap-9 sm:overflow-visible sm:px-0">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTab(tab.id)}
              className={[
                'relative shrink-0 pb-4 text-[15px] font-medium transition-colors sm:text-[17px]',
                activeTab === tab.id
                  ? 'text-[#0f2040]'
                  : 'text-[#627086] hover:text-[#0f2040]',
              ].join(' ')}
            >
              {tab.label}
              {activeTab === tab.id ? (
                <span className="absolute inset-x-0 -bottom-px h-[4px] bg-[#ff7900]" />
              ) : null}
            </button>
          ))}
        </div>
      </div>
      <div className="px-4 py-8 sm:px-6 sm:py-12 md:px-10 md:py-14 xl:px-12">
        <div className="mx-auto max-w-[1320px]">
          {activeTab === 'subscription' ? <CurrentPlanTab /> : null}
          {activeTab === 'plans' ? <PlansTab /> : null}
          {activeTab === 'billing' ? <BillingHistoryTab /> : null}
        </div>
      </div>
    </div>
    </MembershipSharingProvider>
  );
}
