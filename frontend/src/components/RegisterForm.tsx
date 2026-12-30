"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Smartphone } from "lucide-react";
import { api, post } from "@/lib/api";
import { ROLES } from "@/lib/roles";
import PortalSwitcher from "./PortalSwitcher";

type SocietyOpt = { id: number; name: string; flats: { id: number; label: string }[] };

const inputCls =
  "w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm text-white outline-none placeholder:text-slate-500 focus:border-teal";

type PermOpts = { permissions: { code: string; label: string }[]; designations: string[] };

export default function RegisterForm({ role }: { role: "resident" | "guard" | "admin" }) {
  const info = ROLES[role];
  const [societies, setSocieties] = useState<SocietyOpt[]>([]);
  const [loadErr, setLoadErr] = useState("");
  const [f, setF] = useState({ name: "", phone: "", society_id: "", flat_id: "", designation: "", email: "" });
  const [opts, setOpts] = useState<PermOpts | null>(null);
  const [perms, setPerms] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<"form" | "email" | "done">("form");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    api<SocietyOpt[]>("/public/societies", {}, false)
      .then(setSocieties)
      .catch((e: Error) => setLoadErr(e.message));
    if (role === "admin") {
      api<PermOpts>("/public/permissions", {}, false)
        .then(setOpts)
        .catch((e: Error) => setLoadErr(e.message));
    }
  }, [role]);

  const society = societies.find((s) => String(s.id) === f.society_id);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[6-9]\d{9}$/.test(f.phone)) return setError("Enter a valid 10-digit Indian mobile number");
    if (role === "admin" && perms.length === 0) return setError("Select at least one permission to request");
    setError("");
    setBusy(true);
    try {
      const r = await post<{ email_verification_required?: boolean; dev_email_code?: string }>(
        "/auth/register",
        {
          name: f.name.trim(),
          phone: f.phone,
          role,
          society_id: Number(f.society_id),
          flat_id: role === "resident" ? Number(f.flat_id) : null,
          ...(role === "admin" ? { designation: f.designation, requested_permissions: perms, email: f.email.trim() } : {}),
        },
        false,
      );
      if (r.email_verification_required) {
        setDevCode(r.dev_email_code ?? "");
        setStep("email");
      } else {
        setStep("done");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const verifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await post("/auth/register/verify-email", { phone: f.phone, code }, false);
      setStep("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError("");
    setNotice("");
    try {
      const r = await post<{ dev_email_code?: string }>("/auth/register/resend-email", { phone: f.phone }, false);
      setDevCode(r.dev_email_code ?? "");
      setNotice("A new code was sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    }
  };

  return (
    <div className="bg-hero flex min-h-[calc(100vh-4rem)] items-center justify-center px-5 py-12">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-6 inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white">
          <ArrowLeft size={16} /> Back to home
        </Link>
        <PortalSwitcher current={role} base="register" />
        <div className="glass rounded-3xl p-8 shadow-2xl">
          {step === "email" ? (
            <form onSubmit={verifyEmail} className="space-y-4">
              <h1 className="font-display text-2xl font-bold text-white">Verify your email</h1>
              <p className="text-sm text-slate-400">
                We sent a 6-digit code to <b className="text-white">{f.email}</b>. Enter it to continue.
              </p>
              <input
                required autoFocus inputMode="numeric" maxLength={6} placeholder="••••••"
                className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-center text-2xl tracking-[0.5em] text-white outline-none focus:border-teal"
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              />
              {devCode && (
                <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  Dev mode: your code is <b>{devCode}</b> (also printed in the API console)
                </p>
              )}
              {notice && <p className="text-sm text-emerald-300">{notice}</p>}
              {error && <p className="text-sm text-rose-300">{error}</p>}
              <button disabled={busy || code.length !== 6} className="w-full rounded-xl bg-gradient-to-r from-teal to-brand-blue py-3 font-semibold text-navy-950 transition hover:brightness-110 disabled:opacity-60">
                {busy ? "Verifying…" : "Verify email"}
              </button>
              <button type="button" onClick={resend} className="w-full text-sm text-slate-400 hover:text-white">Send a new code</button>
            </form>
          ) : step === "done" ? (
            <div className="text-center">
              <CheckCircle2 size={48} className="mx-auto text-teal" />
              <h1 className="font-display mt-4 text-2xl font-bold text-white">Request sent</h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {role === "admin"
                  ? "The DwaraIQ platform team will verify your request and grant the permissions you need. Once approved, log in with your mobile number and OTP."
                  : "Your society admin will review your registration. Once approved, log in with your mobile number and OTP."}
              </p>
              <Link
                href={`/login/${role}`}
                className="mt-6 inline-block w-full rounded-xl bg-gradient-to-r from-teal to-brand-blue py-3 font-semibold text-navy-950 transition hover:brightness-110"
              >
                Go to {info.label} login
              </Link>
            </div>
          ) : (
            <>
              <span className={`flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br ${info.accent} text-2xl`}>
                {info.emoji}
              </span>
              <h1 className="font-display mt-5 text-2xl font-bold text-white">{info.label} registration</h1>
              <p className="mt-1 text-sm text-slate-400">
                {role === "admin" ? "The DwaraIQ platform team verifies and approves committee admins." : "Your society admin approves you before you can log in."}
              </p>

              <form onSubmit={submit} className="mt-6 space-y-4">
                <input
                  required minLength={2} autoFocus placeholder="Full name" className={inputCls}
                  value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })}
                />
                <div className="flex overflow-hidden rounded-xl border border-white/15 bg-white/5 focus-within:border-teal">
                  <span className="flex items-center gap-2 border-r border-white/10 px-4 text-sm text-slate-300">
                    <Smartphone size={16} /> +91
                  </span>
                  <input
                    required inputMode="numeric" maxLength={10} placeholder="Mobile number"
                    className="w-full bg-transparent px-4 py-3 text-sm text-white outline-none placeholder:text-slate-500"
                    value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "") })}
                  />
                </div>
                {role === "admin" && (
                  <input
                    required type="email" autoComplete="email" placeholder="Email address" className={inputCls}
                    value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })}
                  />
                )}
                <select
                  required className={inputCls} value={f.society_id}
                  onChange={(e) => setF({ ...f, society_id: e.target.value, flat_id: "" })}
                >
                  <option value="" className="bg-navy-900">Select your society…</option>
                  {societies.map((s) => <option key={s.id} value={s.id} className="bg-navy-900">{s.name}</option>)}
                </select>
                {role === "resident" && (
                  <select
                    required disabled={!society} className={inputCls} value={f.flat_id}
                    onChange={(e) => setF({ ...f, flat_id: e.target.value })}
                  >
                    <option value="" className="bg-navy-900">Select your flat…</option>
                    {society?.flats.map((x) => <option key={x.id} value={x.id} className="bg-navy-900">{x.label}</option>)}
                  </select>
                )}
                {role === "admin" && (
                  <>
                    <select required className={inputCls} value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })}>
                      <option value="" className="bg-navy-900">Your committee role…</option>
                      {opts?.designations.map((d) => <option key={d} className="bg-navy-900">{d}</option>)}
                    </select>
                    <fieldset className="rounded-xl border border-white/15 bg-white/5 p-4">
                      <legend className="px-2 text-xs font-semibold uppercase tracking-widest text-slate-400">Permissions you need</legend>
                      <div className="space-y-3">
                        {opts?.permissions.map((p) => (
                          <label key={p.code} className="flex cursor-pointer items-start gap-3 text-sm text-slate-200">
                            <input
                              type="checkbox" className="mt-1 h-4 w-4 accent-teal"
                              checked={perms.includes(p.code)}
                              onChange={(e) => setPerms(e.target.checked ? [...perms, p.code] : perms.filter((c) => c !== p.code))}
                            />
                            <span>{p.label}</span>
                          </label>
                        ))}
                      </div>
                      <p className="mt-3 text-xs text-slate-500">The platform team may grant fewer permissions than you request.</p>
                    </fieldset>
                  </>
                )}
                {(error || loadErr) && <p className="text-sm text-rose-300">{error || loadErr}</p>}
                <button disabled={busy} className="w-full rounded-xl bg-gradient-to-r from-teal to-brand-blue py-3 font-semibold text-navy-950 transition hover:brightness-110 disabled:opacity-60">
                  {busy ? "Submitting…" : "Submit for approval"}
                </button>
              </form>
              <p className="mt-5 text-center text-sm text-slate-400">
                Already approved?{" "}
                <Link href={`/login/${role}`} className="font-semibold text-teal hover:underline">Log in</Link>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
