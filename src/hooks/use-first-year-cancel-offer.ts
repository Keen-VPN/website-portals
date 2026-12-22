import { useState } from "react";
import { getSessionToken } from "@/auth";
import {
  acceptCancelFirstYearOffer,
  declineCancelFirstYearOffer,
  previewCancelFirstYearOffer,
  type FirstYearOfferPreview,
} from "@/auth/backend";
import { firstYearOfferCancelAmounts } from "@/auth/first-year-offer";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";

export function useFirstYearCancelOffer({
  enabled,
  onCancel,
}: {
  enabled: boolean;
  onCancel: () => boolean | undefined | Promise<boolean | undefined>;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerPreview, setOfferPreview] = useState<FirstYearOfferPreview | null>(
    null,
  );
  const [offerLoading, setOfferLoading] = useState(false);
  const [acceptingOffer, setAcceptingOffer] = useState(false);
  const [decliningOffer, setDecliningOffer] = useState(false);
  const { toast } = useToast();
  const { refreshSubscription } = useAuth();

  const handleConfirmCancel = async () => {
    const result = await Promise.resolve(onCancel());
    if (result !== false) {
      setConfirmOpen(false);
    }
  };

  const openCancelFlow = async () => {
    const token = getSessionToken();
    if (token && enabled) {
      setOfferLoading(true);
      const preview = await previewCancelFirstYearOffer(token);
      setOfferLoading(false);
      if (preview?.eligible && firstYearOfferCancelAmounts(preview)) {
        setOfferPreview(preview);
        setOfferOpen(true);
        return;
      }
    }
    setConfirmOpen(true);
  };

  const handleAcceptOffer = async () => {
    const token = getSessionToken();
    if (!token) return;
    setAcceptingOffer(true);
    const result = await acceptCancelFirstYearOffer(token);
    setAcceptingOffer(false);
    if (!result.success) {
      toast({
        title: "Offer unavailable",
        description: result.error || "Please try again.",
        variant: "destructive",
      });
      return;
    }
    setOfferOpen(false);
    await refreshSubscription();
    toast({
      title: "50% off saved",
      description:
        result.message ||
        "Your free trial stays active, and you will not be charged today.",
    });
  };

  const handleDeclineOffer = async () => {
    const token = getSessionToken();
    setDecliningOffer(true);
    if (token) {
      await declineCancelFirstYearOffer(token);
    }
    const result = await Promise.resolve(onCancel());
    setDecliningOffer(false);
    if (result !== false) {
      setOfferOpen(false);
    }
  };

  return {
    confirmOpen,
    setConfirmOpen,
    offerOpen,
    setOfferOpen,
    offerPreview,
    offerLoading,
    acceptingOffer,
    decliningOffer,
    openCancelFlow,
    handleConfirmCancel,
    handleAcceptOffer,
    handleDeclineOffer,
  };
}
