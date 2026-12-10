import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AlertTriangle, Loader2, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import {
  fetchSubscriptionPlans,
  getSessionToken,
  previewAdditionalMembershipSeats,
  purchaseAdditionalMembershipSeats,
  type AdditionalSeatQuote,
} from "@/auth/backend";
import { useMembershipSharingContext } from "@/contexts/MembershipSharingContext";
import { useAuth } from "@/contexts/AuthContext";
import { workspacePanelSurface } from "@/components/workspace/workspace-ui";
import {
  formatChargeAfterPrepaidSeatsCopy,
  formatChargeOnAcceptInviteCopy,
  formatTrialSeatBillingCopy,
} from "@/lib/business-seat-billing-copy";
import { resolveMembershipPlanTier } from "@/lib/subscription-cta";

function formatSeatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: currency.toUpperCase(),
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(2)}`;
  }
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function isFamilySharingPlan(
  planId?: string | null,
  planName?: string | null,
): boolean {
  return resolveMembershipPlanTier({ planId, plan: planName }) === "family";
}

interface MembershipTeamPanelProps {
  /** Kept for call-site compatibility; dashboard state comes from context. */
  sessionToken?: string;
  /** compact = subscription card; full = workspace panel; dashboard = new home UI */
  variant?: "compact" | "full" | "dashboard";
  className?: string;
  /** When true, hide loading/ineligible empty states. Service-disabled errors still render. */
  hideIfIneligible?: boolean;
}

/** UUID the purchase API accepts, even when randomUUID is missing. */
function createSeatPurchaseRequestId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Insecure contexts can throw. Fall through to a UUID we build ourselves.
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function MembershipTeamPanel({
  variant = "compact",
  className,
  hideIfIneligible = false,
}: MembershipTeamPanelProps) {
  const { refreshSubscription, subscription } = useAuth();
  const [inviteEmail, setInviteEmail] = useState("");
  const {
    dashboard,
    loading,
    submitting,
    submittingAction,
    error,
    sharingDisabled,
    setDraftSeatCount,
    invite,
    revokeMember,
    resendInvite,
    cancelInvite,
    leaveMembership,
    updateSeats,
    canInvite,
    load,
    seatFloor,
    currentSeatLimit,
    effectiveDraftSeats,
    seatsChanged,
    MAX_BUSINESS_SEATS,
  } = useMembershipSharingContext();
  const [catalogSeatPrice, setCatalogSeatPrice] = useState<{
    amount: number;
    period: "month" | "year";
  } | null>(null);
  const [extraSeats, setExtraSeats] = useState(1);
  const [seatQuote, setSeatQuote] = useState<AdditionalSeatQuote | null>(null);
  const [seatQuoteError, setSeatQuoteError] = useState<string | null>(null);
  const [seatQuoteLoading, setSeatQuoteLoading] = useState(false);
  const [purchasingSeats, setPurchasingSeats] = useState(false);
  const [seatPurchaseRequestId, setSeatPurchaseRequestId] = useState<
    string | null
  >(null);
  const purchasingSeatsRef = useRef(false);
  purchasingSeatsRef.current = purchasingSeats;
  const cardBilled = subscription?.subscriptionType === "stripe";
  // The purchase API accepts at most 20 seats per request, and the plan cannot pass 25.
  const maxExtraSeats = Math.max(
    0,
    Math.min(20, MAX_BUSINESS_SEATS - currentSeatLimit),
  );

  useEffect(() => {
    if (maxExtraSeats < 1) return;
    setExtraSeats((count) => Math.min(count, maxExtraSeats));
  }, [maxExtraSeats]);

  useEffect(() => {
    if (purchasingSeatsRef.current) return;
    setSeatPurchaseRequestId(null);
  }, [extraSeats]);

  const handleLeaveMembership = async () => {
    const left = await leaveMembership();
    if (left) {
      await refreshSubscription();
    }
  };

  useEffect(() => {
    let ignore = false;
    setCatalogSeatPrice(null);
    void fetchSubscriptionPlans().then((res) => {
      if (ignore || !res.success || !res.plans) return;
      const billingPeriod =
        dashboard?.billingPeriod === "year" ? "year" : "month";
      const match =
        res.plans.find((plan) => {
          const id = plan.id.toLowerCase();
          const isBusiness =
            plan.isPerSeat === true ||
            id.includes("team") ||
            id.includes("business");
          if (!isBusiness) return false;
          const period = plan.period ?? plan.billingPeriod;
          return period === billingPeriod;
        }) ?? null;
      if (
        match &&
        typeof match.price === "number" &&
        Number.isFinite(match.price) &&
        match.price > 0
      ) {
        setCatalogSeatPrice({
          amount: match.price,
          period: billingPeriod,
        });
      }
    });
    return () => {
      ignore = true;
    };
  }, [dashboard?.billingPeriod]);

  useEffect(() => {
    if (!dashboard?.eligible || canInvite || !cardBilled || maxExtraSeats < 1) {
      setSeatQuote(null);
      setSeatQuoteError(null);
      setSeatQuoteLoading(false);
      return;
    }
    const token = getSessionToken();
    if (!token) return;
    let ignore = false;
    setSeatQuoteLoading(true);
    setSeatQuoteError(null);
    void previewAdditionalMembershipSeats(token, extraSeats).then((res) => {
      if (ignore) return;
      setSeatQuoteLoading(false);
      if (!res.ok || !res.data) {
        setSeatQuote(null);
        setSeatQuoteError(res.error ?? "Could not price these seats.");
        return;
      }
      setSeatQuote(res.data);
    });
    return () => {
      ignore = true;
    };
  }, [canInvite, cardBilled, dashboard?.eligible, extraSeats, maxExtraSeats]);

  const isCompact = variant === "compact";
  const isDashboard = variant === "dashboard";
  const shellClass = isDashboard
    ? "space-y-4 rounded-[13px] border border-[#e3e8f0] bg-white p-5 shadow-[0px_3px_4px_rgba(15,32,64,0.03),0px_16px_19px_rgba(15,32,64,0.06)] sm:p-6"
    : isCompact
      ? "space-y-3 rounded-lg border border-primary/25 bg-primary/5 p-4"
      : cn(workspacePanelSurface, "space-y-4 px-4 py-4 sm:px-5");

  if (loading) {
    if (hideIfIneligible) return null;
    return (
      <div className={cn(shellClass, className)}>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading team sharing…
        </div>
      </div>
    );
  }

  if (sharingDisabled) {
    return (
      <div className={cn(shellClass, className)}>
        <p className="text-sm text-destructive">
          {error || "Team sharing is temporarily unavailable. Please contact support."}
        </p>
      </div>
    );
  }

  if (!dashboard) {
    if (!error) return null;
    return (
      <div className={cn(shellClass, className)}>
        <p
          className={cn(
            "text-sm",
            isDashboard ? "text-[#d14343]" : "text-destructive",
          )}
        >
          {error}
        </p>
      </div>
    );
  }

  if (dashboard.role === "member" && dashboard.membership) {
    const familyShare = isFamilySharingPlan(
      dashboard.membership.planId ?? dashboard.planId,
      dashboard.membership.planName ?? dashboard.planName,
    );
    return (
      <div className={cn(shellClass, className)}>
        {isDashboard ? (
          <div className="mb-1">
            <h2 className="text-[16px] font-semibold text-[#0f2040]">
              {familyShare ? "Family" : "Team"}
            </h2>
            <p className="mt-1 text-[13px] text-[#627086]">
              {familyShare
                ? "You have shared Family access."
                : "You have shared Business access."}
            </p>
          </div>
        ) : null}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p
            className={cn(
              "min-w-0 text-sm",
              isDashboard ? "text-[#627086]" : "text-muted-foreground",
            )}
          >
            Premium access through {dashboard.membership.ownerEmail}.
          </p>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                type="button"
                variant={isDashboard ? "outline" : "destructive"}
                size="sm"
                className={cn(
                  "shrink-0 self-start sm:self-auto",
                  isDashboard &&
                    "h-9 w-full rounded-[8px] border border-[#f0b4b4] bg-white text-[13px] font-semibold text-[#d14343] hover:border-[#f0b4b4] hover:bg-[#fff5f5] hover:text-[#d14343] sm:w-auto",
                )}
                disabled={submitting}
              >
                {submitting ? "Leaving…" : "Leave team"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="gap-5 border-[#e3e8f0] bg-white p-6 text-[#0f2040] shadow-[0px_16px_40px_rgba(15,32,64,0.16)] sm:rounded-[16px]">
              <AlertDialogHeader>
                <AlertDialogTitle className="flex items-center gap-2 text-[18px] font-semibold text-[#0f2040]">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-[#d14343]" />
                  Leave this team?
                </AlertDialogTitle>
                <AlertDialogDescription className="text-left text-[14px] leading-relaxed text-[#43516a]">
                  You will lose shared KeenVPN access through{" "}
                  <strong className="font-semibold text-[#0f2040]">
                    {dashboard.membership.ownerEmail}
                  </strong>{" "}
                  immediately.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-2 sm:gap-3">
                <AlertDialogCancel className="mt-0 h-9 rounded-[8px] border-[#dbe2ec] bg-white text-[13px] font-semibold text-[#0f2040] hover:bg-[#f5f7fb] hover:text-[#0f2040]">
                  Stay on team
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => void handleLeaveMembership()}
                  disabled={submitting}
                  className="h-9 rounded-[8px] bg-[#d14343] text-[13px] font-semibold text-white hover:bg-[#d14343]/90"
                >
                  {submitting ? "Leaving…" : "Leave team"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
        {error ? (
          <p
            className={cn(
              "mt-2 text-sm",
              isDashboard ? "text-[#d14343]" : "text-destructive",
            )}
          >
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  if (dashboard.role === "transfer_pending" && dashboard.pendingTransfer) {
    const transfer = dashboard.pendingTransfer;
    const statusCopy =
      transfer.status === "billing_pending"
        ? `Finishing setup with ${transfer.ownerEmail}. Shared access turns on once billing completes.`
        : transfer.billingDeferredUntil
          ? `Your current plan stays active through ${formatDate(
              transfer.billingDeferredUntil,
            )}. After that, ${transfer.ownerEmail} covers your KeenVPN access.`
          : `Your current plan stays active until its paid time ends. After that, ${transfer.ownerEmail} covers your KeenVPN access.`;

    return (
      <div className={cn(shellClass, className)}>
        {isDashboard ? (
          <div className="mb-1">
            <h2 className="text-[16px] font-semibold text-[#0f2040]">
              {isFamilySharingPlan(dashboard.planId, dashboard.planName)
                ? "Family"
                : "Team"}
            </h2>
          </div>
        ) : null}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <p
            className={cn(
              "min-w-0 text-sm",
              isDashboard ? "text-[#627086]" : "text-muted-foreground",
            )}
          >
            {statusCopy}
          </p>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                type="button"
                variant={isDashboard ? "outline" : "destructive"}
                size="sm"
                className={cn(
                  "shrink-0 self-start sm:self-auto",
                  isDashboard &&
                    "h-9 w-full rounded-[8px] border border-[#f0b4b4] bg-white text-[13px] font-semibold text-[#d14343] hover:border-[#f0b4b4] hover:bg-[#fff5f5] hover:text-[#d14343] sm:w-auto",
                )}
                disabled={submitting}
              >
                {submitting ? "Leaving…" : "Cancel"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="gap-5 border-[#e3e8f0] bg-white p-6 text-[#0f2040] shadow-[0px_16px_40px_rgba(15,32,64,0.16)] sm:rounded-[16px]">
              <AlertDialogHeader>
                <AlertDialogTitle className="flex items-center gap-2 text-[18px] font-semibold text-[#0f2040]">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-[#ed7d36]" />
                  Cancel joining this team?
                </AlertDialogTitle>
                <AlertDialogDescription className="text-left text-[14px] leading-relaxed text-[#43516a]">
                  Your own plan will stay as it is. You can accept the invitation
                  again later from your email or dashboard if it is still open.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-2 sm:gap-3">
                <AlertDialogCancel className="mt-0 h-9 rounded-[8px] border-[#dbe2ec] bg-white text-[13px] font-semibold text-[#0f2040] hover:bg-[#f5f7fb] hover:text-[#0f2040]">
                  Keep invitation
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => void handleLeaveMembership()}
                  disabled={submitting}
                  className="h-9 rounded-[8px] bg-[#d14343] text-[13px] font-semibold text-white hover:bg-[#d14343]/90"
                >
                  {submitting ? "Leaving…" : "Cancel joining"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
        {error ? (
          <p
            className={cn(
              "mt-2 text-sm",
              isDashboard ? "text-[#d14343]" : "text-destructive",
            )}
          >
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  if (!dashboard.eligible) {
    if (hideIfIneligible) return null;
    return (
      <div className={cn(shellClass, className)}>
        <p className="text-sm text-muted-foreground">
          Upgrade to Family to invite friends with their own logins.
        </p>
        <Button asChild variant="outline" size="sm" className="mt-2">
          <Link to="/pricing">View Family plan</Link>
        </Button>
      </div>
    );
  }

  const seats = dashboard.seats;
  const chargeOnAccept = dashboard.chargeOnAccept === true;
  const subscriptionTrialing =
    dashboard.subscriptionStatus?.toLowerCase() === "trialing";
  const prepaidAvailableSeats = chargeOnAccept
    ? (seats?.prepaidAvailableSeats ??
      Math.max(0, (seats?.seatLimit ?? 1) - (seats?.activeSeats ?? 1)))
    : 0;
  const nextAcceptanceWillCharge =
    chargeOnAccept &&
    (seats?.nextAcceptanceWillCharge ?? prepaidAvailableSeats === 0);
  const billingCopyInput = {
    priceAmount: catalogSeatPrice?.amount ?? dashboard.priceAmount,
    billingPeriod:
      catalogSeatPrice?.period ?? dashboard.billingPeriod ?? undefined,
    priceCurrency: dashboard.priceCurrency,
  };
  const acceptChargeCopy = chargeOnAccept
    ? subscriptionTrialing
      ? formatTrialSeatBillingCopy(billingCopyInput)
      : nextAcceptanceWillCharge
        ? formatChargeOnAcceptInviteCopy(billingCopyInput)
        : formatChargeAfterPrepaidSeatsCopy(billingCopyInput)
    : null;

  const familyShare = isFamilySharingPlan(dashboard.planId, dashboard.planName);
  const inviteTitle = familyShare
    ? isDashboard
      ? "Family members"
      : "Invite your family"
    : isDashboard
      ? "Team members"
      : "Invite your team";

  const mutedText = isDashboard ? "text-[#627086]" : "text-muted-foreground";
  const headingText = isDashboard
    ? "text-[14px] font-semibold text-[#0f2040]"
    : "text-sm font-medium";
  const rowCard = isDashboard
    ? "rounded-[10px] border border-[#eef2f7] bg-[#fafbfd] p-3 sm:p-3.5"
    : "rounded-lg border border-border/80 p-3";
  const outlineBtn = isDashboard
    ? "h-9 rounded-[8px] border-[#dbe2ec] bg-white text-[13px] font-semibold text-[#0f2040] hover:bg-[#f5f7fb] hover:text-[#0f2040]"
    : undefined;
  const primaryBtn = isDashboard
    ? "h-9 rounded-[8px] bg-[#0f2040] text-[13px] font-semibold text-white hover:bg-[#0f2040]/90"
    : undefined;
  const dangerBtn = isDashboard
    ? "h-9 rounded-[8px] border border-[#f0b4b4] bg-white text-[13px] font-semibold text-[#d14343] hover:border-[#f0b4b4] hover:bg-[#fff5f5] hover:text-[#d14343]"
    : undefined;

  return (
    <div className={cn(shellClass, className)}>
      <div className="flex items-start gap-3">
        <Users
          className={cn(
            "mt-0.5 h-5 w-5 shrink-0",
            isDashboard ? "text-[#ed7d36]" : "text-primary",
          )}
        />
        <div className="min-w-0 space-y-1">
          <p
            className={cn(
              "text-sm font-medium",
              isDashboard && "text-[16px] font-semibold text-[#0f2040]",
            )}
          >
            {inviteTitle}
          </p>
          <p className={cn("text-xs leading-relaxed", mutedText, isDashboard && "text-[13px]")}>
            {chargeOnAccept
              ? prepaidAvailableSeats > 0
                ? subscriptionTrialing
                  ? `${prepaidAvailableSeats} trial ${
                      prepaidAvailableSeats === 1 ? "seat" : "seats"
                    } available. Accepted teammates use ${
                      prepaidAvailableSeats === 1 ? "it" : "them"
                    } before any additional charge.`
                  : `${prepaidAvailableSeats} paid ${
                      prepaidAvailableSeats === 1 ? "seat" : "seats"
                    } available. Accepted teammates use ${
                      prepaidAvailableSeats === 1 ? "it" : "them"
                    } before any additional charge.`
                : subscriptionTrialing
                  ? "Send invites for free. Accepted teammates join during the trial, and billing begins when the trial ends."
                  : "Send invites for free. Billing starts only after a teammate accepts and has used any KeenVPN time they already paid for."
              : seats
                ? `${seats.activeSeats} of ${seats.seatLimit} seats in use · ${seats.availableSeats} available`
                : "Invite teammates by email. Each person gets their own login."}
          </p>
        </div>
      </div>

      {acceptChargeCopy ? (
        <p className={cn("text-xs leading-relaxed", mutedText)}>{acceptChargeCopy}</p>
      ) : null}

      {error ? (
        <p
          className={cn(
            "text-sm",
            isDashboard ? "text-[#d14343]" : "text-destructive",
          )}
        >
          {error}
        </p>
      ) : null}

      {dashboard.canManageSeats && seats ? (
        <div
          className={cn(
            "space-y-2 p-3",
            isDashboard
              ? "rounded-[10px] border border-[#eef2f7] bg-[#fafbfd]"
              : "rounded-md border border-border/80 bg-background/80",
          )}
        >
          <p className={cn("text-xs font-medium", mutedText)}>Paid seats</p>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className={cn("h-8 w-8", outlineBtn)}
              aria-label="Decrease paid seats"
              disabled={submitting || effectiveDraftSeats <= seatFloor}
              onClick={() =>
                setDraftSeatCount((count) =>
                  Math.max(seatFloor, (count ?? currentSeatLimit) - 1),
                )
              }
            >
              −
            </Button>
            <span
              className={cn(
                "min-w-[2rem] text-center text-lg font-semibold",
                isDashboard && "text-[#0f2040]",
              )}
            >
              {effectiveDraftSeats}
            </span>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className={cn("h-8 w-8", outlineBtn)}
              aria-label="Increase paid seats"
              disabled={submitting || effectiveDraftSeats >= MAX_BUSINESS_SEATS}
              onClick={() =>
                setDraftSeatCount((count) =>
                  Math.min(MAX_BUSINESS_SEATS, (count ?? currentSeatLimit) + 1),
                )
              }
            >
              +
            </Button>
            <Button
              onClick={() => void updateSeats()}
              disabled={submitting || !seatsChanged}
              size="sm"
              className={cn("w-full sm:w-auto", primaryBtn)}
            >
              {submittingAction === "seats" ? "Updating…" : "Update seats"}
            </Button>
          </div>
        </div>
      ) : null}

      {canInvite ? (
        <div className="space-y-2">
          <label
            htmlFor={`membership-invite-email-${variant}`}
            className={cn(
              "text-sm font-medium",
              isDashboard && "text-[13px] font-semibold text-[#0f2040]",
            )}
          >
            Invite by email
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              id={`membership-invite-email-${variant}`}
              type="email"
              placeholder="teammate@example.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              disabled={submitting}
              className={
                isDashboard
                  ? "h-10 rounded-[8px] border-[#dbe2ec] bg-white text-[#0f2040] placeholder:text-[#8d9ab1]"
                  : undefined
              }
            />
            <Button
              onClick={async () => {
                const email = inviteEmail.trim();
                if (!email) return;
                const ok = await invite(email);
                if (ok) setInviteEmail("");
              }}
              disabled={submitting || !inviteEmail.trim()}
              className={cn("w-full shrink-0 sm:w-auto", primaryBtn)}
            >
              {submittingAction === "invite" ? "Sending…" : "Send invite"}
            </Button>
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "space-y-3 p-4",
            isDashboard
              ? "rounded-[12px] border border-[#0f2040]/15 bg-[#f7f4ef]"
              : "rounded-md border border-primary/30 bg-background",
          )}
        >
          <div>
            <p className={cn("text-sm font-semibold", isDashboard && "text-[#0f2040]")}>
              This plan is full
            </p>
            <p className={cn("mt-1 text-xs leading-relaxed", mutedText)}>
              {isFamilySharingPlan(dashboard.planId, dashboard.planName)
                ? "Family includes five people. Buy more seats to move this subscription to Business and invite the next teammate."
                : "Buy more seats to raise the allocation. New invites open after payment."}
            </p>
          </div>
          {cardBilled && maxExtraSeats < 1 ? (
            <p className={cn("text-xs leading-relaxed", mutedText)}>
              This plan is already at {MAX_BUSINESS_SEATS} seats.
            </p>
          ) : cardBilled ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className={cn("h-8 w-8", outlineBtn)}
                  aria-label="Fewer extra seats"
                  disabled={submitting || purchasingSeats || extraSeats <= 1}
                  onClick={() => setExtraSeats((count) => Math.max(1, count - 1))}
                >
                  −
                </Button>
                <span className={cn("min-w-[4.5rem] text-center text-sm font-semibold", isDashboard && "text-[#0f2040]")}>
                  {extraSeats} {extraSeats === 1 ? "seat" : "seats"}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className={cn("h-8 w-8", outlineBtn)}
                  aria-label="More extra seats"
                  disabled={submitting || purchasingSeats || extraSeats >= maxExtraSeats}
                  onClick={() =>
                    setExtraSeats((count) => Math.min(maxExtraSeats, count + 1))
                  }
                >
                  +
                </Button>
              </div>
              {seatQuoteLoading ? (
                <p className={cn("flex items-center gap-2 text-xs", mutedText)}>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Checking the price…
                </p>
              ) : seatQuote ? (
                <p className={cn("text-sm leading-relaxed", isDashboard && "text-[#0f2040]")}>
                  Due now:{" "}
                  <span className="font-semibold">
                    {formatSeatMoney(seatQuote.amountDue, seatQuote.currency)}
                  </span>
                  {seatQuote.perSeatAmount
                    ? `. Then ${formatSeatMoney(seatQuote.perSeatAmount, seatQuote.currency)} per person per ${seatQuote.billingPeriod === "year" ? "year" : "month"}.`
                    : "."}{" "}
                  Seats become {seatQuote.targetSeatLimit} after payment.
                  {seatQuote.switchesToBusiness
                    ? " This also moves the plan to Business."
                    : ""}
                </p>
              ) : null}
              {seatQuoteError ? (
                <p className="text-sm text-destructive">{seatQuoteError}</p>
              ) : null}
              <Button
                type="button"
                className={cn("w-full sm:w-auto", primaryBtn)}
                disabled={purchasingSeats || seatQuoteLoading || !seatQuote}
                onClick={() => {
                  const token = getSessionToken();
                  if (!token) return;
                  void (async () => {
                    setPurchasingSeats(true);
                    setSeatQuoteError(null);
                    try {
                      const requestId =
                        seatPurchaseRequestId ?? createSeatPurchaseRequestId();
                      setSeatPurchaseRequestId(requestId);
                      const purchased = await purchaseAdditionalMembershipSeats(
                        token,
                        extraSeats,
                        requestId,
                      );
                      if (!purchased.ok) {
                        setSeatQuoteError(
                          purchased.error ?? "Could not purchase seats.",
                        );
                        return;
                      }
                      const refreshedSubscription = await refreshSubscription();
                      const refreshed = refreshedSubscription
                        ? await load()
                        : null;
                      const confirmedSeatLimit = refreshed?.seats?.seatLimit;
                      const purchasedSeatLimit = purchased.data?.seatLimit;
                      const confirmed =
                        refreshedSubscription != null &&
                        typeof confirmedSeatLimit === "number" &&
                        typeof purchasedSeatLimit === "number" &&
                        confirmedSeatLimit >= purchasedSeatLimit;
                      if (!confirmed) {
                        setSeatQuoteError(
                          "The seats were purchased. This page has not caught up yet, so trying again reuses the same purchase and does not charge the card a second time.",
                        );
                        return;
                      }
                      setSeatPurchaseRequestId(null);
                      setExtraSeats(1);
                    } catch {
                      setSeatQuoteError(
                        "The purchase could not be confirmed. Trying again uses the same request so a completed payment is not charged twice.",
                      );
                    } finally {
                      setPurchasingSeats(false);
                    }
                  })();
                }}
              >
                {purchasingSeats ? "Purchasing…" : "Purchase seats"}
              </Button>
            </>
          ) : (
            <p className={cn("text-xs leading-relaxed", mutedText)}>
              Extra seats are purchased on the card used for this subscription. App Store plans stay at their current size.
            </p>
          )}
        </div>
      )}

      {dashboard.members.length > 0 ? (
        <div className="space-y-2">
          <h3 className={headingText}>Active members</h3>
          <ul className="space-y-2">
            {dashboard.members.map((member) => (
              <li
                key={member.userId}
                className={cn(
                  "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between",
                  rowCard,
                )}
              >
                <div className="min-w-0">
                  <p
                    className={cn(
                      "truncate text-sm font-medium",
                      isDashboard && "text-[#0f2040]",
                    )}
                  >
                    {member.email}
                  </p>
                  <p className={cn("text-xs", mutedText)}>
                    Joined {formatDate(member.joinedAt)}
                  </p>
                </div>
                <Button
                  variant={isDashboard ? "outline" : "destructive"}
                  size="sm"
                  className={cn("w-full sm:w-auto", dangerBtn)}
                  onClick={() => void revokeMember(member.userId)}
                  disabled={submitting}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {(() => {
        const openInvites = dashboard.pendingInvites.filter(
          (pending) => !pending.creditPending && !pending.billingPending,
        );
        const confirmedTransfers = dashboard.pendingInvites.filter(
          (pending) => pending.creditPending || pending.billingPending,
        );

        return (
          <>
            {openInvites.length > 0 ? (
              <div className="space-y-2">
                <h3 className={headingText}>
                  Pending invites
                  {chargeOnAccept ? (
                    <span className={cn("ml-1 font-normal", mutedText)}>
                      (sending is free)
                    </span>
                  ) : null}
                </h3>
                <ul className="space-y-2">
                  {openInvites.map((pending) => (
                    <li
                      key={pending.id}
                      className={cn(
                        "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between",
                        rowCard,
                      )}
                    >
                      <div className="min-w-0">
                        <p
                          className={cn(
                            "truncate text-sm font-medium",
                            isDashboard && "text-[#0f2040]",
                          )}
                        >
                          {pending.email}
                        </p>
                        <p className={cn("text-xs", mutedText)}>
                          Expires {formatDate(pending.expiresAt)}
                        </p>
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                        <Button
                          variant="outline"
                          size="sm"
                          className={cn("w-full sm:w-auto", outlineBtn)}
                          onClick={() => void resendInvite(pending.id)}
                          disabled={submitting}
                        >
                          {submittingAction === `resend:${pending.id}`
                            ? "Resending…"
                            : "Resend"}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className={cn("w-full sm:w-auto", outlineBtn)}
                          onClick={() => void cancelInvite(pending.id)}
                          disabled={submitting}
                        >
                          {submittingAction === `cancel:${pending.id}`
                            ? "Cancelling…"
                            : "Cancel"}
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {confirmedTransfers.length > 0 ? (
              <div className="space-y-2">
                <h3 className={headingText}>Confirmed transfers</h3>
                <ul className="space-y-2">
                  {confirmedTransfers.map((pending) => (
                    <li
                      key={pending.id}
                      className={cn(
                        "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between",
                        rowCard,
                      )}
                    >
                      <div className="min-w-0">
                        <p
                          className={cn(
                            "truncate text-sm font-medium",
                            isDashboard && "text-[#0f2040]",
                          )}
                        >
                          {pending.email}
                        </p>
                        <p className={cn("text-xs", mutedText)}>
                          {pending.billingPending
                            ? "Accepted · completing membership billing"
                            : pending.billingDeferredUntil
                              ? `Accepted · their current plan stays active through ${formatDate(
                                  pending.billingDeferredUntil,
                                )}`
                              : "Accepted · their current paid time is being applied first"}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className={cn("w-full sm:w-auto", outlineBtn)}
                        onClick={() => void cancelInvite(pending.id)}
                        disabled={submitting}
                      >
                        Cancel
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        );
      })()}

      {dashboard.revokedInvites && dashboard.revokedInvites.length > 0 ? (
        <div className="space-y-2">
          <h3 className={headingText}>Cancelled invites</h3>
          <ul className="space-y-2">
            {dashboard.revokedInvites.map((revoked) => (
              <li key={revoked.id} className={rowCard}>
                <p
                  className={cn(
                    "truncate text-sm font-medium",
                    isDashboard && "text-[#0f2040]",
                  )}
                >
                  {revoked.email}
                </p>
                {revoked.revokedAt ? (
                  <p className={cn("text-xs", mutedText)}>
                    Cancelled {formatDate(revoked.revokedAt)}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
