import { canStartFreeTrial } from "@/lib/subscription-cta";
import type { TrialData } from "@/auth/types";

const DISMISS_PREFIX = "keenvpn.free-trial-welcome.";
const TRIAL_WELCOME_SESSION_KEY = "keenvpn.trial-welcome-session";

type EntitlementsStatus = "idle" | "loading" | "ready" | "error";
type SubscriptionState = { status: string } | string | null | undefined;

export type SignupSourcePromptDecision = "wait" | "defer" | "prompt" | "skip";

function dismissKey(userId: string): string {
  return `${DISMISS_PREFIX}${userId}`;
}

export function freeTrialWelcomeDismissed(userId: string): boolean {
  try {
    return localStorage.getItem(dismissKey(userId)) === "1";
  } catch {
    return false;
  }
}

export function rememberFreeTrialWelcomeDismissed(userId: string): void {
  try {
    localStorage.setItem(dismissKey(userId), "1");
  } catch {
    /* storage blocked */
  }
}

export function markTrialWelcomeSession(userId: string): void {
  try {
    sessionStorage.setItem(TRIAL_WELCOME_SESSION_KEY, userId);
  } catch {
    /* storage blocked */
  }
}

export function isTrialWelcomeSession(userId: string): boolean {
  try {
    return sessionStorage.getItem(TRIAL_WELCOME_SESSION_KEY) === userId;
  } catch {
    return false;
  }
}

export function clearTrialWelcomeSession(): void {
  try {
    sessionStorage.removeItem(TRIAL_WELCOME_SESSION_KEY);
  } catch {
    /* storage blocked */
  }
}

export function decideSignupSourcePrompt(input: {
  shouldPrompt: boolean;
  keenUserId: string | null;
  entitlementsStatus: EntitlementsStatus;
  user: unknown;
  subscription: SubscriptionState;
  trial: TrialData | null | undefined;
}): SignupSourcePromptDecision {
  if (!input.shouldPrompt) return "skip";
  if (!input.keenUserId) return "wait";
  if (
    input.entitlementsStatus === "idle" ||
    input.entitlementsStatus === "loading"
  ) {
    return "wait";
  }

  const trialWelcomePending =
    input.entitlementsStatus === "ready" &&
    Boolean(input.user) &&
    canStartFreeTrial(input.user, input.subscription, input.trial) &&
    !freeTrialWelcomeDismissed(input.keenUserId);

  if (trialWelcomePending || isTrialWelcomeSession(input.keenUserId)) {
    return "defer";
  }

  return "prompt";
}
