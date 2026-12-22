import { useEffect, useRef, type RefObject } from "react";

export const DASHBOARD_DIALOG_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

type InitialFocus = "first" | "editable" | "textarea";

interface UseDashboardDialogFocusOptions {
  open: boolean;
  dialogRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  /** Re-run the trap when dialog content changes, such as a thank-you state. */
  focusKey?: unknown;
  lockScroll?: boolean;
  restoreFocus?: boolean;
  initialFocus?: InitialFocus;
}

function isRenderedFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute("disabled") || el.tabIndex === -1) return false;
  if (el.closest("[hidden], [aria-hidden='true']")) return false;

  let node: HTMLElement | null = el;
  while (node) {
    const style = window.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
    node = node.parentElement;
  }
  return true;
}

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(DASHBOARD_DIALOG_FOCUSABLE_SELECTOR),
  ).filter(isRenderedFocusable);
}

function resolveInitialFocus(
  root: HTMLElement,
  initialFocus: InitialFocus,
): HTMLElement {
  if (initialFocus === "editable") {
    const editable = Array.from(
      root.querySelectorAll<HTMLElement>(
        "input:not([readonly]):not([disabled]), textarea:not([readonly]):not([disabled])",
      ),
    ).find(isRenderedFocusable);
    if (editable) return editable;
  }
  if (initialFocus === "textarea") {
    const textarea = Array.from(
      root.querySelectorAll<HTMLElement>("textarea:not([disabled])"),
    ).find(isRenderedFocusable);
    if (textarea) return textarea;
  }
  return getFocusableElements(root)[0] ?? root;
}

/** Shared focus trap, Escape handling, and optional scroll lock for dashboard dialogs. */
export function useDashboardDialogFocus({
  open,
  dialogRef,
  onClose,
  focusKey,
  lockScroll = true,
  restoreFocus = true,
  initialFocus = "first",
}: UseDashboardDialogFocusOptions): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const previousOverflow = document.body.style.overflow;
    if (lockScroll) {
      document.body.style.overflow = "hidden";
    }

    const focusInitial = () => {
      const root = dialogRef.current;
      if (!root) return;
      resolveInitialFocus(root, initialFocus).focus();
    };
    const focusTimer = window.setTimeout(focusInitial, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const root = dialogRef.current;
      if (!root) return;
      const focusables = getFocusableElements(root);
      if (focusables.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || active === root || !root.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      if (lockScroll) {
        document.body.style.overflow = previousOverflow;
      }
      window.removeEventListener("keydown", onKeyDown);
      if (restoreFocus) {
        previousFocusRef.current?.focus();
        previousFocusRef.current = null;
      }
    };
  }, [dialogRef, focusKey, initialFocus, lockScroll, open, restoreFocus]);
}
