"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { ArrowLeft, Copy, KeyRound, Smartphone, ShieldCheck } from "lucide-react";
import { useAuth, type User } from "@/lib/auth";
import { post, type Tokens } from "@/lib/api";
import { ROLES, type Role } from "@/lib/roles";
import PortalSwitcher from "./PortalSwitcher";

type Session = Tokens & { user: User };
type VerifyResp = Partial<Session> & { mfa_required?: boolean; mfa_token?: string; totp_enrolled?: boolean };
type Step = "phone" | "otp" | "mfa" | "setup" | "recovery";

const primaryBtn =
  "w-full rounded-xl bg-gradient-to-r from-teal to-brand-blue py-3 font-semibold text-navy-950 transition hover:brightness-110 disabled:opacity-60";

export default function LoginForm({ role }: { role: Role }) {
  const info = ROLES[role];
  const { login } = useAuth();
  const router = useRouter();
  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [devOtp, setDevOtp] = useState("");
  const [busy, setBusy] = useState(false);
  // Super Admin 2FA
  const [mfaToken, setMfaToken] = useState("");
  const [secret, setSecret] = useState("");
  const [uri, setUri] = useState("");
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [pending, setPending] = useState<Session | null>(null);
  const [copied, setCopied] = useState(false);

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : "Something went wrong");

  const finish = (s: Session) => {
    login({ access: s.access, refresh: s.refresh }, s.user);
    router.push(`/dashboard/${role}`);
  };

  const sendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[6-9]\d{9}$/.test(phone)) return setError("Enter a valid 10-digit Indian mobile number");
    setError("");
    setBusy(true);
    try {
      const r = await post<{ dev_otp?: string }>("/auth/otp/send", { phone, role }, false);
      setDevOtp(r.dev_otp ?? "");
      setStep("otp");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.length !== 6) return setError("Enter the 6-digit OTP");
    setError("");
    setBusy(true);
    try {
      const r = await post<VerifyResp>("/auth/otp/verify", { phone, role, otp }, false);
      if (r.mfa_required && r.mfa_token) {
        setMfaToken(r.mfa_token);
        setCode("");
        if (r.totp_enrolled) {
          setStep("mfa");
        } else {
          const s = await post<{ secret: string; otpauth_uri: string }>("/auth/mfa/setup", { mfa_token: r.mfa_token }, false);
          setSecret(s.secret);
          setUri(s.otpauth_uri);
          setStep("setup");
        }
        setBusy(false);
        return;
      }
      finish(r as Session);
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };

  const mfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const body = useRecovery ? { mfa_token: mfaToken, recovery_code: recoveryCode } : { mfa_token: mfaToken, code };
      finish(await post<Session>("/auth/mfa/verify", body, false));
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };

  const mfaEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const r = await post<Session & { recovery_codes: string[] }>("/auth/mfa/enable", { mfa_token: mfaToken, code }, false);
      setRecoveryCodes(r.recovery_codes);
      setPending(r); // no login until the owner confirms the recovery codes are saved
      setStep("recovery");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const copyCodes = async () => {
    await navigator.clipboard.writeText(recoveryCodes.join("\n"));
    setCopied(true);
  };

  const submitBtn = (label: string, busyLabel: string) => (
    <button disabled={busy} className={primaryBtn}>{busy ? busyLabel : label}</button>
  );

  return (
    <div className="bg-hero flex min-h-[calc(100vh-4rem)] items-center justify-center px-5 py-12">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-6 inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white">
          <ArrowLeft size={16} /> Back to home
        </Link>
        <PortalSwitcher current={role} />
        <div className="glass rounded-3xl p-8 shadow-2xl">
          <span className={`flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br ${info.accent} text-2xl`}>
            {info.emoji}
          </span>
          <h1 className="font-display mt-5 text-2xl font-bold text-white">{info.label} login</h1>
          <p className="mt-1 text-sm text-slate-400">{info.desc}</p>

          {step === "phone" && (
            <form onSubmit={sendOtp} className="mt-7 space-y-4">
              <label className="block text-sm font-medium text-slate-300" htmlFor="phone">Mobile number</label>
              <div className="flex overflow-hidden rounded-xl border border-white/15 bg-white/5 focus-within:border-teal">
                <span className="flex items-center gap-2 border-r border-white/10 px-4 text-sm text-slate-300">
                  <Smartphone size={16} /> +91
                </span>
                <input
                  id="phone" inputMode="numeric" maxLength={10} autoFocus value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                  placeholder="98765 43210"
                  className="w-full bg-transparent px-4 py-3 text-white outline-none placeholder:text-slate-500"
                />
              </div>
              {error && <p className="text-sm text-rose-300">{error}</p>}
              {submitBtn("Send OTP", "Sending…")}
            </form>
          )}

          {step === "otp" && (
            <form onSubmit={verify} className="mt-7 space-y-4">
              <label className="block text-sm font-medium text-slate-300" htmlFor="otp">
                Enter the 6-digit OTP sent to +91 {phone}
              </label>
              <input
                id="otp" inputMode="numeric" maxLength={6} autoFocus value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                placeholder="••••••"
                className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-center text-2xl tracking-[0.5em] text-white outline-none focus:border-teal"
              />
              {devOtp && (
                <p className="flex items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <ShieldCheck size={14} /> Dev mode: your OTP is <b>{devOtp}</b> (also printed in the API console)
                </p>
              )}
              {error && <p className="text-sm text-rose-300">{error}</p>}
              {submitBtn(role === "superadmin" ? "Continue" : "Verify & login", "Verifying…")}
              <button
                type="button"
                onClick={() => { setStep("phone"); setOtp(""); setError(""); }}
                className="w-full text-sm text-slate-400 hover:text-white"
              >
                Change number
              </button>
            </form>
          )}

          {step === "mfa" && (
            <form onSubmit={mfaVerify} className="mt-7 space-y-4">
              <p className="flex items-center gap-2 text-sm font-medium text-slate-300">
                <ShieldCheck size={16} className="text-teal" /> Two-factor check
              </p>
              {useRecovery ? (
                <>
                  <label className="block text-sm text-slate-300" htmlFor="rc">Enter one of your recovery codes</label>
                  <input
                    id="rc" autoFocus value={recoveryCode} onChange={(e) => setRecoveryCode(e.target.value)}
                    placeholder="xxxx-xxxx-xxxx" autoComplete="off"
                    className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-center font-mono text-lg text-white outline-none focus:border-teal"
                  />
                </>
              ) : (
                <>
                  <label className="block text-sm text-slate-300" htmlFor="totp">Enter the 6-digit code from your authenticator app</label>
                  <input
                    id="totp" inputMode="numeric" maxLength={6} autoFocus autoComplete="one-time-code" value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="••••••"
                    className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-center text-2xl tracking-[0.5em] text-white outline-none focus:border-teal"
                  />
                </>
              )}
              {error && <p className="text-sm text-rose-300">{error}</p>}
              {submitBtn("Verify & login", "Verifying…")}
              <button
                type="button"
                onClick={() => { setUseRecovery(!useRecovery); setError(""); }}
                className="w-full text-sm text-slate-400 hover:text-white"
              >
                {useRecovery ? "Use authenticator app instead" : "Lost your phone? Use a recovery code"}
              </button>
            </form>
          )}

          {step === "setup" && (
            <form onSubmit={mfaEnable} className="mt-7 space-y-4">
              <p className="flex items-center gap-2 text-sm font-medium text-white">
                <KeyRound size={16} className="text-teal" /> Set up two-factor (one time)
              </p>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-300">
                <li>Open Google Authenticator, Authy or similar.</li>
                <li>Scan this QR code (or type the key).</li>
                <li>Enter the 6-digit code it shows.</li>
              </ol>
              <div className="mx-auto w-fit rounded-xl bg-white p-3">
                <QRCodeSVG value={uri} size={168} />
              </div>
              <p className="break-all rounded-lg bg-white/5 px-3 py-2 text-center font-mono text-xs text-slate-300">{secret}</p>
              <input
                inputMode="numeric" maxLength={6} autoFocus autoComplete="one-time-code" value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="6-digit code"
                className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-center text-xl tracking-[0.4em] text-white outline-none focus:border-teal"
              />
              {error && <p className="text-sm text-rose-300">{error}</p>}
              {submitBtn("Turn on two-factor", "Checking…")}
            </form>
          )}

          {step === "recovery" && (
            <div className="mt-7 space-y-4">
              <p className="text-sm font-medium text-white">Save your recovery codes</p>
              <p className="text-sm text-slate-300">
                Each code works once if you lose your phone. They are shown <b>only now</b>. Store them somewhere safe.
              </p>
              <ul className="grid grid-cols-2 gap-2 rounded-xl bg-white/5 p-4 font-mono text-sm text-teal">
                {recoveryCodes.map((c) => <li key={c}>{c}</li>)}
              </ul>
              <button type="button" onClick={copyCodes} className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 py-2.5 text-sm font-semibold text-white hover:bg-white/10">
                <Copy size={15} /> {copied ? "Copied" : "Copy codes"}
              </button>
              <button type="button" disabled={!pending} onClick={() => pending && finish(pending)} className={primaryBtn}>
                I have saved them. Continue
              </button>
            </div>
          )}

          {step === "phone" && (
            <p className="mt-6 border-t border-white/10 pt-5 text-center text-sm text-slate-400">
              New here?{" "}
              <Link href={`/register/${role}`} className="font-semibold text-teal hover:underline">
                Register as {info.label.toLowerCase()}
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
