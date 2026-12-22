import * as React from "react";
import { createPortal } from "react-dom";
import { useDashboardDialogFocus } from "@/hooks/use-dashboard-dialog-focus";
import { cn } from "@/lib/utils";

interface DashboardSlideDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
  /** Optional aria-labelledby target inside the dialog. */
  ariaLabelledBy?: string;
  className?: string;
}

/**
 * Branded dashboard modal without Radix scroll-lock (avoids broken body
 * margin-right on mobile). Implements focus trap + restore manually.
 *
 * Focus lifecycle depends only on `open` so parent re-renders (e.g. typing in
 * AuthEmailCard) do not steal focus mid-keystroke.
 */
export function DashboardSlideDialog({
  open,
  onOpenChange,
  children,
  ariaLabelledBy,
  className,
}: DashboardSlideDialogProps) {
  const [mounted, setMounted] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const onOpenChangeRef = React.useRef(onOpenChange);

  React.useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  useDashboardDialogFocus({
    open,
    dialogRef: contentRef,
    onClose: () => onOpenChangeRef.current(false),
    initialFocus: "editable",
  });

  if (!mounted || !open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[200]" role="presentation">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close dialog"
        className="absolute inset-0 bg-black/40"
        onClick={() => onOpenChangeRef.current(false)}
      />
      <div
        ref={contentRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ariaLabelledBy}
        tabIndex={-1}
        className={cn(
          "absolute inset-x-0 bottom-0 z-[201] flex max-h-[90dvh] w-full min-w-0 flex-col overflow-hidden rounded-t-[16px] bg-white shadow-2xl outline-none",
          "md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-h-[min(92dvh,900px)] md:w-full md:max-w-[606px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[16px]",
          className,
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
