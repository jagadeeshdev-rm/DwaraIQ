"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { ROLES } from "@/lib/roles";

export default function Profile() {
  const { user, ready } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (ready && !user) router.replace("/");
  }, [ready, user, router]);
  if (!user) return <div className="p-10 text-center text-slate-400">Loading…</div>;

  return (
    <div className="mx-auto max-w-xl px-5 py-12">
      <div className="glass rounded-3xl p-8">
        <h1 className="font-display text-2xl font-bold text-white">My profile</h1>
        <dl className="mt-6 space-y-4 text-sm">
          {[["Name", user.name], ["Mobile", `+91 ${user.phone}`], ...(user.email ? [["Email", user.email]] : []), ["Role", ROLES[user.role].label]].map(([k, v]) => (
            <div key={k} className="flex justify-between border-b border-white/10 pb-3">
              <dt className="text-slate-400">{k}</dt>
              <dd className="font-medium text-white">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
