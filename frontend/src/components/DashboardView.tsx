"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, CheckCircle2, ChevronDown, Clock, DoorOpen, KeyRound, LogOut, PackageCheck,
  Plus, QrCode, ShieldCheck, Trash2, UserCheck, Users, X, XCircle,
} from "lucide-react";
import { QrScan, QrShare } from "./QrPass";
import { useAuth } from "@/lib/auth";
import { api, post } from "@/lib/api";
import { ROLES, type Role } from "@/lib/roles";

type Stat = { label: string; value: number };
type Log = {
  id: number; visitor_name: string; purpose: string; status: string;
  flat_label: string; created_at: string; exit_at: string | null; exit_due: string | null; inside: boolean; overdue: boolean;
};
type Pass = {
  id: number; visitor_name: string; visitor_phone: string; purpose: string; valid_from: string; valid_to: string;
  stay_minutes: number | null; extension_minutes: number; max_entries: number; entries_used: number; pass_code: string; status: string; state: string;
};
type Expected = Pick<Pass, "id" | "visitor_name" | "visitor_phone" | "purpose" | "valid_from" | "valid_to" | "stay_minutes" | "extension_minutes" | "max_entries" | "entries_used"> & { flat_label: string; early: boolean };

// Keep in step with SERVICE_SECTORS in backend/apps/passes/models.py.
const SECTORS = [
  "Electrician", "Plumber", "Carpenter", "Painter", "AC repair", "Appliance repair",
  "Cleaning", "Pest control", "Internet / Cable", "Salon / Beauty", "Tutor", "Other service",
];
const emptyPass = { visitor_name: "", visitor_phone: "", purpose: "Guest", hours: "6", stay: "3", days: "7", extension: "0", arrival: "", entries: "1" };
const QUICK = ["Delivery", "Cab"]; // no time period or entries to fill in
const CURRENT_STATES = ["Upcoming", "Active", "Inside", "Overstaying", "Stepped out"];
const STATE_STYLE: Record<string, string> = {
  Upcoming: "bg-sky-500/15 text-sky-300",
  Active: "bg-teal/15 text-teal",
  Inside: "bg-emerald-500/15 text-emerald-300",
  Overstaying: "bg-rose-500/15 text-rose-300",
  "Stepped out": "bg-amber-500/15 text-amber-300",
}; // anything else is history and shown grey

const VISIT_TYPES = [
  { group: "Short visit", types: ["Guest"] },
  { group: "Family, extended stay", types: ["Relative"] },
  { group: "Delivery & other", types: ["Delivery", "Cab", "Other"] },
  { group: "Services", types: SECTORS },
];
const PASS_GROUPS = [
  { title: "Relatives", has: (p: string) => p === "Relative" },
  { title: "Guests", has: (p: string) => p === "Guest" },
  { title: "Services", has: (p: string) => SECTORS.includes(p) },
  { title: "Delivery & other", has: (p: string) => p !== "Relative" && p !== "Guest" && !SECTORS.includes(p) },
];
type Flat = { id: number; label: string };

/** 90 -> "1.5 h", 2880 -> "2 days". */
const fmtSpan = (minutes: number) =>
  minutes >= 1440 && minutes % 1440 === 0 ? `${minutes / 1440} days` : `${Math.round((minutes / 60) * 100) / 100} h`;

function NumberField({ label, value, onChange, min, max, step = 1 }: { label: string; value: string; onChange: (v: string) => void; min: number; max: number; step?: number }) {
  return (
    <label className="block text-xs text-slate-400">
      {label}
      <input required type="number" min={min} max={max} step={step} className={`${inputCls} mt-1`} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

const STAT_ICONS = [UserCheck, Users, Clock, DoorOpen];

const STATUS_STYLE: Record<string, string> = {
  approved: "bg-emerald-500/15 text-emerald-300",
  leave_at_gate: "bg-sky-500/15 text-sky-300",
  waiting: "bg-amber-500/15 text-amber-300",
  denied: "bg-rose-500/15 text-rose-300",
};
const STATUS_LABEL: Record<string, string> = {
  approved: "Approved", leave_at_gate: "Leave at gate", waiting: "Waiting", denied: "Denied",
};

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

const errMsg =(e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

function useApi<T>(path: string | null, pollMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api<T>(path));
      setError("");
    } catch (e) {
      setError(errMsg(e));
    }
  }, [path]);
  useEffect(() => {
    const first = setTimeout(reload, 0);
    const t = pollMs ? setInterval(reload, pollMs) : undefined;
    return () => {
      clearTimeout(first);
      if (t) clearInterval(t);
    };
  }, [reload, pollMs]);
  return { data, error, reload };
}

