import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Gift, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { getSessionToken, previewFirstYearOfferClaim } from "@/auth/backend";
import type { FirstYearOfferPreview } from "@/auth/backend";
import { buildSignInUrl } from "@/auth/post-login-redirect";
import { storeFirstYearOfferToken } from "@/auth/first-year-offer";
import { marketingSiteUrl } from "@/lib/site-urls";

export default function FirstYearOfferClaim() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const token = searchParams.get("token")?.trim() ?? "";
  const [preview, setPreview] = useState<FirstYearOfferPreview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }
    storeFirstYearOfferToken(token);
    let cancelled = false;
    void previewFirstYearOfferClaim(token)
      .then((result) => {
        if (!cancelled) setPreview(result);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const startCheckout = () => {
    if (!token) return;
    storeFirstYearOfferToken(token);
    if (!user || !getSessionToken()) {
      navigate(
        buildSignInUrl({
          redirect: `/offer/first-year?token=${encodeURIComponent(token)}`,
        }),
      );
      return;
    }
    navigate("/subscribe");
  };

  const annual = preview?.annualPrice ?? 79.99;
  const discountedAnnual = preview?.discountedAnnualPrice ?? 40;
  const monthly = preview?.monthlyPrice ?? 9.99;
  const discountedMonthly = preview?.discountedMonthlyPrice ?? 5;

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
          ) : !token || !preview?.eligible ? (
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
                monthly or annual. Monthly is ${discountedMonthly.toFixed(2)}/month
                instead of ${monthly.toFixed(2)}/month for the first 12 months.
                Annual is ${discountedAnnual.toFixed(2)} instead of $
                {annual.toFixed(2)} for the first year. After that, billing
                returns to the standard price.
              </p>
              <p className="mb-8 text-[13px] text-[#627086]">
                You will not be charged until the trial ends.
              </p>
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
