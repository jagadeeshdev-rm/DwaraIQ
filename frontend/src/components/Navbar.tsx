"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, LayoutDashboard, LogIn, LogOut, UserCircle } from "lucide-react";
import Logo from "./Logo";
import { useAuth } from "@/lib/auth";
import { ROLES, type Role } from "@/lib/roles";

function useDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return { open, setOpen, ref };
}

function LoginMenu() {
  const { open, setOpen, ref } = useDropdown();
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full bg-gradient-to-r from-teal to-brand-blue px-5 py-2 text-sm font-semibold text-navy-950 shadow-lg shadow-teal/20 transition hover:brightness-110"
      >
        <LogIn size={16} /> Login
        <ChevronDown size={16} className={`transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="menu"
          className="animate-pop absolute right-0 mt-3 w-72 rounded-2xl border border-white/10 bg-navy-950 p-3 text-left shadow-2xl"
        >
          <p className="px-1 pb-2 text-[11px] font-semibold uppercase tracking-widest text-slate-400">
            Sign in as
          </p>
          <div className="flex flex-col gap-2">
            {(Object.keys(ROLES) as Role[]).map((r) => (
              <Link
                key={r}
                href={`/login/${r}`}
                role="menuitem"
                onClick={() => setOpen(false)}
                className={`group flex items-center gap-3 rounded-xl bg-gradient-to-r ${ROLES[r].accent} p-[1.5px] transition hover:brightness-110 hover:shadow-lg`}
              >
                <span className="flex w-full items-center gap-3 rounded-[10px] bg-navy-900 px-3 py-2.5 transition group-hover:bg-navy-900/70">
                  <span className="text-xl">{ROLES[r].emoji}</span>
                  <span className="flex-1 text-sm font-semibold text-white">{ROLES[r].label} login</span>
                  <ArrowRight size={16} className="text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-white" />
                </span>
              </Link>
            ))}
          </div>
          <div className="mt-3 border-t border-white/10 pt-3">
            <p className="px-1 pb-2 text-[11px] font-semibold uppercase tracking-widest text-slate-400">
              New here? Register
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(["resident", "guard", "admin", "superadmin"] as const).map((r) => (
                <Link
                  key={r}
                  href={`/register/${r}`}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="rounded-lg border border-white/15 px-3 py-2 text-center text-sm font-medium text-slate-200 transition hover:border-teal hover:text-teal"
                >
                  {ROLES[r].label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const { open, setOpen, ref } = useDropdown();
  const router = useRouter();
  if (!user) return null;
  const initials = user.name
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="glass flex items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-3 transition hover:border-teal/50"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-teal to-brand-blue text-xs font-bold text-navy-950">
          {initials}
        </span>
        <span className="hidden text-sm font-medium sm:block">{user.name.split(" ")[0]}</span>
        <ChevronDown size={16} className={`transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="menu"
          className="animate-pop absolute right-0 mt-3 w-64 overflow-hidden text-left rounded-2xl border border-white/10 bg-navy-900/95 p-2 shadow-2xl backdrop-blur-xl"
        >
          <div className="px-3 py-3">
            <p className="text-sm font-semibold text-white">{user.name}</p>
            <p className="text-xs text-slate-400">
              {ROLES[user.role].label} · +91 {user.phone}
            </p>
          </div>
          <div className="my-1 h-px bg-white/10" />
          <Link
            href={`/dashboard/${user.role}`}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition hover:bg-white/10"
          >
            <LayoutDashboard size={16} /> Dashboard
          </Link>
          <Link
            href="/profile"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition hover:bg-white/10"
          >
            <UserCircle size={16} /> My profile
          </Link>
          <button
            role="menuitem"
            onClick={() => {
              logout();
              setOpen(false);
              router.push("/");
            }}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-rose-300 transition hover:bg-rose-500/10"
          >
            <LogOut size={16} /> Log out
          </button>
        </div>
      )}
    </div>
  );
}

export default function Navbar() {
  const { user, ready } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <header
      className={`sticky top-0 z-50 transition ${
        scrolled ? "border-b border-white/10 bg-navy-950/80 backdrop-blur-xl" : "bg-transparent"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5">
        <Logo />
        <nav className="hidden items-center gap-8 text-sm text-slate-300 md:flex">
          <Link href="/#features" className="transition hover:text-white">Features</Link>
          <Link href="/#how" className="transition hover:text-white">How it works</Link>
          <Link href="/#roles" className="transition hover:text-white">Who uses it</Link>
          <Link href="/#security" className="transition hover:text-white">Privacy</Link>
        </nav>
        {/* Login / user menu: always top-right */}
        <div className="min-w-[110px] text-right">
          {ready && (user ? <UserMenu /> : <LoginMenu />)}
        </div>
      </div>
    </header>
  );
}
