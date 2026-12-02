import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  adminListFreeAccess,
  adminRequestFreeAccess,
  adminRevokeFreeAccess,
  type AdminFreeAccessListItem,
} from "@/auth/backend";
import { useAdminAuth } from "@/contexts/AdminAuthContext";

const DEFAULT_DAYS = 365;

function statusLabel(status: string): string {
  switch (status) {
    case "PENDING":
      return "Pending approval";
    case "APPROVED_PENDING_SIGNUP":
      return "Approved — awaiting signup";
    case "APPROVED_GRANTED":
      return "Active";
    case "DENIED":
      return "Denied";
    case "REVOKED":
      return "Revoked";
    case "EXPIRED":
      return "Expired";
    default:
      return status;
  }
}

function canRevoke(item: AdminFreeAccessListItem): boolean {
  // Legacy complimentary subscriptions are listed only while ACTIVE/TRIALING.
  if (item.kind === "legacy_subscription") {
    const status = item.status.trim().toLowerCase();
    return (
      status === "approved_granted" ||
      status === "active" ||
      status === "trialing"
    );
  }
  return (
    item.status === "PENDING" ||
    item.status === "APPROVED_PENDING_SIGNUP" ||
    item.status === "APPROVED_GRANTED"
  );
}

function invalidateInFlightListLoad(
  loadSequence: { current: number },
  setLoading: (value: boolean) => void,
  setRefreshing: (value: boolean) => void,
): void {
  loadSequence.current += 1;
  setLoading(false);
  setRefreshing(false);
}

function formatWhen(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}

