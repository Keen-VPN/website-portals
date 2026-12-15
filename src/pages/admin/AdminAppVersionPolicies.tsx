import { useCallback, useEffect, useState } from "react";
import { Calendar as CalendarIcon, X } from "lucide-react";
import {
  adminFetchAppVersionPolicies,
  adminUpdateAppVersionPolicy,
  type AdminAppVersionPolicyPlatform,
  type AdminAppVersionPolicyReport,
} from "@/auth/backend";
import { useAdminAuth } from "@/contexts/AdminAuthContext";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const PLATFORM_LABELS: Record<string, string> = {
  ios: "iOS",
  macos: "macOS",
  android: "Android",
  windows: "Windows",
};

function platformLabel(platform: string): string {
  return PLATFORM_LABELS[platform] ?? platform;
}

/** stored override wins; env is the fallback shown for context. */
function effective(
  stored: string | null | undefined,
  env: string | null | undefined,
): { value: string; source: "override" | "env" | "none" } {
  const s = stored?.trim();
  if (s) return { value: s, source: "override" };
  const e = env?.trim();
  if (e) return { value: e, source: "env" };
  return { value: "—", source: "none" };
}

function toDateTimeLocalValue(iso: string | null | undefined): string {
  if (!iso?.trim()) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

function fromDateTimeLocalValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  // The picker value is UTC wall time — parse it as UTC, not browser-local.
  const hasSeconds = trimmed.length > 16;
  const date = new Date(`${trimmed}${hasSeconds ? "Z" : ":00Z"}`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

/** "YYYY-MM-DDTHH:mm" (UTC wall time) split into picker-friendly parts. */
function splitLocalValue(value: string): { date: string; time: string } {
  const trimmed = value.trim();
  if (trimmed.length < 16) return { date: "", time: "23:59" };
  return { date: trimmed.slice(0, 10), time: trimmed.slice(11, 16) || "23:59" };
}

function joinLocalValue(date: string, time: string): string {
  if (!date) return "";
  return `${date}T${time || "23:59"}`;
}

/** Parse "YYYY-MM-DD" as a local Date for the calendar (no TZ shift). */
function parseDatePart(date: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return undefined;
  return new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
}

function formatDatePart(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function ExpiryPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  /** "YYYY-MM-DDTHH:mm" UTC wall time, or "" when unset. */
  value: string;
  onChange: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const { date, time } = splitLocalValue(value);
  const selected = parseDatePart(date);
  const iso = fromDateTimeLocalValue(value);
  const display = iso
    ? `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")} UTC`
    : "Not set";

  return (
    <div className="flex w-full min-w-0 items-center gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            className={cn(
              "h-9 min-w-0 flex-1 justify-start text-left font-normal text-xs",
              !value && "text-muted-foreground",
            )}
          >
            <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
            <span className="min-w-0 truncate">{display}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={selected}
            onSelect={(day) => {
              if (day) onChange(joinLocalValue(formatDatePart(day), time));
              setOpen(false);
            }}
            initialFocus
          />
        </PopoverContent>
      </Popover>
      <Input
        type="time"
        aria-label="Expiry time (UTC)"
        className="h-9 w-[5.5rem] shrink-0 font-mono text-xs"
        value={time}
        disabled={!date}
        onChange={(e) => onChange(joinLocalValue(date, e.target.value))}
      />
      {value ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Clear expiry"
          className="h-9 w-9 shrink-0"
          onClick={() => onChange("")}
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      ) : null}
    </div>
  );
}

function SourceBadge({ source }: { source: "override" | "env" | "none" }) {
  if (source === "none") return null;
  return (
    <span
      className={[
        "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium",
        source === "override"
          ? "border-sky-400/30 bg-sky-400/10 text-sky-300"
          : "border-white/10 bg-white/5 text-muted-foreground",
      ].join(" ")}
    >
      {source === "override" ? "dashboard" : "env"}
    </span>
  );
}