const inputCls =
  "w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white outline-none placeholder:text-slate-500 focus:border-teal";
const btnCls =
  "rounded-xl bg-gradient-to-r from-teal to-brand-blue px-5 py-2.5 text-sm font-semibold text-navy-950 transition hover:brightness-110 disabled:opacity-60";

function Panel({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="glass overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between px-6 py-4">
        <h2 className="font-display font-semibold text-white">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function Toast({ msg, kind, onClose }: { msg: string; kind: "ok" | "err"; onClose: () => void }) {
  if (!msg) return null;
  return (
    <div
      role="status"
      className={`animate-pop fixed bottom-6 right-6 z-50 flex max-w-sm items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl ${
        kind === "ok" ? "border-emerald-400/40 bg-emerald-950/80 text-emerald-100" : "border-rose-400/40 bg-rose-950/80 text-rose-100"
      }`}
    >
      <span className="flex-1">{msg}</span>
      <button onClick={onClose} aria-label="Dismiss"><X size={16} /></button>
    </div>
  );
}

// Relatives are extended in days, everyone else in hours.
function ExtendControl({ name, inDays, onExtend }: { name: string; inDays: boolean; onExtend: (minutes: number) => void }) {
  const [amount, setAmount] = useState("1");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onExtend(Math.round(Number(amount) * (inDays ? 1440 : 60))); }} className="mr-3 inline-flex items-center gap-2">
      <input required type="number" min={inDays ? 1 : 0.25} max={inDays ? 180 : 24} step={inDays ? 1 : 0.25} aria-label={`Extra ${inDays ? "days" : "hours"} for ${name}`} className="w-20 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-xs text-white outline-none focus:border-teal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <span className="text-xs text-slate-400">{inDays ? "days" : "h"}</span>
      <button className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20">Extend</button>
    </form>
  );
}

