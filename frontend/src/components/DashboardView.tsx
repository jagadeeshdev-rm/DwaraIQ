"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, CheckCircle2, Clock, DoorOpen, KeyRound, LogOut, PackageCheck,
  Plus, ShieldCheck, Trash2, UserCheck, Users, X, XCircle,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { api, post } from "@/lib/api";
import { ROLES, type Role } from "@/lib/roles";

type Stat = { label: string; value: number };
type Log = {
  id: number; visitor_name: string; purpose: string; status: string;
  flat_label: string; created_at: string; exit_at: string | null; inside: boolean;
};
type Pass = {
  id: number; visitor_name: string; purpose: string; valid_to: string; max_entries: number;
  entries_used: number; pass_code: string; status: string;
};
type Flat = { id: number; label: string };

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

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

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

function LogTable({ logs, onExit }: { logs: Log[]; onExit?: (id: number) => void }) {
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
              </td>
              <td className="px-6 py-4 text-slate-400">{fmtTime(l.created_at)}</td>
              <td className="px-6 py-4 text-right">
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
function ResidentTools({ refresh, notify, waiting }: { refresh: () => void; notify: (m: string, k?: "ok" | "err") => void; waiting: Log[] }) {
  const passes = useApi<Pass[]>("/passes", 10000);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ visitor_name: "", purpose: "Guest", hours: "6", max_entries: "1" });

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const now = new Date();
      await post("/passes", {
        visitor_name: f.visitor_name.trim(),
        purpose: f.purpose,
        valid_from: now.toISOString(),
        valid_to: new Date(now.getTime() + Number(f.hours) * 3600_000).toISOString(),
        max_entries: Number(f.max_entries),
      });
      notify("Pass created. Share the code with your visitor.");
      setOpen(false);
      setF({ visitor_name: "", purpose: "Guest", hours: "6", max_entries: "1" });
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

  const active = (passes.data ?? []).filter((p) => p.status === "active");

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
            <input required minLength={2} placeholder="Visitor name" className={`${inputCls} sm:col-span-2`} value={f.visitor_name} onChange={(e) => setF({ ...f, visitor_name: e.target.value })} />
            <select className={inputCls} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })}>
              {["Guest", "Electrician", "Plumber", "Delivery", "Cab", "Other"].map((p) => <option key={p} className="bg-navy-900">{p}</option>)}
            </select>
            <select className={inputCls} value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })}>
              {[["2", "Valid 2 hours"], ["6", "Valid 6 hours"], ["24", "Valid 1 day"], ["72", "Valid 3 days"]].map(([v, l]) => <option key={v} value={v} className="bg-navy-900">{l}</option>)}
            </select>
            <select className={inputCls} value={f.max_entries} onChange={(e) => setF({ ...f, max_entries: e.target.value })}>
              {["1", "2", "5", "10"].map((v) => <option key={v} value={v} className="bg-navy-900">{v} {v === "1" ? "entry" : "entries"}</option>)}
            </select>
            <button disabled={busy} className={`${btnCls} sm:col-span-3`}>{busy ? "Creating…" : "Create pass"}</button>
          </form>
        )}
        {active.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-slate-500">No active passes. Create one so your visitor gets in fast.</p>
        ) : (
          <ul className="divide-y divide-white/5">
            {active.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <div>
                  <p className="font-medium text-white">{p.visitor_name} <span className="text-slate-400">· {p.purpose}</span></p>
                  <p className="text-xs text-slate-400">
                    Until {new Date(p.valid_to).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {p.entries_used}/{p.max_entries} used
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono rounded-lg bg-white/10 px-3 py-1.5 text-lg font-bold tracking-[0.25em] text-teal">{p.pass_code}</span>
                  <button onClick={() => cancel(p.id)} aria-label="Cancel pass" className="rounded-lg p-2 text-slate-400 hover:bg-rose-500/10 hover:text-rose-300"><Trash2 size={16} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

/* ---------------- Guard ---------------- */
function GuardTools({ refresh, notify, waiting }: { refresh: () => void; notify: (m: string, k?: "ok" | "err") => void; waiting: Log[] }) {
  const flats = useApi<Flat[]>("/flats");
  const [code, setCode] = useState("");
  const [w, setW] = useState({ flat_id: "", visitor_name: "", purpose: "Guest" });
  const [busy, setBusy] = useState(false);

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const log = await post<Log>("/gate/verify", { pass_code: code });
      notify(`✓ ${log.visitor_name} cleared for ${log.flat_label}. Gate open.`);
      setCode("");
      refresh();
    } catch (err) {
      notify(errMsg(err), "err");
    } finally {
      setBusy(false);
    }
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

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {(stats.data ?? []).map((s, i) => {
          const Icon = STAT_ICONS[i % STAT_ICONS.length];
          return (
            <div key={s.label} className="glass card-hover rounded-2xl p-5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-teal"><Icon size={20} /></span>
              <p className="font-display mt-4 text-3xl font-bold text-white">{s.value}</p>
              <p className="text-sm text-slate-400">{s.label}</p>
            </div>
          );
        })}
      </div>

      {role === "resident" && <ResidentTools refresh={refresh} notify={notify} waiting={waiting} />}
      {role === "guard" && <GuardTools refresh={refresh} notify={notify} waiting={waiting} />}
      {role === "admin" && <AdminTools perms={perms} refresh={refresh} notify={notify} />}

      {canLogs && (
        <Panel title={role === "resident" ? "My visitors" : "Recent gate activity"} right={<span className="text-xs text-slate-500">Live · refreshes every 5s</span>}>
          <LogTable logs={all} onExit={role === "guard" ? exitVisitor : undefined} />
        </Panel>
      )}

      <Toast msg={toast.msg} kind={toast.kind} onClose={() => setToast({ msg: "", kind: "ok" })} />
    </div>
  );
}
