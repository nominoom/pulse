"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Battery,
  CheckCircle2,
  Plus,
  ShieldAlert,
  Watch,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import type { RegisteredDevice } from "@/lib/types";

interface DeviceManagerCardProps {
  initialDevices: RegisteredDevice[];
}

interface PairingSession {
  code: string;
  formattedCode: string;
  expiresAt: string;
}

export function DeviceManagerCard({ initialDevices }: DeviceManagerCardProps) {
  const router = useRouter();
  const [devices, setDevices] = useState<RegisteredDevice[]>(initialDevices);
  const [showModal, setShowModal] = useState(false);
  const [deviceNameInput, setDeviceNameInput] = useState("Google Pixel Watch");
  const [pairing, setPairing] = useState<PairingSession | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!pairing) {
      return;
    }
    const tick = () => {
      const rem = Math.max(
        0,
        Math.floor((Date.parse(pairing.expiresAt) - Date.now()) / 1000)
      );
      setSecondsLeft(rem);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [pairing]);

  async function handleGeneratePairingCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/devices/pair/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName: deviceNameInput }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to create pairing code");
        return;
      }
      setPairing({
        code: json.code,
        formattedCode: json.formattedCode,
        expiresAt: json.expiresAt,
      });
    } catch {
      setError("Network error while creating pairing code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(deviceId: string) {
    if (
      !window.confirm(
        "Revoke this Wear OS device? Its authentication token will be invalidated immediately."
      )
    ) {
      return;
    }
    const res = await fetch(`/api/devices/${deviceId}/revoke`, {
      method: "POST",
    });
    if (res.ok) {
      setDevices((prev) =>
        prev.map((d) =>
          d.id === deviceId
            ? { ...d, status: "revoked", revoked_at: new Date().toISOString() }
            : d
        )
      );
      router.refresh();
    }
  }

  const activeDevices = devices.filter((d) => d.status === "active");
  const revokedDevices = devices.filter((d) => d.status === "revoked");

  return (
    <section className="rounded-2xl border border-pulse-border bg-pulse-surface p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Watch className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Paired Wear OS Devices
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            setPairing(null);
            setError(null);
            setShowModal(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-rose-500"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Device</span>
        </button>
      </div>

      <div className="mt-4 space-y-3">
        {activeDevices.length === 0 ? (
          <div className="rounded-xl border border-dashed border-pulse-border bg-pulse-bg/40 p-5 text-center text-xs text-slate-400">
            No active wearable paired yet. Select <strong>Add Device</strong> to
            generate a single-use pairing code for your Google Pixel Watch.
          </div>
        ) : (
          activeDevices.map((dev) => {
            const ageSec = dev.last_seen_at
              ? Math.round((Date.now() - Date.parse(dev.last_seen_at)) / 1000)
              : null;
            const online = ageSec !== null && ageSec <= 45;

            return (
              <div
                key={dev.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-pulse-border bg-pulse-bg/60 p-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-white">
                      {dev.device_name}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        online
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {online ? (
                        <>
                          <Wifi className="h-3 w-3" /> Online
                        </>
                      ) : (
                        <>
                          <WifiOff className="h-3 w-3" /> Standby
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    <span>{dev.device_model}</span>
                    <span>•</span>
                    <code className="text-[11px] text-slate-300">
                      {dev.token_prefix}
                    </code>
                    {dev.battery_level !== null && (
                      <>
                        <span>•</span>
                        <span className="inline-flex items-center gap-1">
                          <Battery className="h-3 w-3" /> {dev.battery_level}%
                        </span>
                      </>
                    )}
                    <span>•</span>
                    <span className="tabular-nums">
                      {dev.daily_request_count.toLocaleString()} batches today
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleRevoke(dev.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>Revoke</span>
                </button>
              </div>
            );
          })
        )}

        {revokedDevices.length > 0 && (
          <details className="pt-2 text-xs text-slate-500">
            <summary className="cursor-pointer hover:text-slate-300">
              Revoked devices ({revokedDevices.length})
            </summary>
            <div className="mt-2 space-y-1.5">
              {revokedDevices.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between rounded-lg border border-pulse-border/60 bg-pulse-bg/30 px-3 py-2"
                >
                  <span>
                    {d.device_name} ({d.token_prefix})
                  </span>
                  <span className="text-rose-400/80">Revoked</span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-pulse-border bg-pulse-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">
                Pair Wear OS Watch
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  router.refresh();
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-pulse-elevated hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!pairing ? (
              <form onSubmit={handleGeneratePairingCode} className="mt-4 space-y-4">
                <p className="text-xs leading-relaxed text-slate-400">
                  Generate a temporary, single-use 6-character pairing code.
                  Enter it in the Pulse Wear OS app to issue a hashed device
                  credential directly over HTTPS.
                </p>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-300">
                    Device Label
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={deviceNameInput}
                    onChange={(e) => setDeviceNameInput(e.target.value)}
                    className="w-full rounded-lg border border-pulse-border bg-pulse-bg px-3 py-2 text-sm text-white focus:border-rose-500 focus:outline-none"
                  />
                </div>
                {error && (
                  <p className="text-xs text-rose-400">{error}</p>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-lg bg-rose-600 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
                >
                  {busy ? "Generating…" : "Generate Single-Use Pairing Code"}
                </button>
              </form>
            ) : (
              <div className="mt-5 space-y-4">
                <div className="rounded-xl border border-emerald-500/30 bg-pulse-bg p-5 text-center">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">
                    Enter Code on Google Pixel Watch
                  </p>
                  <p className="mt-2 font-mono text-3xl font-bold tracking-widest text-emerald-400">
                    {pairing.formattedCode}
                  </p>
                  <p className="mt-2 tabular-nums text-xs text-slate-400">
                    {secondsLeft > 0
                      ? `Expires in ${Math.floor(secondsLeft / 60)}:${String(
                          secondsLeft % 60
                        ).padStart(2, "0")} • Single-use`
                      : "Code expired — generate a new code"}
                  </p>
                </div>

                <ol className="list-inside list-decimal space-y-1.5 text-xs text-slate-300">
                  <li>Open the Pulse app on your Wear OS watch.</li>
                  <li>Verify your Vercel HTTPS URL is entered.</li>
                  <li>
                    Type code <strong>{pairing.code}</strong> and tap{" "}
                    <strong>Pair Watch</strong>.
                  </li>
                </ol>

                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    router.refresh();
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-pulse-border bg-pulse-elevated py-2 text-xs font-medium text-white hover:border-slate-600"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Done — Refresh Devices</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