function PolicyRow({
  label,
  stored,
  env,
  mono = false,
}: {
  label: string;
  stored: string | null | undefined;
  env: string | null | undefined;
  mono?: boolean;
}) {
  const eff = effective(stored, env);
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="flex items-center gap-2 text-right">
        <span
          className={[
            "text-sm",
            mono ? "font-mono text-xs" : "",
            eff.source === "none" ? "text-muted-foreground/60" : "",
          ].join(" ")}
        >
          {eff.value}
        </span>
        <SourceBadge source={eff.source} />
      </span>
    </div>
  );
}

function PlatformCard({
  entry,
  canWrite,
  onSaved,
}: {
  entry: AdminAppVersionPolicyPlatform;
  canWrite: boolean;
  onSaved: () => void;
}) {
  const stored = entry.stored;
  const [latestVersion, setLatestVersion] = useState(stored?.latestVersion ?? "");
  const [latestBuild, setLatestBuild] = useState(stored?.latestBuild ?? "");
  const [minSupported, setMinSupported] = useState(
    stored?.minSupportedVersion ?? "",
  );
  const [updateUrl, setUpdateUrl] = useState(stored?.updateUrl ?? "");
  const [expiresAt, setExpiresAt] = useState(
    toDateTimeLocalValue(stored?.versionSupportExpiresAt),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const storedExpires = toDateTimeLocalValue(stored?.versionSupportExpiresAt);

  // Re-sync the form when the report refreshes (e.g. after save or platform switch).
  useEffect(() => {
    setLatestVersion(stored?.latestVersion ?? "");
    setLatestBuild(stored?.latestBuild ?? "");
    setMinSupported(stored?.minSupportedVersion ?? "");
    setUpdateUrl(stored?.updateUrl ?? "");
    setExpiresAt(storedExpires);
    setError(null);
  }, [
    stored?.latestVersion,
    stored?.latestBuild,
    stored?.minSupportedVersion,
    stored?.updateUrl,
    storedExpires,
  ]);

  const dirty =
    latestVersion !== (stored?.latestVersion ?? "") ||
    latestBuild !== (stored?.latestBuild ?? "") ||
    minSupported !== (stored?.minSupportedVersion ?? "") ||
    updateUrl !== (stored?.updateUrl ?? "") ||
    expiresAt !== storedExpires;

  const save = async () => {
    setSaving(true);
    setError(null);
    const res = await adminUpdateAppVersionPolicy(entry.platform, {
      latestVersion: latestVersion.trim() || null,
      latestBuild: latestBuild.trim() || null,
      minSupportedVersion: minSupported.trim() || null,
      updateUrl: updateUrl.trim() || null,
      versionSupportExpiresAt: fromDateTimeLocalValue(expiresAt),
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error ?? "Save failed");
      return;
    }
    setSavedAt(Date.now());
    onSaved();
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="text-base">
            {platformLabel(entry.platform)}
          </CardTitle>
          {stored?.source ? (
            <span className="text-xs text-muted-foreground">
              latest {stored.latestVersion ?? "—"} via {stored.source}
            </span>
          ) : null}
        </div>
        <CardDescription>
          {stored?.updatedAt
            ? `Overrides updated ${new Date(stored.updatedAt).toLocaleString()}`
            : "No dashboard overrides — env values apply."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="divide-y divide-white/5 rounded-lg border border-white/5 px-3">
          <PolicyRow
            label="Latest version"
            stored={stored?.latestVersion}
            env={entry.env.latestVersion}
          />
          <PolicyRow
            label="Min supported"
            stored={stored?.minSupportedVersion}
            env={entry.env.minSupportedVersion}
          />
          <PolicyRow
            label="Unsupported builds (env only)"
            stored={null}
            env={entry.env.unsupportedVersions}
            mono
          />
          <PolicyRow
            label="Update URL"
            stored={stored?.updateUrl}
            env={entry.env.updateUrl}
            mono
          />
          <PolicyRow
            label="Support expires"
            stored={stored?.versionSupportExpiresAt}
            env={entry.env.versionSupportExpiresAt}
            mono
          />
        </div>

        {canWrite ? (
          <div className="space-y-3 rounded-lg border border-white/10 bg-white/[0.02] p-3">
            <p className="text-xs text-muted-foreground">
              Empty fields fall back to env / pipeline values. Latest version is
              normally bumped by release approvals — set it manually to pin or
              correct what clients see. The unsupported-builds blocklist stays
              env-only; use min supported to floor out old builds instead.
            </p>
            <div className="grid gap-3 max-w-xl">
              <div className="space-y-1.5">
                <Label htmlFor={`${entry.platform}-latest`}>
                  Latest version
                </Label>
                <Input
                  id={`${entry.platform}-latest`}
                  value={latestVersion}
                  onChange={(e) => setLatestVersion(e.target.value)}
                  placeholder="1.4.2"
                  className="font-mono text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${entry.platform}-min`}>
                  Min supported version
                </Label>
                <Input
                  id={`${entry.platform}-min`}
                  value={minSupported}
                  onChange={(e) => setMinSupported(e.target.value)}
                  placeholder="1.0.0"
                  className="font-mono text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${entry.platform}-build`}>
                  Latest build
                </Label>
                <Input
                  id={`${entry.platform}-build`}
                  value={latestBuild}
                  onChange={(e) => setLatestBuild(e.target.value)}
                  placeholder="12345"
                  className="font-mono text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${entry.platform}-expires`}>
                  Support expires at (UTC)
                </Label>
                <ExpiryPicker
                  id={`${entry.platform}-expires`}
                  value={expiresAt}
                  onChange={setExpiresAt}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${entry.platform}-update-url`}>
                  Update URL override
                </Label>
                <Input
                  id={`${entry.platform}-update-url`}
                  value={updateUrl}
                  onChange={(e) => setUpdateUrl(e.target.value)}
                  placeholder="https://play.google.com/store/apps/details?id=…"
                  className="font-mono text-xs"
                />
              </div>
            </div>
            {error ? (
              <p className="text-sm text-destructive">{error}</p>
            ) : null}
            <div className="flex items-center gap-3">
              <Button
                size="sm"
                disabled={!dirty || saving}
                onClick={() => void save()}
              >
                {saving ? "Saving…" : "Save overrides"}
              </Button>
              {savedAt && !dirty ? (
                <span className="text-xs text-emerald-400">
                  Saved{" "}
                  {new Date(savedAt).toLocaleTimeString(undefined, {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export default function AdminAppVersionPolicies() {
  const { can } = useAdminAuth();
  const canRead = can("app_versions.read");
  const canWrite = can("app_versions.write");
  const [report, setReport] = useState<AdminAppVersionPolicyReport | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!canRead) {
        setLoading(false);
        return;
      }
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      const res = await adminFetchAppVersionPolicies();
      if (!res.ok || !res.data) {
        setError(res.error ?? "Failed to load version policies");
        setLoading(false);
        return;
      }
      setReport(res.data);
      setError(null);
      setLoading(false);
    },
    [canRead],
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (!canRead) {
    return (
      <div className="rounded-xl border border-border bg-card p-6">
        <h2 className="text-xl font-semibold">App version policies</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Your admin account does not have permission to view app version
          policies.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          App version policies
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Control which client builds get optional or required update prompts.
          Latest version is normally bumped automatically when a store release
          is approved, but every field can also be set here — empty values fall
          back to env.
        </p>
      </div>

      {error ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="text-base text-destructive">
              Could not load
            </CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {loading && !report ? (
        <Card>
          <CardContent className="py-10 text-sm text-muted-foreground">
            Loading version policies…
          </CardContent>
        </Card>
      ) : null}

      {report ? (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {report.platforms.map((entry) => (
            <PlatformCard
              key={entry.platform}
              entry={entry}
              canWrite={canWrite}
              onSaved={() => void load(true)}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
