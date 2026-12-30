import Link from "next/link";
import { ROLES, type Role } from "@/lib/roles";

// Lets visitors jump between every login portal (including Super Admin) from any page.
export default function PortalSwitcher({
  current,
  base = "login",
}: {
  current?: Role;
  base?: "login" | "register";
}) {
  return (
    <nav aria-label="Portals" className="mb-5 flex flex-wrap gap-2">
      {(Object.keys(ROLES) as Role[]).map((r) => (
        <Link
          key={r}
          href={`/${base}/${r}`}
          aria-current={r === current ? "page" : undefined}
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
            r === current
              ? "border-teal bg-teal/15 text-teal"
              : "border-white/15 text-slate-300 hover:border-teal hover:text-teal"
          }`}
        >
          <span>{ROLES[r].emoji}</span> {ROLES[r].label}
        </Link>
      ))}
    </nav>
  );
}
