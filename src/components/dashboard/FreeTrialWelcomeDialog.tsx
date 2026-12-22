import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Check, Shield, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useDashboardDialogFocus } from "@/hooks/use-dashboard-dialog-focus";
import {
  canStartFreeTrial,
  subscriptionEntitlementsReady,
} from "@/lib/subscription-cta";

const DISMISS_PREFIX = "keenvpn.free-trial-welcome.";

function dismissKey(userId: string): string {
  return `${DISMISS_PREFIX}${userId}`;
}

function wasDismissed(userId: string): boolean {
  try {
    return localStorage.getItem(dismissKey(userId)) === "1";
  } catch {
    return false;
  }
}

function rememberDismissed(userId: string): void {
  try {
    localStorage.setItem(dismissKey(userId), "1");
  } catch {
    /* storage blocked */
  }
}

const BENEFITS = [
  "Secure and encrypted browsing",
  "Access global VPN server locations",
  "Explore premium VPN features",
];

export default function FreeTrialWelcomeDialog() {
  const navigate = useNavigate();
  const {
    user,
    keenUserId,
    subscription,
    trial,
    loading,
    entitlementsStatus,
    accountSetupPending,
  } = useAuth();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (
      loading ||
      !user ||
      !keenUserId ||
      accountSetupPending ||
      !subscriptionEntitlementsReady(entitlementsStatus)
    ) {
      setOpen(false);
      return;
    }
    if (!canStartFreeTrial(user, subscription, trial)) {
      setOpen(false);
      return;
    }
    setOpen(!wasDismissed(keenUserId));
  }, [
    accountSetupPending,
    entitlementsStatus,
    keenUserId,
    loading,
    subscription,
    trial,
    user,
  ]);

  const close = useCallback(() => {
    if (keenUserId) rememberDismissed(keenUserId);
    setOpen(false);
  }, [keenUserId]);

  useDashboardDialogFocus({
    open,
    dialogRef,
    onClose: close,
  });

  const startTrial = () => {
    close();
    navigate("/subscription?tab=plans");
  };

  if (!open) return null;

  return createPortal(
    <div className="pointer-events-auto fixed inset-0 z-[220] flex items-end justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] sm:items-center sm:px-4 sm:pb-4 sm:pt-4">
      <button
        type="button"
        aria-label="Close free trial offer"
        className="absolute inset-0 cursor-pointer bg-[#0f2040]/35"
        onClick={close}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="free-trial-welcome-title"
        tabIndex={-1}
        className="relative max-h-[min(calc(100dvh_-_1.5rem),720px)] w-full max-w-[420px] overflow-y-auto overscroll-contain rounded-[22px] bg-white px-5 pb-5 pt-7 shadow-[0_24px_60px_rgba(15,32,64,0.2)] outline-none sm:px-8 sm:pb-6 sm:pt-8"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute right-3 top-3 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#8b97a8] hover:bg-[#f3f6fa] sm:right-4 sm:top-4 sm:h-8 sm:w-8"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eef3fb] text-[#0f2040] sm:h-14 sm:w-14">
          <Shield className="h-6 w-6 sm:h-7 sm:w-7" />
        </div>
        <h2
          id="free-trial-welcome-title"
          className="mt-4 text-center text-[22px] font-bold leading-tight tracking-[-0.4px] text-[#071f3f] sm:mt-5 sm:text-[26px]"
        >
          Unlock the full KeenVPN experience
        </h2>
        <p className="mx-auto mt-3 max-w-[320px] text-center text-[14px] leading-6 text-[#627086]">
          Your free account is ready. Start your VPN free trial and enjoy a more
          private and secure online experience.
        </p>

        <div className="my-4 h-px bg-[#e8edf4] sm:my-5" />

        <ul className="space-y-3">
          {BENEFITS.map((benefit) => (
            <li key={benefit} className="flex items-center gap-3 text-[14px] text-[#0f2040]">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#e7f7ef] text-[#1f9d5a]">
                <Check className="h-3.5 w-3.5" strokeWidth={3} />
              </span>
              {benefit}
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={startTrial}
          className="mt-5 h-12 w-full cursor-pointer rounded-[10px] bg-[#0f2040] text-[15px] font-semibold text-white hover:bg-[#13284a] sm:mt-6"
        >
          Start free trial
        </button>
        <button
          type="button"
          onClick={close}
          className="mt-3 h-12 w-full cursor-pointer rounded-[10px] border border-[#dbe2ec] bg-white text-[15px] font-semibold text-[#0f2040] hover:bg-[#f5f7fb]"
        >
          Maybe later
        </button>
        <p className="mt-4 text-center text-[12px] leading-5 text-[#8b97a8]">
          You can still access free class action notifications without a VPN
          subscription.
        </p>
      </div>
    </div>,
    document.body,
  );
}
