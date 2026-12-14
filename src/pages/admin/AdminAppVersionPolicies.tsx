import { useCallback, useEffect, useState } from "react";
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
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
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
  const [unsupported, setUnsupported] = useState(
    stored?.unsupportedVersions ?? "",
  );
  const [updateUrl, setUpdateUrl] = useState(stored?.updateUrl ?? "");
  const [expiresAt, setExpiresAt] = useState(
    toDateTimeLocalValue(stored?.versionSupportExpiresAt),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  // Re-sync the form when the report refreshes (e.g. after save or platform switch).
  useEffect(() => {
    setUnsupported(stored?.unsupportedVersions ?? "");
    setUpdateUrl(stored?.updateUrl ?? "");
    setExpiresAt(toDateTimeLocalValue(stored?.versionSupportExpiresAt));
    setError(null);
  }, [stored?.unsupportedVersions, stored?.updateUrl, stored?.versionSupportExpiresAt]);

  const dirty =
    unsupported !== (stored?.unsupportedVersions ?? "") ||
    updateUrl !== (stored?.updateUrl ?? "") ||
    expiresAt !== toDateTimeLocalValue(stored?.versionSupportExpiresAt);

  const save = async () => {
    setSaving(true);
    setError(null);
    const versions = unsupported
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    const res = await adminUpdateAppVersionPolicy(entry.platform, {
      unsupportedVersions: versions.length > 0 ? versions : null,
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
            stored={null}
            env={entry.env.minSupportedVersion}
          />
          <PolicyRow
            label="Unsupported builds"
            stored={stored?.unsupportedVersions}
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
              Overrides apply on top of env. Clear a field and save to fall
              back to env. Latest version is set automatically by release
              approvals; min supported stays env-only.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`${entry.platform}-unsupported`}>
                  Unsupported builds (comma-separated)
                </Label>
                <Input
                  id={`${entry.platform}-unsupported`}
                  value={unsupported}
                  onChange={(e) => setUnsupported(e.target.value)}
                  placeholder="1.0.9, 1.0.10"
                  className="font-mono text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${entry.platform}-expires`}>
                  Support expires at (UTC)
                </Label>
                <Input
                  id={`${entry.platform}-expires`}
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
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
  const canWrite = can("app_versions.write");
  const [report, setReport] = useState<AdminAppVersionPolicyReport | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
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
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          App version policies
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Control which client builds get optional or required update prompts.
          Latest version is bumped automatically when a store release is
          approved; the fields below are dashboard overrides with env as
          fallback.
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
