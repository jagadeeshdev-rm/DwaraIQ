import { Suspense } from "react";
import { notFound } from "next/navigation";
import RegisterForm from "@/components/RegisterForm";
import SuperAdminRegister from "@/components/SuperAdminRegister";

const REGISTRABLE = ["resident", "guard", "admin", "superadmin"] as const;

export function generateStaticParams() {
  return REGISTRABLE.map((role) => ({ role }));
}

async function Content({ params }: { params: Promise<{ role: string }> }) {
  const { role } = await params;
  if (role === "superadmin") return <SuperAdminRegister />;
  if (role !== "resident" && role !== "guard" && role !== "admin") notFound();
  return <RegisterForm role={role} />;
}

export default function Page({ params }: { params: Promise<{ role: string }> }) {
  return (
    <Suspense fallback={<div className="p-10 text-center text-slate-400">Loading…</div>}>
      <Content params={params} />
    </Suspense>
  );
}
