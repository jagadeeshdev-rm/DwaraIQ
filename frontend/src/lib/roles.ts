export type Role = "resident" | "guard" | "admin" | "superadmin";

export const ROLES: Record<
  Role,
  { label: string; desc: string; emoji: string; accent: string }
> = {
  resident: {
    label: "Resident",
    desc: "Owners, tenants & family",
    emoji: "🏠",
    accent: "from-teal-400 to-cyan-500",
  },
  guard: {
    label: "Guard",
    desc: "Security at the gate",
    emoji: "🛡️",
    accent: "from-blue-400 to-indigo-500",
  },
  admin: {
    label: "Admin",
    desc: "Committee & facility manager",
    emoji: "📊",
    accent: "from-violet-400 to-fuchsia-500",
  },
  superadmin: {
    label: "Super Admin",
    desc: "DwaraIQ platform owner",
    emoji: "👑",
    accent: "from-amber-400 to-orange-500",
  },
};

// Roles shown in public marketing sections (platform owner login stays in the Login menu only).
export const PUBLIC_ROLES: Role[] = ["resident", "guard", "admin"];

export const isRole = (v: string): v is Role => v in ROLES;
