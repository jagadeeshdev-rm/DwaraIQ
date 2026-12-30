import { Suspense } from "react";
import { notFound } from "next/navigation";
import LoginForm from "@/components/LoginForm";
import { ROLES, isRole } from "@/lib/roles";

export function generateStaticParams() {
  return Object.keys(ROLES).map((role) => ({ role }));
}

async function Content({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  if (!isRole(role)) notFound();
  return <LoginForm role={role} />;
}

export default function Page({ params }: { params: Promise<{ role: string }> }) {
  return (
    <Suspense fallback={<div className="p-10 text-center text-slate-400">Loading…</div>}>
      <Content params={params} />
    </Suspense>
  );
}
