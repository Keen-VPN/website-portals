import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Gift, Loader2 } from "lucide-react";
import { getSessionToken, previewFirstYearOfferClaim } from "@/auth/backend";
import type { FirstYearOfferPreview } from "@/auth/backend";
import { buildSignInUrl } from "@/auth/post-login-redirect";
import {
  clearFirstYearOfferToken,
  firstYearOfferClaimAmounts,
  getFirstYearOfferToken,
  storeFirstYearOfferToken,
} from "@/auth/first-year-offer";
import { formatCurrency } from "@/lib/subscription-history-api";
import { marketingSiteUrl } from "@/lib/site-urls";

export default function FirstYearOfferClaim() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get("token")?.trim() ?? "";
  const [preview, setPreview] = useState<FirstYearOfferPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryCount, setRetryCount] = useState(0);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void previewFirstYearOfferClaim(token)
      .then((result) => {
        if (cancelled) return;
        setPreview(result);
        if (
          !result.eligible &&
          result.reason !== "unavailable" &&
          getFirstYearOfferToken() === token
        ) {
          clearFirstYearOfferToken();
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, retryCount]);

  const startCheckout = () => {
    if (!token || !preview?.eligible) return;
    if (!storeFirstYearOfferToken(token)) {
      setStorageError(true);
      return;
    }
    setStorageError(false);
    if (!getSessionToken()) {
      navigate(
        buildSignInUrl({
          redirect: `/offer/first-year?token=${encodeURIComponent(token)}`,
        }),
      );
      return;
    }
    navigate("/subscribe");
  };

  const amounts = preview ? firstYearOfferClaimAmounts(preview) : null;
  const currency = preview?.currency || "USD";
  const previewFailed = preview?.reason === "unavailable";
  const offerReady = Boolean(token && preview?.eligible && amounts);

  return (
    <div className="flex min-h-screen flex-col bg-[#f5f7fb] px-4 py-10 text-[#0f2040]">
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col">
        <a
          href={marketingSiteUrl()}
          aria-label="KeenVPN home"
          className="mb-8 inline-flex items-center gap-2.5 self-start rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0f2040] focus-visible:ring-offset-4 focus-visible:ring-offset-[#f5f7fb]"
        >
          <img src="/logo.png" alt="" className="h-10 w-10" />
          <span className="text-xl font-bold tracking-[-0.035em]">KeenVPN</span>
        </a>
        <div className="rounded-[16px] border border-[#e3e8f0] bg-white p-6 text-center shadow-[0px_12px_30px_rgba(15,32,64,0.08)] sm:p-8">
          <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-[#e6f9f0]">
            <Gift className="h-7 w-7 text-[#159653]" />
          </div>
          {loading ? (
            <div className="flex items-center justify-center gap-2 text-[#627086]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Checking your offer…
            </div>
          ) : previewFailed ? (
            <>
              <h1 className="mb-3 text-[22px] font-semibold tracking-[-0.3px] text-[#0f2040]">
                Could not check this offer
              </h1>
              <p className="mb-8 text-[14px] leading-relaxed text-[#627086]">
                Please try again. Your offer link is still valid if you were
                sent one.
              </p>
              <button
                type="button"
                onClick={() => setRetryCount((count) => count + 1)}
                className="inline-flex h-10 w-full items-center justify-center rounded-[8px] bg-[#0f2040] text-[14px] font-semibold text-white transition-opacity hover:opacity-90"
              >
                Try again
              </button>
            </>
          ) : !offerReady || !amounts ? (
            <>
              <h1 className="mb-3 text-[22px] font-semibold tracking-[-0.3px] text-[#0f2040]">
                This offer is no longer available
              </h1>
              <p className="mb-8 text-[14px] leading-relaxed text-[#627086]">
                You can still start a KeenVPN free trial from the subscription page.
              </p>
              <Link
                to="/subscribe"
                className="inline-flex h-10 w-full items-center justify-center rounded-[8px] bg-[#0f2040] text-[14px] font-semibold text-white transition-opacity hover:opacity-90"
              >
                View plans
              </Link>
            </>
          ) : (
            <>
              <h1 className="mb-3 text-[22px] font-semibold tracking-[-0.3px] text-[#0f2040]">
                50% off your first year
              </h1>
              <p className="mb-4 text-[14px] leading-relaxed text-[#627086]">
                Start your free trial and get 50% off your first year. Choose
                monthly or annual. Monthly is{" "}
                {formatCurrency(amounts.discountedMonthly, currency)}/month
                instead of {formatCurrency(amounts.monthly, currency)}/month for
                the first 12 months. Annual is{" "}
                {formatCurrency(amounts.discountedAnnual, currency)}/year instead
                of {formatCurrency(amounts.annual, currency)}/year for the first
                year. After that, billing returns to the standard price.
              </p>
              <p className="mb-8 text-[13px] text-[#627086]">
                You will not be charged until the trial ends.
              </p>
              {storageError ? (
                <p role="alert" className="mb-4 text-[13px] text-[#d14343]">
                  This browser blocked saving the offer. Allow site data for
                  KeenVPN, then try again.
                </p>
              ) : null}
              <button
                type="button"
                onClick={startCheckout}
                className="inline-flex h-10 w-full items-center justify-center rounded-[8px] bg-[#0f2040] text-[14px] font-semibold text-white transition-opacity hover:opacity-90"
              >
                Claim 50% off and start trial
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
