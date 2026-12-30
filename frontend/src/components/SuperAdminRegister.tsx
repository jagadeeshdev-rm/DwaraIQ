"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { post } from "@/lib/api";
import { ROLES } from "@/lib/roles";
import PortalSwitcher from "./PortalSwitcher";

const inputCls =
  "w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-teal";

export default function SuperAdminRegister() {
  const info = ROLES.superadmin;
  const [f, setF] = useState({ name: "", phone: "", email: "", setup_key: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const isDev = process.env.NODE_ENV !== "production";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[6-9]\d{9}$/.test(f.phone)) return setError("Enter a valid 10-digit Indian mobile number");
    setError("");
    setBusy(true);
    try {
      await post("/auth/register/superadmin", { ...f, name: f.name.trim(), email: f.email.trim() }, false);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-hero flex min-h-[calc(100vh-4rem)] items-center justify-center px-5 py-12">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-6 inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white">
          <ArrowLeft size={16} /> Back to home
        </Link>
        <PortalSwitcher current="superadmin" base="register" />
        <div className="glass rounded-3xl p-8 shadow-2xl">
          {done ? (
            <div className="text-center">
              <CheckCircle2 className="mx-auto text-emerald-400" size={48} />
              <h1 className="font-display mt-4 text-2xl font-bold text-white">Super Admin created</h1>
              <p className="mt-2 text-sm text-slate-400">
                Log in with your mobile number and OTP. You will set up your authenticator app on first login.
              </p>
              <Link href="/login/superadmin" className="mt-6 inline-block rounded-xl bg-gradient-to-r from-teal to-brand-blue px-6 py-3 font-semibold text-navy-950">
                Go to Super Admin login
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <span className={`flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br ${info.accent} text-2xl`}>{info.emoji}</span>
              <h1 className="font-display text-2xl font-bold text-white">Register Super Admin</h1>
              <p className="text-sm text-slate-400">Platform owner only. You need the secret setup key from the server owner.</p>
              <input required placeholder="Full name" className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
              <input
                required inputMode="numeric" maxLength={10} placeholder="Mobile number" className={inputCls} value={f.phone}
                onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "") })}
              />
              <input required type="email" autoComplete="email" placeholder="Email address" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
              <input required type="password" autoComplete="off" placeholder="Setup key" className={inputCls} value={f.setup_key} onChange={(e) => setF({ ...f, setup_key: e.target.value })} />
              {isDev && (
                <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  Dev mode: setup key is <b>dwaraiq-dev-setup</b>. Production sets its own secret.
                </p>
              )}
              {error && <p className="text-sm text-rose-300">{error}</p>}
              <button disabled={busy} className="w-full rounded-xl bg-gradient-to-r from-teal to-brand-blue py-3 font-semibold text-navy-950 transition hover:brightness-110 disabled:opacity-60">
                {busy ? "Creating…" : "Create Super Admin"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
