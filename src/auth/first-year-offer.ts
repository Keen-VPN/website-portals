const STORAGE_KEY = "keenvpn_first_year_offer_token";

export function storeFirstYearOfferToken(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return false;
  try {
    sessionStorage.setItem(STORAGE_KEY, trimmed);
    return true;
  } catch {
    return false;
  }
}

export function getFirstYearOfferToken(): string | null {
  try {
    const token = sessionStorage.getItem(STORAGE_KEY)?.trim();
    return token || null;
  } catch {
    return null;
  }
}

export function clearFirstYearOfferToken(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Site data is blocked. Checkout continues without a saved offer token.
  }
}

export function firstYearOfferCancelAmounts(preview: {
  billingPeriod?: "month" | "year" | null;
  price?: number;
  discountedPrice?: number;
  monthlyPrice?: number;
  discountedMonthlyPrice?: number;
  annualPrice: number;
  discountedAnnualPrice: number;
}): { monthly: boolean; price: number; discounted: number } | null {
  const monthly = preview.billingPeriod === "month";
  const price =
    preview.price ?? (monthly ? preview.monthlyPrice : preview.annualPrice);
  const discounted =
    preview.discountedPrice ??
    (monthly ? preview.discountedMonthlyPrice : preview.discountedAnnualPrice);
  if (typeof price !== "number" || typeof discounted !== "number") {
    return null;
  }
  return { monthly, price, discounted };
}

export function firstYearOfferClaimAmounts(preview: {
  annualPrice: number;
  discountedAnnualPrice: number;
  monthlyPrice?: number;
  discountedMonthlyPrice?: number;
}): {
  annual: number;
  discountedAnnual: number;
  monthly: number;
  discountedMonthly: number;
} | null {
  if (
    typeof preview.annualPrice !== "number" ||
    typeof preview.discountedAnnualPrice !== "number" ||
    typeof preview.monthlyPrice !== "number" ||
    typeof preview.discountedMonthlyPrice !== "number"
  ) {
    return null;
  }
  return {
    annual: preview.annualPrice,
    discountedAnnual: preview.discountedAnnualPrice,
    monthly: preview.monthlyPrice,
    discountedMonthly: preview.discountedMonthlyPrice,
  };
}
