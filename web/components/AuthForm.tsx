"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Lock, Mail, ShieldCheck, AlertCircle } from "lucide-react";
import {
  createBrowserSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";

export function AuthForm({ setupRequired }: { setupRequired: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const configured = !setupRequired && isSupabaseConfigured();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!configured) {
      setError(
        "Supabase environment variables are not configured yet. Follow docs/DEPLOYMENT.md to configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."
      );
      return;
    }

    if (mode === "signup" && !privacyAccepted) {
      setError(
        "Please acknowledge the cloud health data transmission notice before creating an account."
      );
      return;
    }

    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();

      if (mode === "signin") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) {
          setError(signInError.message);
          return;
        }
        router.replace("/dashboard");
        router.refresh();
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (signUpError) {
          setError(signUpError.message);
          return;
        }
        if (data.session) {
          await fetch("/api/preferences", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ privacyAcknowledged: true }),
          }).catch(() => null);
          router.replace("/dashboard");
          router.refresh();
        } else {
          setNotice(
            "Account created. Check your email inbox to confirm your address, then sign in."
          );
          setMode("signin");
        }
      }
    } catch {
      setError("Authentication request failed. Verify your network connection.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-md space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400">
          <Activity className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Pulse Telemetry
          </h1>
          <p className="text-xs text-slate-400">
            Authenticated Wear OS Cloud Dashboard
          </p>
        </div>
      </div>

      {!configured && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <p className="font-medium text-amber-100">
            Environment Setup Pending
          </p>
          <p className="mt-1 text-amber-200/80">
            Configure <code className="text-amber-100">NEXT_PUBLIC_SUPABASE_URL</code>{" "}
            and <code className="text-amber-100">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{" "}
            in Vercel or <code className="text-amber-100">web/.env.local</code> per{" "}
            <code className="text-amber-100">.env.example</code>.
          </p>
        </div>
      )}

      <div className="rounded-2xl border border-pulse-border bg-pulse-surface p-6 shadow-2xl">
        <div className="mb-6 grid grid-cols-2 rounded-lg bg-pulse-bg p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setError(null);
            }}
            className={`rounded-md py-2 transition ${
              mode === "signin"
                ? "bg-pulse-elevated text-white shadow"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError(null);
            }}
            className={`rounded-md py-2 transition ${
              mode === "signup"
                ? "bg-pulse-elevated text-white shadow"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Email Address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-lg border border-pulse-border bg-pulse-bg py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-rose-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="password"
                required
                minLength={8}
                autoComplete={
                  mode === "signin" ? "current-password" : "new-password"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-lg border border-pulse-border bg-pulse-bg py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-rose-500 focus:outline-none"
              />
            </div>
          </div>

          {mode === "signup" && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-pulse-border bg-pulse-bg/60 p-3 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={privacyAccepted}
                onChange={(e) => setPrivacyAccepted(e.target.checked)}
                className="mt-0.5 rounded border-slate-600 bg-pulse-bg text-rose-500 focus:ring-rose-500"
              />
              <span>
                I understand that my heart rate measurements will be transmitted
                over HTTPS to Vercel serverless routes and stored privately in
                Supabase PostgreSQL protected by Row Level Security.
              </span>
            </label>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-rose-600 py-2.5 text-sm font-medium text-white transition hover:bg-rose-500 disabled:opacity-50"
          >
            {loading
              ? "Authenticating…"
              : mode === "signin"
                ? "Sign In to Pulse"
                : "Create Private Account"}
          </button>
        </form>
      </div>

      <div className="rounded-xl border border-pulse-border bg-pulse-surface/60 p-4 text-xs leading-relaxed text-slate-400">
        <div className="mb-1.5 flex items-center gap-2 font-medium text-slate-200">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <span>Cloud Privacy & Zero-Cost Architecture</span>
        </div>
        <p>
          Personal health data is never exposed publicly or written to logs.
          Measurements transit via TLS/HTTPS to Vercel Hobby endpoints and reside
          in your private Supabase Free PostgreSQL database under user-isolated
          Row Level Security.
        </p>
      </div>
    </div>
  );
}
