"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bot,
  Copy,
  Gauge,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Tv,
  Zap,
} from "lucide-react";
import type { UserPreferences, UserProfile } from "@/lib/types";

interface FreeTierAndSettingsCardProps {
  initialProfile: UserProfile;
  initialPreferences: UserPreferences;
}

export function FreeTierAndSettingsCard({
  initialProfile,
  initialPreferences,
}: FreeTierAndSettingsCardProps) {
  const router = useRouter();
  const [prefs, setPrefs] = useState<UserPreferences>(initialPreferences);
  const [uploadIntervalSec, setUploadIntervalSec] = useState(
    Math.round(initialPreferences.upload_interval_ms / 1000)
  );
  const [retentionDays, setRetentionDays] = useState(
    initialPreferences.retention_days
  );
  const [dailyLimit, setDailyLimit] = useState(
    initialPreferences.daily_request_limit
  );
  const [restingHr, setRestingHr] = useState<string>(
    initialProfile.resting_hr_baseline?.toString() ?? ""
  );
  const [maxHr, setMaxHr] = useState<string>(
    initialProfile.max_hr_estimate?.toString() ?? "190"
  );
  const [lowAlert, setLowAlert] = useState(initialPreferences.low_hr_alert_bpm);
  const [highAlert, setHighAlert] = useState(
    initialPreferences.high_hr_alert_bpm
  );
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [freshObsToken, setFreshObsToken] = useState<string | null>(null);
  const [freshBaymaxToken, setFreshBaymaxToken] = useState<string | null>(null);

  const quotaRatio = Math.min(
    1,
    prefs.daily_request_count / Math.max(1, prefs.daily_request_limit)
  );
  const quotaPct = Math.round(quotaRatio * 100);

  const highFreqActive =
    Boolean(prefs.high_freq_until) &&
    Date.parse(prefs.high_freq_until as string) > Date.now();

  async function patchSettings(payload: Record<string, unknown>, label: string) {
    setSaving(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setStatusMessage(json.error ?? "Failed to save settings");
        return;
      }
      if (json.preferences) {
        setPrefs(json.preferences);
      }
      if (json.generatedObsToken) {
        setFreshObsToken(json.generatedObsToken);
      }
      if (json.generatedBaymaxToken) {
        setFreshBaymaxToken(json.generatedBaymaxToken);
      }
      setStatusMessage(label);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  function handleSaveMain(e: React.FormEvent) {
    e.preventDefault();
    void patchSettings(
      {
        uploadIntervalMs: Math.max(1, uploadIntervalSec) * 1000,
        retentionDays,
        dailyRequestLimit: dailyLimit,
        restingHrBaseline: restingHr ? Number(restingHr) : null,
        maxHrEstimate: maxHr ? Number(maxHr) : null,
        lowHrAlertBpm: lowAlert,
        highHrAlertBpm: highAlert,
      },
      "Saved telemetry & free-tier settings."
    );
  }

  const obsUrl =
    typeof window !== "undefined" && freshObsToken
      ? `${window.location.origin}/overlay/obs?token=${freshObsToken}`
      : null;

  return (
    <section className="space-y-6 rounded-2xl border border-pulse-border bg-pulse-surface p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Sliders className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Free-Tier Guardrails, Intervals & Integrations
          </h2>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() =>
            void patchSettings(
              { enableHighFreqMinutes: highFreqActive ? 0 : 15 },
              highFreqActive
                ? "Reverted to standard 5s batch mode."
                : "Activated 15-minute high-frequency burst mode (1.5s batches)."
            )
          }
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
            highFreqActive
              ? "border-amber-500/40 bg-amber-500/20 text-amber-200"
              : "border-pulse-border bg-pulse-bg text-slate-200 hover:border-amber-500/40"
          }`}
        >
          <Zap className="h-3.5 w-3.5 text-amber-400" />
          <span>
            {highFreqActive
              ? "High-Freq Burst Active • Stop"
              : "15m High-Frequency Mode"}
          </span>
        </button>
      </div>

      {/* Daily Free-Tier Request Budget Meter */}
      <div className="rounded-xl border border-pulse-border bg-pulse-bg/60 p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
            <Gauge className="h-3.5 w-3.5 text-emerald-400" />
            Daily Serverless Ingestion Budget (UTC)
          </span>
          <span className="tabular-nums text-slate-300">
            {prefs.daily_request_count.toLocaleString()} /{" "}
            {prefs.daily_request_limit.toLocaleString()} batches ({quotaPct}%)
          </span>
        </div>
        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-pulse-surface">
          <div
            className={`h-full rounded-full transition-all ${
              quotaPct >= 85
                ? "bg-rose-500"
                : quotaPct >= 70
                  ? "bg-amber-500"
                  : "bg-emerald-500"
            }`}
            style={{ width: `${Math.max(2, quotaPct)}%` }}
          />
        </div>
        <p className="mt-2 text-[11px] text-slate-400">
          Automatic backoff scales batch intervals to 15s at 70% usage, 30s at
          85% usage, and gracefully buffers on-watch at 100% — guaranteeing $0/mo
          operation with zero automatic plan upgrades.
        </p>
      </div>

      <form onSubmit={handleSaveMain} className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Batch Upload Interval (sec)
          </label>
          <input
            type="number"
            min={1}
            max={300}
            value={uploadIntervalSec}
            onChange={(e) => setUploadIntervalSec(Number(e.target.value))}
            className="w-full rounded-lg border border-pulse-border bg-pulse-bg px-3 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            Default: 5s batched HTTPS POST
          </span>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Raw Retention Window (days)
          </label>
          <input
            type="number"
            min={1}
            max={30}
            value={retentionDays}
            onChange={(e) => setRetentionDays(Number(e.target.value))}
            className="w-full rounded-lg border border-pulse-border bg-pulse-bg px-3 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            Older rows compact into 1m stats
          </span>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Daily Request Limit
          </label>
          <input
            type="number"
            min={100}
            max={100000}
            step={100}
            value={dailyLimit}
            onChange={(e) => setDailyLimit(Number(e.target.value))}
            className="w-full rounded-lg border border-pulse-border bg-pulse-bg px-3 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            5s batches ≈ 17,280/24h continuous
          </span>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Resting HR Baseline (BPM)
          </label>
          <input
            type="number"
            min={30}
            max={140}
            placeholder="e.g. 62"
            value={restingHr}
            onChange={(e) => setRestingHr(e.target.value)}
            className="w-full rounded-lg border border-pulse-border bg-pulse-bg px-3 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Max HR Estimate (BPM)
          </label>
          <input
            type="number"
            min={100}
            max={240}
            value={maxHr}
            onChange={(e) => setMaxHr(e.target.value)}
            className="w-full rounded-lg border border-pulse-border bg-pulse-bg px-3 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-300">
            Low / High Alert BPM
          </label>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              min={25}
              max={100}
              value={lowAlert}
              onChange={(e) => setLowAlert(Number(e.target.value))}
              className="w-full rounded-lg border border-pulse-border bg-pulse-bg px-2.5 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
            />
            <input
              type="number"
              min={90}
              max={250}
              value={highAlert}
              onChange={(e) => setHighAlert(Number(e.target.value))}
              className="w-full rounded-lg border border-pulse-border bg-pulse-bg px-2.5 py-2 text-xs text-white focus:border-rose-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="sm:col-span-3 flex items-center justify-between pt-1">
          <span className="text-xs text-emerald-400">
            {statusMessage ?? ""}
          </span>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-slate-200 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save Preferences"}
          </button>
        </div>
      </form>

      {/* Authenticated OBS Browser Source & Future Baymax Integration */}
      <div className="grid gap-4 border-t border-pulse-border pt-5 md:grid-cols-2">
        <div className="rounded-xl border border-pulse-border bg-pulse-bg/50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Tv className="h-4 w-4 text-rose-400" />
              <span>Authenticated OBS Overlay</span>
            </div>
            <span className="text-[11px] text-slate-400">
              {prefs.obs_overlay_enabled
                ? `Active (${prefs.obs_token_prefix ?? "session"})`
                : "Disabled"}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            Generates a revocable hashed read-only token for OBS Studio Browser
            Source. Never exposes health data publicly without authentication.
          </p>
          {obsUrl && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-200">
              <p className="font-semibold">Copy OBS Browser Source URL now:</p>
              <div className="mt-1 flex items-center gap-2">
                <code className="block truncate text-emerald-100">{obsUrl}</code>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(obsUrl)}
                  className="shrink-0 rounded bg-emerald-500/20 p-1 hover:bg-emerald-500/30"
                  title="Copy URL"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void patchSettings(
                  { rotateObsToken: true },
                  "Generated new hashed OBS overlay key."
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-pulse-border bg-pulse-elevated px-3 py-1.5 text-xs font-medium text-white hover:border-slate-600"
            >
              <KeyRound className="h-3.5 w-3.5 text-rose-400" />
              <span>
                {prefs.obs_overlay_enabled
                  ? "Rotate OBS Key"
                  : "Enable & Issue Key"}
              </span>
            </button>
            {prefs.obs_overlay_enabled && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setFreshObsToken(null);
                  void patchSettings(
                    { obsOverlayEnabled: false },
                    "Disabled OBS overlay & revoked token."
                  );
                }}
                className="rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10"
              >
                Disable
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-pulse-border bg-pulse-bg/50 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Bot className="h-4 w-4 text-sky-400" />
              <span>Baymax Companion API</span>
            </div>
            <span className="text-[11px] text-slate-400">
              {prefs.baymax_enabled
                ? `Active (${prefs.baymax_token_prefix ?? "keyed"})`
                : "Standby"}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            Scoped read-only telemetry summary endpoint (
            <code>/api/integrations/baymax/summary</code>) prepared for future
            Baymax health-companion integration.
          </p>
          {freshBaymaxToken && (
            <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5 text-[11px] text-sky-200">
              <p className="font-semibold">Copy Baymax Bearer Token now:</p>
              <div className="mt-1 flex items-center gap-2">
                <code className="block truncate text-sky-100">
                  {freshBaymaxToken}
                </code>
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard.writeText(freshBaymaxToken)
                  }
                  className="shrink-0 rounded bg-sky-500/20 p-1 hover:bg-sky-500/30"
                  title="Copy token"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void patchSettings(
                  { rotateBaymaxToken: true },
                  "Issued hashed Baymax integration token."
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-pulse-border bg-pulse-elevated px-3 py-1.5 text-xs font-medium text-white hover:border-slate-600"
            >
              <RefreshCw className="h-3.5 w-3.5 text-sky-400" />
              <span>
                {prefs.baymax_enabled
                  ? "Rotate Baymax Token"
                  : "Enable Baymax Access"}
              </span>
            </button>
            {prefs.baymax_enabled && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setFreshBaymaxToken(null);
                  void patchSettings(
                    { baymaxEnabled: false },
                    "Disabled Baymax integration token."
                  );
                }}
                className="rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10"
              >
                Revoke
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Cloud Privacy Disclosure */}
      <div className="flex items-start gap-3 rounded-xl border border-pulse-border bg-pulse-bg/40 p-4 text-xs text-slate-400">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
        <div>
          <p className="font-medium text-slate-200">
            Cloud Health Data Privacy Notice
          </p>
          <p className="mt-1 leading-relaxed">
            Heart rate measurements collected by your Wear OS watch are
            transmitted encrypted over HTTPS to Vercel Hobby serverless API
            routes and stored in your private Supabase PostgreSQL database. Row
            Level Security ensures only your authenticated account can read your
            records, device tokens are stored exclusively as SHA-256 hashes,
            analytics/telemetry are disabled, and heart rate values or
            credentials are never written to application logs.
          </p>
        </div>
      </div>
    </section>
  );
}