function LogTable({ logs, onExit, onExtend }: { logs: Log[]; onExit?: (id: number) => void; onExtend?: (id: number, minutes: number) => void }) {
  if (!logs.length) return <p className="px-6 pb-6 text-sm text-slate-500">No gate activity yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[600px] text-left text-sm">
        <thead className="bg-white/5 text-xs uppercase tracking-wider text-slate-400">
          <tr>
            {["Visitor", "Purpose", "Flat", "Status", "Time", ""].map((h) => (
              <th key={h} className="px-6 py-3 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {logs.map((l) => (
            <tr key={l.id} className="transition hover:bg-white/5">
              <td className="px-6 py-4 font-medium text-white">{l.visitor_name}</td>
              <td className="px-6 py-4 text-slate-300">{l.purpose}</td>
              <td className="px-6 py-4 text-slate-300">{l.flat_label}</td>
              <td className="px-6 py-4">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${STATUS_STYLE[l.status]}`}>
                  {l.status === "denied" ? <XCircle size={12} /> : <CheckCircle2 size={12} />} {STATUS_LABEL[l.status]}
                </span>
                {l.overdue && (
                  <span className="ml-2 inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-3 py-1 text-xs font-semibold text-rose-300">
                    <AlertTriangle size={12} /> Overstaying
                  </span>
                )}
              </td>
              <td className="px-6 py-4 text-slate-400">
                {fmtTime(l.created_at)}
                {l.exit_due && l.inside && <span className="block text-xs">leave by {fmtDateTime(l.exit_due)}</span>}
              </td>
              <td className="px-6 py-4 text-right">
                {onExtend && l.inside && <ExtendControl name={l.visitor_name} inDays={l.purpose === "Relative"} onExtend={(minutes) => onExtend(l.id, minutes)} />}
                {onExit && l.inside && (
                  <button onClick={() => onExit(l.id)} className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20">
                    <LogOut size={12} /> Mark exit
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------- Resident ---------------- */
// Not a <select>: the browser decides which way that opens. This list is part of the page, so it always opens downward.
function TypePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="sm:col-span-4" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={`${inputCls} flex items-center justify-between`}>
        <span><span className="text-slate-400">Visit type: </span>{value}</span>
        <ChevronDown size={16} className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <div className="mt-2 max-h-60 overflow-y-auto rounded-xl border border-white/15 bg-navy-900 p-2">
          {VISIT_TYPES.map((g) => (
            <div key={g.group}>
              <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{g.group}</p>
              {g.types.map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={t === value}
                  onClick={() => { onChange(t); setOpen(false); }}
                  className={`block w-full rounded-lg px-3 py-1.5 text-left text-sm ${t === value ? "bg-teal/15 text-teal" : "text-white hover:bg-white/10"}`}
                >
                  {t}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ResidentTools({ refresh, notify, waiting }: { refresh: () => void; notify: (m: string, k?: "ok" | "err") => void; waiting: Log[] }) {
  const passes = useApi<Pass[]>("/passes", 5000);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [qrId, setQrId] = useState<number | null>(null);
  const [f, setF] = useState(emptyPass);
  const service = SECTORS.includes(f.purpose);
  const relative = f.purpose === "Relative";
  const quick = QUICK.includes(f.purpose);
  const group = !quick && Number(f.entries) > 1;

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const from = service && f.arrival ? new Date(f.arrival) : new Date();
      // The server sets the window for services (stay counts from gate entry), delivery and cab.
      const length = relative ? Number(f.days) * 24 : Number(f.hours);
      const timing = service
        ? { stay_minutes: Math.round(Number(f.stay) * 60) }
        : quick
          ? {}
          : { valid_to: new Date(from.getTime() + length * 3600_000).toISOString() };
      const created = await post<Pass>("/passes", {
        visitor_name: f.visitor_name.trim(),
        visitor_phone: f.visitor_phone,
        purpose: f.purpose,
        valid_from: from.toISOString(),
        ...timing,
        max_entries: quick ? 1 : Number(f.entries),
        extension_minutes: quick ? 0 : Math.round(Number(f.extension) * (relative ? 1440 : 60)),
      });
      notify(service ? "Guard informed. Tell the code to the service person." : "Pass created. Share the QR or code with your visitor.");
      setQrId(created.id);
      setOpen(false);
      setF(emptyPass);
      passes.reload();
    } catch (err) {
      notify(errMsg(err), "err");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: number) => {
    try {
      await api(`/passes/${id}`, { method: "DELETE" });
      notify("Pass cancelled.");
      passes.reload();
    } catch (err) {
      notify(errMsg(err), "err");
    }
  };

  const decide = async (id: number, decision: string) => {
    try {
      await post(`/gate/requests/${id}/decision`, { decision });
      notify("Decision sent to the gate.");
      refresh();
    } catch (err) {
      notify(errMsg(err), "err");
    }
  };

  const all = passes.data ?? [];
  const current = all.filter((p) => CURRENT_STATES.includes(p.state));
  const past = all.filter((p) => !CURRENT_STATES.includes(p.state));

  const row = (p: Pass) => (
    <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
      <div>
        <p className="font-medium text-white">
          {p.visitor_name} <span className="text-slate-400">· {p.purpose}</span>
          <span className={`ml-2 rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATE_STYLE[p.state] ?? "bg-white/10 text-slate-300"}`}>{p.state}</span>
        </p>
        <p className="text-xs text-slate-400">
          {p.stay_minutes ? "Code works " : ""}{fmtDateTime(p.valid_from)} to {fmtDateTime(p.valid_to)}
          {p.purpose === "Relative" ? " · comes and goes freely" : ` · ${p.entries_used}/${p.max_entries} used`}
          {p.visitor_phone && ` · +91 ${p.visitor_phone}`}
          {p.extension_minutes > 0 && ` · +${fmtSpan(p.extension_minutes)} extension`}
        </p>
        {p.max_entries > 1 && <p className="text-xs text-slate-400">Group of {p.max_entries} led by {p.visitor_name}</p>}
        {p.stay_minutes && p.status === "active" && (
          <p className="text-xs text-teal">Tell this code to the service person. {fmtSpan(p.stay_minutes)} stay, counted from gate entry.</p>
        )}
      </div>
      {p.status === "active" && (
        <div className="flex items-center gap-3">
          <span className="font-mono rounded-lg bg-white/10 px-3 py-1.5 text-lg font-bold tracking-[0.25em] text-teal">{p.pass_code}</span>
          <button onClick={() => setQrId(qrId === p.id ? null : p.id)} aria-label={`QR code for ${p.visitor_name}`} aria-expanded={qrId === p.id} className="rounded-lg p-2 text-slate-400 hover:bg-teal/10 hover:text-teal"><QrCode size={16} /></button>
          <button onClick={() => cancel(p.id)} aria-label="Cancel pass" className="rounded-lg p-2 text-slate-400 hover:bg-rose-500/10 hover:text-rose-300"><Trash2 size={16} /></button>
        </div>
      )}
      {p.status === "active" && qrId === p.id && <QrShare code={p.pass_code} name={p.visitor_name} />}
    </li>
  );

  return (
    <>
      {waiting.length > 0 && (
        <Panel title="Visitors waiting at the gate">
          <div className="grid gap-3 px-6 pb-6 sm:grid-cols-2">
            {waiting.map((w) => (
              <div key={w.id} className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4">
                <p className="font-semibold text-white">{w.visitor_name}</p>
                <p className="text-sm text-slate-300">{w.purpose} · {fmtTime(w.created_at)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button onClick={() => decide(w.id, "approve")} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-navy-950">Approve</button>
                  {w.purpose === "Delivery" && (
                    <button onClick={() => decide(w.id, "leave_at_gate")} className="rounded-lg bg-sky-400 px-3 py-1.5 text-xs font-bold text-navy-950">Leave at gate</button>
                  )}
                  <button onClick={() => decide(w.id, "deny")} className="rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-bold text-white">Deny</button>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <Panel
        title="My visitor passes"
        right={
          <button onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-full bg-gradient-to-r from-teal to-brand-blue px-4 py-2 text-sm font-semibold text-navy-950">
            <Plus size={16} /> New pass
          </button>
        }
      >
        {open && (
          <form onSubmit={create} className="grid gap-3 border-y border-white/10 bg-white/5 px-6 py-5 sm:grid-cols-4">
            <TypePicker value={f.purpose} onChange={(purpose) => setF({ ...f, purpose, extension: "0" })} />
            <input required minLength={2} placeholder={group ? "Lead person's name" : "Visitor name"} aria-label="Visitor name" className={`${inputCls} sm:col-span-2`} value={f.visitor_name} onChange={(e) => setF({ ...f, visitor_name: e.target.value })} />
            <input required={service || group} type="tel" inputMode="numeric" maxLength={10} pattern="\d{10}" placeholder={group ? "Lead person's mobile" : service ? "Mobile number" : "Mobile (optional)"} aria-label="Visitor mobile number" className={`${inputCls} sm:col-span-2`} value={f.visitor_phone} onChange={(e) => setF({ ...f, visitor_phone: e.target.value.replace(/\D/g, "") })} />
            {service && <NumberField label="Stay (hours, max 24)" min={0.5} max={24} step={0.5} value={f.stay} onChange={(stay) => setF({ ...f, stay })} />}
            {relative && <NumberField label="Stay (days, max 180)" min={1} max={180} value={f.days} onChange={(days) => setF({ ...f, days })} />}
            {!service && !relative && !quick && <NumberField label="Valid for (hours, max 24)" min={0.5} max={24} step={0.5} value={f.hours} onChange={(hours) => setF({ ...f, hours })} />}
            {!quick && <NumberField label={relative ? "Extension (days, max 180)" : "Extension (hours, max 24)"} min={0} max={relative ? 180 : 24} step={relative ? 1 : 0.25} value={f.extension} onChange={(extension) => setF({ ...f, extension })} />}
            {!quick && <NumberField label={relative ? "People (max 100)" : "Entries (max 100)"} min={1} max={100} value={f.entries} onChange={(entries) => setF({ ...f, entries })} />}
            {service && (
              <label className="block text-xs text-slate-400">
                Arrives (blank = now)
                <input type="datetime-local" className={`${inputCls} mt-1 [color-scheme:dark]`} value={f.arrival} onChange={(e) => setF({ ...f, arrival: e.target.value })} />
              </label>
            )}
            {group && <p className="text-xs text-teal sm:col-span-4">Everyone else comes in under this person&apos;s name, mobile and code.</p>}
            <button disabled={busy} className={`${btnCls} sm:col-span-4`}>{busy ? "Creating…" : service ? "Inform guard" : "Create pass"}</button>
          </form>
        )}
        {current.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-slate-500">No current passes. Create one so your visitor gets in fast.</p>
        ) : (
          PASS_GROUPS.map((g) => ({ ...g, rows: current.filter((p) => g.has(p.purpose)) })).filter((g) => g.rows.length > 0).map((g) => (
            <section key={g.title} aria-label={g.title}>
              <h3 className="border-t border-white/10 bg-white/5 px-6 py-2 text-xs font-semibold uppercase tracking-wider text-slate-400">{g.title} ({g.rows.length})</h3>
              <ul className="divide-y divide-white/5">{g.rows.map(row)}</ul>
            </section>
          ))
        )}
        {past.length > 0 && (
          <details className="border-t border-white/10">
            <summary className="cursor-pointer px-6 py-3 text-sm font-semibold text-slate-300 hover:text-white">Past 30 days ({past.length})</summary>
            <ul className="max-h-96 divide-y divide-white/5 overflow-y-auto">{past.map(row)}</ul>
          </details>
        )}
      </Panel>
    </>
  );
}

/* ---------------- Guard ---------------- */
function ExpectedPanel({ busy, onAdmit }: { busy: boolean; onAdmit: (id: number, code?: string) => Promise<void> }) {
  const expected = useApi<Expected[]>("/gate/expected", 5000);
  const [q, setQ] = useState("");
  const [codes, setCodes] = useState<Record<number, string>>({});
  const admitRow = async (id: number, code?: string) => {
    await onAdmit(id, code);
    expected.reload();
  };
  const needle = q.trim().toLowerCase();
  const all = expected.data ?? [];
  const rows = all.filter((p) =>
    [p.visitor_name, p.visitor_phone, p.purpose, p.flat_label].some((v) => v.toLowerCase().includes(needle)),
  );
  return (
    <Panel title={`Expected visitors (${all.length})`} right={<Users size={18} className="text-teal" />}>
      <div className="px-6 pb-4">
        <input type="search" placeholder="Search by mobile, name, flat or service" aria-label="Search expected visitors" className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {expected.error && <p className="px-6 pb-4 text-sm text-rose-300">{expected.error}</p>}
      {rows.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-slate-500">{needle ? "No match. Use Walk-in visitor to ask the resident." : "No visitors announced."}</p>
      ) : (
        <ul className="max-h-96 divide-y divide-white/5 overflow-y-auto">
          {rows.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 text-sm">
              <div>
                <p className="font-medium text-white">{p.visitor_name} <span className="text-slate-400">· {p.purpose} · {p.flat_label}</span></p>
                <p className="text-xs text-slate-400">
                  {p.visitor_phone ? `+91 ${p.visitor_phone} · ` : ""}{p.early ? `from ${fmtDateTime(p.valid_from)}` : `until ${fmtDateTime(p.valid_to)}`}
                  {p.stay_minutes ? ` · ${fmtSpan(p.stay_minutes)} stay` : ""}
                  {p.extension_minutes > 0 ? ` · +${fmtSpan(p.extension_minutes)} extension` : ""}
                  {p.max_entries > 1 ? (p.purpose === "Relative" ? ` · group of ${p.max_entries}` : ` · group: ${p.entries_used} of ${p.max_entries} in`) : ""}
                </p>
              </div>
              {p.stay_minutes && !p.early ? (
                <form onSubmit={(e) => { e.preventDefault(); admitRow(p.id, codes[p.id]); }} className="flex items-center gap-2">
                  <input required inputMode="numeric" maxLength={6} pattern="\d{6}" placeholder="Code" aria-label={`Code told by ${p.visitor_name}`} className="w-28 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 font-mono text-sm tracking-widest text-white outline-none focus:border-teal" value={codes[p.id] ?? ""} onChange={(e) => setCodes({ ...codes, [p.id]: e.target.value.replace(/\D/g, "") })} />
                  <button disabled={busy} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-navy-950 disabled:opacity-50">Verify</button>
                </form>
              ) : (
                <button disabled={busy || p.early} onClick={() => admitRow(p.id)} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-navy-950 disabled:opacity-50">
                  {p.early ? "Not yet" : "Admit"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function GuardTools({ refresh, notify, waiting }: { refresh: () => void; notify: (m: string, k?: "ok" | "err") => void; waiting: Log[] }) {
  const flats = useApi<Flat[]>("/flats");
  const [code, setCode] = useState("");
  const [w, setW] = useState({ flat_id: "", visitor_name: "", purpose: "Guest" });
  const [busy, setBusy] = useState(false);

  const admit = async (body: { pass_code?: string; pass_id?: number }) => {
    setBusy(true);
    try {
      const log = await post<Log>("/gate/verify", body);
      notify(`✓ ${log.visitor_name} cleared for ${log.flat_label}. Gate open.`);
      setCode("");
      refresh();
    } catch (err) {
      notify(errMsg(err), "err");
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = (pass_code: string) => admit({ pass_code });

  const verify = (e: React.FormEvent) => {
    e.preventDefault();
    verifyCode(code);
  };

  const walkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post("/gate/requests", { flat_id: Number(w.flat_id), visitor_name: w.visitor_name.trim(), purpose: w.purpose });
      notify("Request sent. Waiting for the resident to decide.");
      setW({ ...w, visitor_name: "" });
      refresh();
    } catch (err) {
      notify(errMsg(err), "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel title="Verify pass code" right={<KeyRound size={18} className="text-teal" />}>
        <form onSubmit={verify} className="flex gap-3 px-6 pb-6">
          <input required inputMode="numeric" maxLength={6} pattern="\d{6}" placeholder="6-digit code" className={`${inputCls} font-mono text-lg tracking-[0.3em]`} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          <button disabled={busy} className={btnCls}><ShieldCheck size={16} className="inline" /> Verify</button>
        </form>
        <QrScan disabled={busy} onCode={verifyCode} onError={(m) => notify(m, "err")} />
      </Panel>
      <Panel title="Walk-in visitor" right={<PackageCheck size={18} className="text-teal" />}>
        <form onSubmit={walkIn} className="grid gap-3 px-6 pb-6 sm:grid-cols-2">
          <select required className={`${inputCls} sm:col-span-2`} value={w.flat_id} onChange={(e) => setW({ ...w, flat_id: e.target.value })}>
            <option value="" className="bg-navy-900">Select flat…</option>
            {(flats.data ?? []).map((f) => <option key={f.id} value={f.id} className="bg-navy-900">{f.label}</option>)}
          </select>
          <input required minLength={2} placeholder="Visitor name" className={inputCls} value={w.visitor_name} onChange={(e) => setW({ ...w, visitor_name: e.target.value })} />
          <select className={inputCls} value={w.purpose} onChange={(e) => setW({ ...w, purpose: e.target.value })}>
            {["Guest", "Delivery", "Cab", "Service", "Other"].map((p) => <option key={p} className="bg-navy-900">{p}</option>)}
          </select>
          <button disabled={busy} className={`${btnCls} sm:col-span-2`}>Ask resident</button>
        </form>
      </Panel>
      <div className="lg:col-span-2">
        <ExpectedPanel busy={busy} onAdmit={(pass_id, pass_code) => admit({ pass_id, pass_code })} />
      </div>
      {waiting.length > 0 && (
        <div className="lg:col-span-2">
          <Panel title={`Awaiting resident (${waiting.length})`}>
            <ul className="divide-y divide-white/5">
              {waiting.map((x) => (
                <li key={x.id} className="flex items-center justify-between px-6 py-3 text-sm">
                  <span className="text-white">{x.visitor_name} <span className="text-slate-400">· {x.flat_label}</span></span>
                  <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">Waiting…</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </div>
  );
}

// Uses /muster (everyone inside) because the activity table only holds the latest entries.
function OverstayPanel({ onExit }: { onExit: (id: number) => Promise<void> }) {
  const inside = useApi<Log[]>("/muster", 5000);
  const late = (inside.data ?? []).filter((l) => l.overdue);
  if (!late.length) return null;
  return (
    <Panel title={`Overstaying (${late.length})`} right={<AlertTriangle size={18} className="text-rose-300" />}>
      <ul className="divide-y divide-white/5">
        {late.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 text-sm">
            <span className="text-white">{l.visitor_name} <span className="text-slate-400">· {l.flat_label} · in since {fmtDateTime(l.created_at)}</span></span>
            <button onClick={async () => { await onExit(l.id); inside.reload(); }} className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20">
              <LogOut size={12} /> Mark exit
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* ---------------- Admin ---------------- */
type Member = { id: number; name: string; phone: string; role: string; status: string; flat: string | null; created_at: string };

const MEMBER_STYLE: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-300",
  approved: "bg-emerald-500/15 text-emerald-300",
  rejected: "bg-rose-500/15 text-rose-300",
};

function AdminTools({ perms, refresh, notify }: { perms: string[]; refresh: () => void; notify: (m: string, k?: "ok" | "err") => void }) {
  const canReview = perms.includes("registrations");
  const canAll = perms.includes("members");
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const path = !canReview ? null : tab === "pending" ? "/admin/registrations?status=pending" : canAll ? "/admin/registrations" : null;
  const list = useApi<Member[]>(path, 5000);
  const [busyId, setBusyId] = useState<number | null>(null);

  const decide = async (m: Member, decision: "approve" | "reject") => {
    setBusyId(m.id);
    try {
      await post(`/admin/registrations/${m.id}/decision`, { decision });
      notify(`${m.name} ${decision === "approve" ? "approved. They can log in now." : "rejected."}`);
      list.reload();
      refresh();
    } catch (err) {
      notify(errMsg(err), "err");
    } finally {
      setBusyId(null);
    }
  };

  const rows = list.data ?? [];
  if (!canReview) {
    return (
      <Panel title="Registrations">
        <p className="px-6 pb-6 text-sm text-slate-400">
          You don&apos;t have the &quot;approve registrations&quot; permission. Ask the DwaraIQ platform team to grant it.
        </p>
      </Panel>
    );
  }
  return (
    <Panel
      title="Registrations"
      right={
        <div className="flex rounded-full bg-white/5 p-1 text-xs font-semibold">
          {(canAll ? (["pending", "all"] as const) : (["pending"] as const)).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-full px-4 py-1.5 transition ${tab === t ? "bg-gradient-to-r from-teal to-brand-blue text-navy-950" : "text-slate-300 hover:text-white"}`}
            >
              {t === "pending" ? "Needs approval" : "All members"}
            </button>
          ))}
        </div>
      }
    >
      {list.error && <p className="px-6 pb-4 text-sm text-rose-300">{list.error}</p>}
      {rows.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-slate-500">
          {tab === "pending" ? "No pending requests. New sign-ups appear here." : "No members yet."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-white/5 text-xs uppercase tracking-wider text-slate-400">
              <tr>
                {["Name", "Mobile", "Role", "Flat", "Status", ""].map((h) => (
                  <th key={h} className="px-6 py-3 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rows.map((m) => (
                <tr key={m.id} className="transition hover:bg-white/5">
                  <td className="px-6 py-4 font-medium text-white">{m.name}</td>
                  <td className="px-6 py-4 text-slate-300">+91 {m.phone}</td>
                  <td className="px-6 py-4 capitalize text-slate-300">{m.role}</td>
                  <td className="px-6 py-4 text-slate-300">{m.flat ?? "—"}</td>
                  <td className="px-6 py-4">
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${MEMBER_STYLE[m.status]}`}>{m.status}</span>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex justify-end gap-2">
                      {m.status !== "approved" && (
                        <button disabled={busyId === m.id} onClick={() => decide(m, "approve")} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-navy-950 disabled:opacity-60">Approve</button>
                      )}
                      {m.status !== "rejected" && (
                        <button disabled={busyId === m.id} onClick={() => decide(m, "reject")} className="rounded-lg bg-rose-500/90 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60">Reject</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/* ---------------- Page ---------------- */
export default function DashboardView({ role }: { role: Role }) {
  const { user, ready } = useAuth();
  const router = useRouter();
  const stats = useApi<Stat[]>("/stats", 5000);
  const perms = user?.permissions ?? [];
  const canLogs = role !== "admin" || perms.includes("logs");
  const logs = useApi<Log[]>(canLogs ? "/gate/logs" : null, 5000);
  const [toast, setToast] = useState<{ msg: string; kind: "ok" | "err" }>({ msg: "", kind: "ok" });

  useEffect(() => {
    if (ready && (!user || user.role !== role)) router.replace(`/login/${role}`);
  }, [ready, user, role, router]);

  useEffect(() => {
    if (!toast.msg) return;
    const t = setTimeout(() => setToast({ msg: "", kind: "ok" }), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const notify = (msg: string, kind: "ok" | "err" = "ok") => setToast({ msg, kind });
  const refresh = () => {
    stats.reload();
    logs.reload();
  };

  if (!ready || !user || user.role !== role) {
    return <div className="p-10 text-center text-slate-400">Loading…</div>;
  }

  const all = logs.data ?? [];
  const waiting = all.filter((l) => l.status === "waiting");
  const exitVisitor = async (id: number) => {
    try {
      await post(`/gate/logs/${id}/exit`);
      notify("Exit recorded.");
      refresh();
    } catch (err) {
      notify(errMsg(err), "err");
    }
  };

  const extendVisit = async (id: number, minutes: number) => {
    try {
      await post(`/gate/logs/${id}/extend`, { minutes });
      notify("Time extended. The guard sees the new leave-by time.");
      refresh();
    } catch (err) {
      notify(errMsg(err), "err");
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-5 py-10">
      <div>
        <p className="text-sm text-slate-400">
          {ROLES[role].label} portal · {user.society}{user.flat ? ` · ${user.flat}` : ""}
        </p>
        <h1 className="font-display text-3xl font-bold text-white">
          Welcome, <span className="text-gradient">{user.name.split(" ")[0]}</span>
        </h1>
        {role === "admin" && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            {user.designation && <span className="rounded-full bg-white/10 px-3 py-1 font-semibold text-white">{user.designation}</span>}
            {perms.length === 0 ? (
              <span className="rounded-full bg-amber-500/15 px-3 py-1 font-semibold text-amber-300">No permissions granted yet</span>
            ) : (
              perms.map((p) => <span key={p} className="rounded-full bg-teal/15 px-3 py-1 font-semibold text-teal">{p}</span>)
            )}
          </div>
        )}
      </div>

      {(stats.error || logs.error) && (
        <p className="flex items-center gap-2 rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle size={16} /> {stats.error || logs.error}
        </p>
      )}

      <div className={`grid gap-5 sm:grid-cols-2 ${(stats.data?.length ?? 0) > 4 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        {(stats.data ?? []).map((s, i) => {
          const Icon = s.label === "Overstaying" ? AlertTriangle : STAT_ICONS[i % STAT_ICONS.length];
          return (
            <div key={s.label} className="glass card-hover rounded-2xl p-5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-teal"><Icon size={20} /></span>
              <p className="font-display mt-4 text-3xl font-bold text-white">{s.value}</p>
              <p className="text-sm text-slate-400">{s.label}</p>
            </div>
          );
        })}
      </div>

      {role === "guard" && <OverstayPanel onExit={exitVisitor} />}
      {role === "resident" && <ResidentTools refresh={refresh} notify={notify} waiting={waiting} />}
      {role === "guard" && <GuardTools refresh={refresh} notify={notify} waiting={waiting} />}
      {role === "admin" && <AdminTools perms={perms} refresh={refresh} notify={notify} />}

      {canLogs && (
        <Panel title={role === "resident" ? "My visitors" : "Recent gate activity"} right={<span className="text-xs text-slate-500">Live · refreshes every 5s</span>}>
          <LogTable logs={all} onExit={role === "guard" ? exitVisitor : undefined} onExtend={role === "resident" ? extendVisit : undefined} />
        </Panel>
      )}

      <Toast msg={toast.msg} kind={toast.kind} onClose={() => setToast({ msg: "", kind: "ok" })} />
    </div>
  );
}
