import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Gift, Loader2, X } from "lucide-react";
import type { FirstYearOfferPreview } from "@/auth/backend";
import { firstYearOfferCancelAmounts } from "@/auth/first-year-offer";
import { formatCurrency } from "@/lib/subscription-history-api";

interface FirstYearOfferDialogProps {
  open: boolean;
  preview: FirstYearOfferPreview | null;
  accepting: boolean;
  declining: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onOpenChange: (open: boolean) => void;
}

export function FirstYearOfferDialog({
  open,
  preview,
  accepting,
  declining,
  onAccept,
  onDecline,
  onOpenChange,
}: FirstYearOfferDialogProps) {
  const busy = accepting || declining;
  const amounts = preview ? firstYearOfferCancelAmounts(preview) : null;
  const currency = preview?.currency || "USD";
  const monthly = amounts?.monthly ?? false;
  const unit = monthly ? "/month" : "/year";
  const priceLabel = amounts
    ? `${formatCurrency(amounts.price, currency)}${unit}`
    : "";
  const discountedLabel = amounts
    ? `${formatCurrency(amounts.discounted, currency)}${unit}`
    : "";
  const trialEnds = preview?.trialEndsAt
    ? new Date(preview.trialEndsAt).toLocaleDateString()
    : null;

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <AlertDialogContent className="dashboard-surface gap-5 border-[#e3e8f0] bg-white p-6 text-[#0f2040] shadow-[0px_16px_40px_rgba(15,32,64,0.16)] sm:rounded-[16px]">
        <button
          type="button"
          aria-label="Close"
          disabled={busy}
          onClick={() => onOpenChange(false)}
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full text-[#627086] hover:bg-[#f3f6fa] disabled:opacity-50"
        >
          <X className="h-4 w-4" />
        </button>
        <AlertDialogHeader className="pr-8">
          <AlertDialogTitle className="flex items-center text-[18px] font-semibold text-[#0f2040]">
            <Gift className="mr-2 h-5 w-5 shrink-0 text-[#159653]" />
            50% off your first year
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-left text-[14px] leading-relaxed text-[#43516a]">
              {amounts ? (
                <p>
                  Keep your free trial and get 50% off your first year. After the
                  trial, you pay{" "}
                  <strong className="font-semibold text-[#0f2040]">
                    {discountedLabel}
                  </strong>{" "}
                  instead of {priceLabel}.{" "}
                  {monthly
                    ? `After 12 months, billing returns to ${priceLabel}.`
                    : `The following year renews at ${priceLabel}.`}
                </p>
              ) : (
                <p>This offer is unavailable right now. Please try again.</p>
              )}
              {trialEnds ? (
                <p>Your trial stays active until {trialEnds}. You will not be charged today.</p>
              ) : (
                <p>Your free trial stays active. You will not be charged today.</p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onDecline}
            className="mt-0 h-9 rounded-[8px] border-[#dbe2ec] bg-white text-[13px] font-semibold text-[#0f2040] hover:bg-[#f5f7fb] hover:text-[#0f2040]"
          >
            {declining ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Continuing…
              </>
            ) : (
              "No thanks, continue cancellation"
            )}
          </Button>
          <Button
            type="button"
            disabled={busy || !amounts}
            onClick={onAccept}
            className="h-9 rounded-[8px] bg-[#159653] text-[13px] font-semibold text-white hover:bg-[#159653]/90"
          >
            {accepting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saving offer…
              </>
            ) : (
              "Keep trial with 50% off"
            )}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
