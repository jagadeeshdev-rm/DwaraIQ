"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ShieldCheck, X, XCircle } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { api, post } from "@/lib/api";

type Admin = {
  id: number; name: string; phone: string; email: string; email_verified: boolean; status: string; designation: string; society: string | null;
  requested_permissions: string[]; permissions: string[]; created_at: string;
};
type Resp = { permission_options: { code: string; label: string }[]; admins: Admin[] };

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-300",
  approved: "bg-emerald-500/15 text-emerald-300",
  rejected: "bg-rose-500/15 text-rose-300",
};

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

function AdminCard({
  a, options, onDone, notify,
}: {
  a: Admin;
  options: Resp["permission_options"];
  onDone: () => void;
  notify: (m: string, k?: "ok" | "err") => void;
}) {
  // Start from what they asked for (pending) or what they hold (approved).
  const [sel, setSel] = useState<string[]>(a.status === "approved" ? a.permissions : a.requested_permissions);
  const [busy, setBusy] = useState(false);

  const send = async (decision: "approve" | "reject" | "update") => {
    setBusy(true);
    try {
      await post(`/superadmin/admins/${a.id}/decision`, { decision, ...(decision === "reject" ? {} : { permissions: sel }) });
      notify(
        decision === "approve" ? `${a.name} approved with ${sel.length} permission(s).` :
        decision === "update" ? `${a.name}'s permissions updated.` : `${a.name} rejected.`,
      );
      onDone();
    } catch (e) {
      notify(errMsg(e), "err");
    } finally {
      setBusy(false);
    }
  };

  const toggle = (code: string) => setSel(sel.includes(code) ? sel.filter((c) => c !== code) : [...sel, code]);

  return (
    <div className="glass rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-display text-lg font-semibold text-white">{a.name}</p>
          <p className="text-sm text-slate-400">
            {a.designation || "Admin"} · {a.society ?? "No society"} · +91 {a.phone}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-300">
            {a.email || "No email"}
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${a.email_verified ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"}`}>
              {a.email_verified ? "EMAIL VERIFIED" : "EMAIL NOT VERIFIED"}
            </span>
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${STATUS_STYLE[a.status]}`}>{a.status}</span>
      </div>

      <fieldset className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4">
        <legend className="px-2 text-xs font-semibold uppercase tracking-widest text-slate-400">
          {a.status === "pending" ? "Grant permissions" : "Permissions"}
        </legend>
        <div className="space-y-2.5">
          {options.map((o) => (
            <label key={o.code} className="flex cursor-pointer items-start gap-3 text-sm text-slate-200">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-teal" checked={sel.includes(o.code)} onChange={() => toggle(o.code)} />
              <span>
                {o.label}
                {a.requested_permissions.includes(o.code) && (
                  <span className="ml-2 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300">REQUESTED</span>
                )}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-4 flex flex-wrap gap-2">
        {a.status !== "approved" && (
          <button disabled={busy || sel.length === 0 || !a.email_verified} title={a.email_verified ? "" : "Wait for the admin to verify their email"} onClick={() => send("approve")} className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-navy-950 disabled:opacity-50">
            <CheckCircle2 size={15} /> Approve
          </button>
        )}
        {a.status === "approved" && (
          <button disabled={busy} onClick={() => send("update")} className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-teal to-brand-blue px-4 py-2 text-sm font-bold text-navy-950 disabled:opacity-50">
            <ShieldCheck size={15} /> Save permissions
          </button>
        )}
        {a.status !== "rejected" && (
          <button disabled={busy} onClick={() => send("reject")} className="flex items-center gap-1.5 rounded-lg bg-rose-500/90 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            <XCircle size={15} /> Reject
          </button>
        )}
      </div>
    </div>
  );
}

export default function SuperAdminView() {
  const { user, ready } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState<"pending" | "approved" | "rejected">("pending");
  const [data, setData] = useState<Resp | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ msg: string; kind: "ok" | "err" }>({ msg: "", kind: "ok" });

  const load = useCallback(async () => {
    try {
      setData(await api<Resp>(`/superadmin/admins?status=${tab}`));
      setError("");
    } catch (e) {
      setError(errMsg(e));
    }
  }, [tab]);

  useEffect(() => {
    if (ready && (!user || user.role !== "superadmin")) router.replace("/login/superadmin");
  }, [ready, user, router]);

  useEffect(() => {
    if (!user || user.role !== "superadmin") return;
    const first = setTimeout(load, 0);
    const t = setInterval(load, 8000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load, user]);

  useEffect(() => {
    if (!toast.msg) return;
    const t = setTimeout(() => setToast({ msg: "", kind: "ok" }), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!ready || !user || user.role !== "superadmin") {
    return <div className="p-10 text-center text-slate-400">Loading…</div>;
  }

  const notify = (msg: string, kind: "ok" | "err" = "ok") => setToast({ msg, kind });

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-5 py-10">
      <div>
        <p className="text-sm text-slate-400">Super Admin portal · DwaraIQ platform</p>
        <h1 className="font-display text-3xl font-bold text-white">
          Welcome, <span className="text-gradient">{user.name.split(" ")[0]}</span>
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-400">
          Verify society committee admins and decide exactly what each one can do. Admins cannot approve other admins.
        </p>
      </div>

      <div className="flex w-fit rounded-full bg-white/5 p-1 text-sm font-semibold">
        {(["pending", "approved", "rejected"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-full px-5 py-2 capitalize transition ${tab === t ? "bg-gradient-to-r from-teal to-brand-blue text-navy-950" : "text-slate-300 hover:text-white"}`}
          >
            {t === "pending" ? "Needs approval" : t}
          </button>
        ))}
      </div>

      {error && <p className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</p>}

      {data && data.admins.length === 0 && (
        <p className="glass rounded-2xl p-8 text-center text-sm text-slate-400">
          {tab === "pending" ? "No admin requests waiting. New committee sign-ups appear here." : `No ${tab} admins.`}
        </p>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        {data?.admins.map((a) => (
          <AdminCard key={`${a.id}-${a.status}-${a.permissions.join()}`} a={a} options={data.permission_options} onDone={load} notify={notify} />
        ))}
      </div>

      {toast.msg && (
        <div
          role="status"
          className={`animate-pop fixed bottom-6 right-6 z-50 flex max-w-sm items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl ${
            toast.kind === "ok" ? "border-emerald-400/40 bg-emerald-950/80 text-emerald-100" : "border-rose-400/40 bg-rose-950/80 text-rose-100"
          }`}
        >
          <span className="flex-1">{toast.msg}</span>
          <button onClick={() => setToast({ msg: "", kind: "ok" })} aria-label="Dismiss"><X size={16} /></button>
        </div>
      )}
    </div>
  );
}
