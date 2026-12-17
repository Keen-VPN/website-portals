import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import {
  ArrowRight,
  Check,
  MessageSquare,
  Paperclip,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  readFeedbackImage,
  screenshotName,
  submitCeoFeedback,
  type CeoFeedbackImage,
} from "@/lib/ceo-feedback";

const MAX_CHARACTERS = 1000;
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function CeoFeedbackDialog() {
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const launchRef = useRef<HTMLButtonElement>(null);
  const attachRequest = useRef(0);
  const closeRef = useRef<() => void>(() => undefined);
  const skipLaunchFocus = useRef(true);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [image, setImage] = useState<CeoFeedbackImage | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSend = !sending && !attaching && message.trim().length > 0;

  const reset = () => {
    attachRequest.current += 1;
    setMessage("");
    setImage(null);
    setAttaching(false);
    setError(null);
    setSent(false);
    setSending(false);
  };

  const close = () => {
    if (sending) return;
    reset();
    setOpen(false);
  };

  const attachFile = async (file: File | null | undefined) => {
    if (!file) return;
    const requestId = attachRequest.current + 1;
    attachRequest.current = requestId;
    setAttaching(true);
    setError(null);
    try {
      const next = await readFeedbackImage(file);
      if (attachRequest.current !== requestId) return;
      setImage(next);
    } catch (err) {
      if (attachRequest.current !== requestId) return;
      setError(err instanceof Error ? err.message : "That image could not be opened.");
    } finally {
      if (attachRequest.current === requestId) setAttaching(false);
    }
  };

  const onPaste = (event: ClipboardEvent) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (!item.type.startsWith("image/")) continue;
      const file = item.getAsFile();
      if (!file) continue;
      event.preventDefault();
      const named =
        file.name && file.name !== "image.png"
          ? file
          : new File([file], screenshotName(file.type || item.type), {
              type: file.type || item.type,
            });
      void attachFile(named);
      return;
    }
  };

  const send = async () => {
    const trimmed = message.trim();
    if (!trimmed || sending || attaching) return;
    setSending(true);
    setError(null);
    try {
      await submitCeoFeedback({
        message: trimmed,
        name: user?.displayName,
        email: user?.email,
        image,
      });
      setSent(true);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? "Feedback could not be sent. Check your connection and try again."
          : err instanceof Error
            ? err.message
            : "Feedback could not be sent. Check your connection and try again.",
      );
    } finally {
      setSending(false);
    }
  };

  closeRef.current = close;

  useEffect(() => {
    if (!open) return;

    const focusInitial = () => {
      const root = dialogRef.current;
      if (!root) return;
      const preferred =
        root.querySelector<HTMLElement>("textarea:not([disabled])") ??
        root.querySelector<HTMLElement>("button:not([disabled])") ??
        root;
      preferred.focus();
    };
    const focusTimer = window.setTimeout(focusInitial, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => !el.hasAttribute("disabled") && el.tabIndex !== -1);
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
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, sent]);

  useEffect(() => {
    if (skipLaunchFocus.current) {
      skipLaunchFocus.current = false;
      return;
    }
    if (!open) launchRef.current?.focus();
  }, [open]);

  return (
    <>
      {!open && (
        <button
          ref={launchRef}
          type="button"
          onClick={() => setOpen(true)}
          className="ceo-feedback-launch fixed bottom-5 right-4 z-40 rounded-xl border border-[#d7deea] bg-white px-4 py-2.5 text-[13px] font-semibold text-[#0f2040] shadow-[0_8px_24px_rgba(15,32,64,0.12)] transition hover:bg-[#f7f9fc] sm:bottom-6 sm:right-6"
        >
          Feedback to CEO
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-50" onPaste={onPaste}>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close feedback"
            className="absolute inset-0 bg-[#0f2040]/20"
            onClick={close}
          />
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ceo-feedback-title"
            tabIndex={-1}
            className="ceo-feedback-card absolute inset-x-3 bottom-3 flex max-h-[calc(100vh-24px)] flex-col overflow-hidden rounded-[22px] border border-[#e6ebf2] bg-white shadow-[0_24px_60px_rgba(15,32,64,0.18)] sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[420px]"
          >
            {sent ? (
              <div className="relative px-6 pb-7 pt-5 text-center">
                <button
                  type="button"
                  onClick={close}
                  aria-label="Close"
                  className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full text-[#627086] hover:bg-[#f3f6fa]"
                >
                  <X className="h-4 w-4" />
                </button>
                <div className="mx-auto mt-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#e7f7ef]">
                  <Check className="h-8 w-8 text-[#1f9d5a]" strokeWidth={2.5} />
                </div>
                <h2
                  id="ceo-feedback-title"
                  className="mt-4 text-[22px] font-bold tracking-[-0.3px] text-[#071f3f]"
                >
                  Thank you for sharing!
                </h2>
                <p className="mx-auto mt-2 max-w-[320px] text-[14px] leading-6 text-[#627086]">
                  Your feedback has been sent to our CEO. Thank you for helping
                  us make KeenVPN better.
                </p>
                <button
                  type="button"
                  onClick={close}
                  className="mt-6 rounded-lg bg-[#0c1b33] px-6 py-2.5 text-[14px] font-semibold text-white hover:bg-[#13284a]"
                >
                  Done
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-start gap-3 px-5 pb-4 pt-5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#fff1e6] text-[#ed7d36]">
                    <MessageSquare className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold tracking-[0.08em] text-[#ed7d36]">
                      WE&apos;RE LISTENING
                    </p>
                    <h2
                      id="ceo-feedback-title"
                      className="mt-0.5 text-[20px] font-bold tracking-[-0.3px] text-[#071f3f]"
                    >
                      Feedback to CEO
                    </h2>
                    <p className="mt-1 text-[13px] leading-5 text-[#627086]">
                      Have an idea or something we could do better? Tell us
                      directly.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={close}
                    disabled={sending}
                    aria-label="Close"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#627086] hover:bg-[#f3f6fa] disabled:opacity-50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="h-px bg-[#e8edf4]" />

                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                  <label
                    htmlFor="ceo-feedback-message"
                    className="text-[13px] font-semibold text-[#0f2040]"
                  >
                    Your feedback{" "}
                    <span className="text-[#d14343]" aria-hidden>
                      *
                    </span>
                  </label>
                  <div className="relative mt-2">
                    <textarea
                      id="ceo-feedback-message"
                      value={message}
                      maxLength={MAX_CHARACTERS}
                      required
                      rows={5}
                      placeholder="Share an idea, report something frustrating, or tell us what would make KeenVPN better..."
                      onChange={(event) =>
                        setMessage(event.target.value.slice(0, MAX_CHARACTERS))
                      }
                      className="w-full resize-none rounded-xl border border-[#d9e1ec] bg-[#fbfcfe] px-3.5 pb-8 pt-3 text-[14px] leading-6 text-[#0f2040] outline-none placeholder:text-[#8b97a8] focus:border-[#7aa2e3]"
                    />
                    <p
                      aria-live="polite"
                      className="pointer-events-none absolute bottom-2.5 right-3 text-[12px] font-medium tabular-nums text-[#8b97a8]"
                    >
                      {message.length} / {MAX_CHARACTERS}
                    </p>
                  </div>

                  {image && (
                    <div className="mt-3 flex items-center gap-2 text-[13px] text-[#627086]">
                      <Check className="h-3.5 w-3.5 shrink-0 text-[#1f9d5a]" />
                      <span className="min-w-0 flex-1 truncate">
                        Attached: {image.filename}
                      </span>
                      <button
                        type="button"
                        onClick={() => setImage(null)}
                        disabled={sending}
                        aria-label="Remove attachment"
                        className="rounded-md p-1 text-[#627086] hover:bg-[#f3f6fa] hover:text-[#0f2040] disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  {error && (
                    <p className="mt-3 text-[13px] font-medium text-[#c53636]" role="alert">
                      {error}
                    </p>
                  )}
                </div>

                <div className="h-px bg-[#e8edf4]" />

                <div className="flex items-center gap-2 px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => void send()}
                    disabled={!canSend}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0c1b33] px-4 text-[14px] font-semibold text-white hover:bg-[#13284a] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {sending ? "Sending..." : "Send feedback"}
                    {!sending && <ArrowRight className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending || attaching}
                    aria-label="Attach an image"
                    className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#d9e1ec] text-[#0f2040] hover:bg-[#f7f9fc] disabled:opacity-50"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    className="hidden"
                    onChange={(event) => {
                      void attachFile(event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                  <div className="flex-1" />
                  <button
                    type="button"
                    onClick={close}
                    disabled={sending}
                    className="h-10 rounded-lg border border-[#d9e1ec] bg-white px-4 text-[14px] font-semibold text-[#0f2040] hover:bg-[#f7f9fc] disabled:opacity-50"
                  >
                    Discard
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <style>{`
        @media (prefers-color-scheme: dark) {
          html:not(.dashboard-light) .ceo-feedback-launch,
          html.dark .ceo-feedback-launch {
            background: #1a202b;
            color: #f4f7fb;
            border-color: rgba(255,255,255,0.1);
          }
          html:not(.dashboard-light) .ceo-feedback-card,
          html.dark .ceo-feedback-card {
            background: #1c222c;
            border-color: rgba(255,255,255,0.08);
            color: #f4f7fb;
          }
          html:not(.dashboard-light) .ceo-feedback-card h2,
          html.dark .ceo-feedback-card h2,
          html:not(.dashboard-light) .ceo-feedback-card label,
          html.dark .ceo-feedback-card label {
            color: #f4f7fb;
          }
          html:not(.dashboard-light) .ceo-feedback-card textarea,
          html.dark .ceo-feedback-card textarea {
            background: #12161d;
            color: #f4f7fb;
            border-color: rgba(255,255,255,0.12);
          }
        }
      `}</style>
    </>
  );
}