export default function AdminFreeAccess() {
  const { can } = useAdminAuth();
  const canWrite = can("subscriptions.write");

  const [items, setItems] = useState<AdminFreeAccessListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const hasLoaded = useRef(false);
  const loadSequence = useRef(0);

  const [email, setEmail] = useState("");
  const [days, setDays] = useState(String(DEFAULT_DAYS));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const daysNum = Number(days);
  const daysValid =
    Number.isInteger(daysNum) && daysNum >= 1 && daysNum <= 3650;
  const emailValid = email.trim().includes("@");

  const load = useCallback(async () => {
    const requestId = ++loadSequence.current;
    if (hasLoaded.current) setRefreshing(true);
    else setLoading(true);

    const result = await adminListFreeAccess();
    if (requestId !== loadSequence.current) return;

    if (result.ok) {
      setItems(result.data ?? []);
      setError(null);
    } else {
      setError(result.error ?? "Failed to load free access list");
    }
    hasLoaded.current = true;
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void load();
    return () => {
      loadSequence.current += 1;
    };
  }, [load]);

  async function handleRequest() {
    if (!canWrite || !emailValid || !daysValid) return;
    setSaving(true);
    setSuccess(null);
    const result = await adminRequestFreeAccess({
      email: email.trim(),
      days: daysNum,
      note: note.trim() || undefined,
    });
    setSaving(false);
    if (!result.ok || !result.data) {
      setError(result.error ?? "Failed to submit free access request");
      return;
    }
    const created = result.data;
    invalidateInFlightListLoad(loadSequence, setLoading, setRefreshing);
    hasLoaded.current = true;
    setError(null);
    setSuccess(
      `Request submitted for ${created.email}. An approval email was sent to ${created.approverEmail}.`,
    );
    setEmail("");
    setNote("");
    setDays(String(DEFAULT_DAYS));
    setItems((prev) => [
      {
        id: created.id,
        kind: "request",
        email: created.email,
        userId: created.userId,
        status: created.status,
        days: created.days,
        note: created.note,
        subscriptionId: null,
        currentPeriodEnd: null,
        requestedByAdminEmail: null,
        createdAt: created.createdAt,
        reviewedAt: null,
      },
      ...prev.filter((row) => row.id !== created.id),
    ]);
  }

  async function handleRevoke(item: AdminFreeAccessListItem) {
    if (!canWrite || !canRevoke(item)) return;
    const confirmed = window.confirm(
      `Revoke free access for ${item.email}? They will lose complimentary premium immediately.`,
    );
    if (!confirmed) return;

    setRevokingId(item.id);
    setSuccess(null);
    const result = await adminRevokeFreeAccess(item.id);
    setRevokingId(null);
    if (!result.ok || !result.data) {
      setError(result.error ?? "Failed to revoke free access");
      return;
    }
    const revoked = result.data;
    invalidateInFlightListLoad(loadSequence, setLoading, setRefreshing);
    hasLoaded.current = true;
    setError(null);
    setSuccess(`Revoked free access for ${item.email}.`);
    setItems((prev) =>
      prev.map((row) => {
        if (row.id !== item.id) return row;
        const hadActiveGrant =
          row.kind === "legacy_subscription" ||
          row.status === "APPROVED_GRANTED";
        return {
          ...row,
          status: revoked.status,
          // Only granted/legacy rows had access; pending never expires.
          currentPeriodEnd: hadActiveGrant
            ? new Date().toISOString()
            : row.currentPeriodEnd,
        };
      }),
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Free Access</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Request team complimentary access. Approvals go to the configured
            approver inbox with Accept / Deny links. Unknown emails activate on
            first signup.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || refreshing}
          onClick={() => void load()}
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </Button>
      </div>

      {error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {success ? (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
          {success}
        </div>
      ) : null}

      {canWrite ? (
        <section className="space-y-4 rounded-lg border border-border p-4">
          <h3 className="text-lg font-semibold">Add team member</h3>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="free-access-email">Email</Label>
              <Input
                id="free-access-email"
                type="email"
                autoComplete="off"
                placeholder="teammate@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="free-access-days">Days</Label>
              <Input
                id="free-access-days"
                type="number"
                min={1}
                max={3650}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="free-access-note">Note (optional)</Label>
            <Textarea
              id="free-access-note"
              rows={2}
              placeholder="Why this person needs free access"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <Button
            type="button"
            disabled={saving || !emailValid || !daysValid}
            onClick={() => void handleRequest()}
          >
            {saving ? "Submitting…" : "Request free access"}
          </Button>
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">
          You need subscriptions.write permission to request or revoke free
          access.
        </p>
      )}

      <section className="space-y-3">
        <h3 className="text-lg font-semibold">Free access accounts</h3>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left">
              <tr>
                <th className="px-3 py-2 font-medium">Email</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Days</th>
                <th className="px-3 py-2 font-medium">Expires</th>
                <th className="px-3 py-2 font-medium">Requested</th>
                <th className="px-3 py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-3 py-6 text-muted-foreground"
                  >
                    Loading…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-3 py-6 text-muted-foreground"
                  >
                    No free access entries yet.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="border-t border-border">
                    <td className="px-3 py-2">
                      <div className="font-medium">{item.email}</div>
                      {item.userId ? (
                        <Link
                          to={`/admin/users/${item.userId}`}
                          className="text-xs text-primary hover:underline"
                        >
                          View profile
                        </Link>
                      ) : (
                        <div className="text-xs text-muted-foreground">
                          No account yet
                        </div>
                      )}
                      {item.note ? (
                        <div className="mt-1 max-w-xs truncate text-xs text-muted-foreground">
                          {item.note}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">{statusLabel(item.status)}</td>
                    <td className="px-3 py-2">{item.days ?? "—"}</td>
                    <td className="px-3 py-2">
                      {formatWhen(item.currentPeriodEnd)}
                    </td>
                    <td className="px-3 py-2">
                      <div>{formatWhen(item.createdAt)}</div>
                      {item.requestedByAdminEmail ? (
                        <div className="text-xs text-muted-foreground">
                          {item.requestedByAdminEmail}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      {canWrite && canRevoke(item) ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={revokingId === item.id}
                          onClick={() => void handleRevoke(item)}
                        >
                          {revokingId === item.id ? "Revoking…" : "Revoke"}
                        </Button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
