import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Shield, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { canStartFreeTrial } from "@/lib/subscription-cta";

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
  const { user, keenUserId, subscription, trial, loading } = useAuth();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const accountId = keenUserId || user?.uid || "";

  useEffect(() => {
    if (loading || !user || !accountId) {
      setOpen(false);
      return;
    }
    if (!canStartFreeTrial(user, subscription, trial)) {
      setOpen(false);
      return;
    }
    setOpen(!wasDismissed(accountId));
  }, [accountId, loading, subscription, trial, user]);

  const close = useCallback(() => {
    if (accountId) rememberDismissed(accountId);
    setOpen(false);
  }, [accountId]);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close, open]);

  const startTrial = () => {
    close();
    navigate("/subscription?tab=plans");
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4">
      <button
        type="button"
        aria-label="Close free trial offer"
        className="absolute inset-0 bg-[#0f2040]/35"
        onClick={close}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="free-trial-welcome-title"
        tabIndex={-1}
        className="relative w-full max-w-[420px] rounded-[22px] bg-white px-6 pb-6 pt-8 shadow-[0_24px_60px_rgba(15,32,64,0.2)] outline-none sm:px-8"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full text-[#8b97a8] hover:bg-[#f3f6fa]"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#eef3fb] text-[#0f2040]">
          <Shield className="h-7 w-7" />
        </div>
        <h2
          id="free-trial-welcome-title"
          className="mt-5 text-center text-[26px] font-bold leading-tight tracking-[-0.4px] text-[#071f3f]"
        >
          Unlock the full KeenVPN experience
        </h2>
        <p className="mx-auto mt-3 max-w-[320px] text-center text-[14px] leading-6 text-[#627086]">
          Your free account is ready. Start your VPN free trial and enjoy a more
          private and secure online experience.
        </p>

        <div className="my-5 h-px bg-[#e8edf4]" />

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
          className="mt-6 h-12 w-full rounded-[10px] bg-[#0f2040] text-[15px] font-semibold text-white hover:bg-[#13284a]"
        >
          Start free trial
        </button>
        <button
          type="button"
          onClick={close}
          className="mt-3 h-12 w-full rounded-[10px] border border-[#dbe2ec] bg-white text-[15px] font-semibold text-[#0f2040] hover:bg-[#f5f7fb]"
        >
          Maybe later
        </button>
        <p className="mt-4 text-center text-[12px] leading-5 text-[#8b97a8]">
          You can still access free class action notifications without a VPN
          subscription.
        </p>
      </div>
    </div>
  );
}
