const STORAGE_KEY = "keenvpn_first_year_offer_token";

export function storeFirstYearOfferToken(token: string): void {
  const trimmed = token.trim();
  if (!trimmed) return;
  sessionStorage.setItem(STORAGE_KEY, trimmed);
}

export function getFirstYearOfferToken(): string | null {
  const token = sessionStorage.getItem(STORAGE_KEY)?.trim();
  return token || null;
}

export function clearFirstYearOfferToken(): void {
  sessionStorage.removeItem(STORAGE_KEY);
}
