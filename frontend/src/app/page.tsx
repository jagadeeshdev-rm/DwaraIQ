import Link from "next/link";
import {
  ArrowRight, Baby, BellRing, Camera, CarFront, Clock, Eye, KeyRound,
  PhoneCall, ShieldCheck, Users, WifiOff, Lock, Siren, BadgeCheck,
} from "lucide-react";
import { PUBLIC_ROLES, ROLES, type Role } from "@/lib/roles";
import Logo from "@/components/Logo";

const FEATURES = [
  { icon: Camera, tag: "AI", title: "PhotoMatch Pass", text: "Resident shares the visitor's photo. Guard captures a live face. AI shows a green / amber / red match.", win: "Stops impostors who only know a name" },
  { icon: KeyRound, tag: "SAFETY", title: "Duress PIN", text: "A second PIN that looks like a normal approval but silently alerts security and the committee.", win: "Protects a resident under threat" },
  { icon: Baby, tag: "SAFETY", title: "Child Safe-Exit", text: "Tagged child leaves without a linked adult? Parents are alerted instantly.", win: "Family safety societies pay for" },
  { icon: Clock, tag: "OPS", title: "Overstay Watch", text: "Every pass has an expected exit time. Guard and resident are alerted if the visitor lingers.", win: "Catches people who linger" },
  { icon: PhoneCall, tag: "ACCESS", title: "Call-to-Approve", text: "Residents without smartphones get an automated call in their language: press 1 to allow, 2 to deny.", win: "Covers elderly residents" },
  { icon: WifiOff, tag: "OPS", title: "Offline Gate Mode", text: "Today's passes stay on the gate device. Verify offline, sync when internet returns.", win: "The gate never stops" },
  { icon: Users, tag: "SAFETY", title: "Live Muster List", text: "One tap shows everyone inside: guests, staff and vendors, per tower.", win: "Emergency evacuation headcount" },
  { icon: BadgeCheck, tag: "COMMUNITY", title: "Staff Trust Score", text: "Maids, drivers and cooks carry police verification, attendance and ratings.", win: "Safer hiring across flats" },
  { icon: CarFront, tag: "AI", title: "Smart Plate (ANPR)", text: "Gate camera reads number plates and auto-opens for registered vehicles.", win: "Faster, auto-logged entry" },
  { icon: Lock, tag: "PRIVACY", title: "Privacy Vault", text: "Photos auto-delete after 30 days, consent captured at the gate, every access audited.", win: "DPDP compliance as a selling point" },
];

const TAG_COLORS: Record<string, string> = {
  AI: "bg-violet-500/15 text-violet-300",
  SAFETY: "bg-rose-500/15 text-rose-300",
  OPS: "bg-sky-500/15 text-sky-300",
  ACCESS: "bg-cyan-500/15 text-cyan-300",
  COMMUNITY: "bg-amber-500/15 text-amber-300",
  PRIVACY: "bg-emerald-500/15 text-emerald-300",
};

const STATS = [
  ["10", "Unique features"],
  ["3", "Web portals"],
  ["<5s", "Resident decision"],
  ["30d", "Photo auto-delete"],
];

const PROBLEMS = [
  ["Slow, fakeable checks", "Paper registers and intercom calls are slow, and anyone can claim \"I'm from Flat 402's office\"."],
  ["A name isn't an identity", "\"Ravi, electrician\" matches anyone. Residents can't tell the guard who exactly is coming."],
  ["Real-world gaps", "Elderly residents without smartphones, power cuts and patchy internet break most digital systems."],
  ["No emergency picture", "Societies can't answer \"who is inside right now?\" during a fire or evacuation."],
];

const STEPS = [
  ["Resident adds pass", "Photo + valid hours, shared in seconds"],
  ["Guard scans QR", "Live photo captured at the gate"],
  ["AI matches face", "Green opens the gate, amber or red asks the resident"],
  ["Resident decides", "Approve, deny, or duress PIN, live on phone or IVR call"],
  ["Entry logged", "Everyone notified, exit tracked, overstay watched"],
];

export default function Home() {
  return (
    <>
      {/* HERO */}
      <section className="bg-hero relative -mt-16 overflow-hidden pt-16">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 pb-24 pt-20 lg:grid-cols-2 lg:pt-28">
          <div>
            <span className="glass inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium tracking-wide text-teal">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping-slow absolute inline-flex h-full w-full rounded-full bg-teal" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-teal" />
              </span>
              Verified identity · Resident safety
            </span>
            <h1 className="font-display mt-6 text-5xl font-extrabold leading-[1.05] tracking-tight text-white sm:text-6xl">
              Smart gates for <span className="text-gradient">safer communities</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-300">
              Residents share who is coming. Guards verify faces at the gate. Every entry is
              approved, logged and safe.
            </p>
            <div className="mt-9 flex flex-wrap gap-4">
              <Link
                href="/login/resident"
                className="group flex items-center gap-2 rounded-full bg-gradient-to-r from-teal to-brand-blue px-7 py-3.5 font-semibold text-navy-950 shadow-xl shadow-teal/25 transition hover:brightness-110"
              >
                Try the demo
                <ArrowRight size={18} className="transition group-hover:translate-x-1" />
              </Link>
              <Link href="#how" className="glass rounded-full px-7 py-3.5 font-semibold text-white transition hover:bg-white/10">
                See how it works
              </Link>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-slate-400">
              <span>Sign in as</span>
              {PUBLIC_ROLES.map((r) => (
                <Link key={r} href={`/login/${r}`} className="rounded-full border border-white/15 px-3 py-1 font-medium text-slate-200 transition hover:border-teal hover:text-teal">
                  {ROLES[r].emoji} {ROLES[r].label}
                </Link>
              ))}
            </div>
            <dl className="mt-14 grid max-w-lg grid-cols-4 gap-4">
              {STATS.map(([v, l]) => (
                <div key={l}>
                  <dt className="font-display text-2xl font-bold text-white">{v}</dt>
                  <dd className="mt-1 text-xs text-slate-400">{l}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Gate mock card */}
          <div className="relative mx-auto w-full max-w-md">
            <div className="absolute -inset-6 rounded-[2rem] bg-gradient-to-br from-teal/20 to-brand-blue/20 blur-3xl" />
            <div className="glass animate-float relative rounded-3xl p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">Gate 1 · Live</p>
                <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">● Online</span>
              </div>
              <div className="mt-5 flex items-center gap-4 rounded-2xl bg-white/5 p-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-teal to-brand-blue text-3xl">🧑‍🔧</div>
                <div className="flex-1">
                  <p className="font-semibold text-white">Ravi Kumar</p>
                  <p className="text-sm text-slate-400">Electrician · Flat 402, Tower B</p>
                </div>
              </div>
              <div className="mt-4">
                <div className="mb-2 flex justify-between text-sm">
                  <span className="text-slate-300">Face match</span>
                  <span className="font-semibold text-emerald-300">96%</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full w-[96%] rounded-full bg-gradient-to-r from-emerald-400 to-teal" />
                </div>
              </div>
              <div className="mt-5 flex items-center gap-3 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4">
                <ShieldCheck className="text-emerald-300" />
                <div>
                  <p className="text-sm font-semibold text-emerald-200">Gate opened · 2.1s</p>
                  <p className="text-xs text-emerald-200/70">Resident notified · Entry logged</p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3 text-center text-xs">
                {[["Inside now", "148"], ["Visitors today", "312"], ["Alerts", "0"]].map(([l, v]) => (
                  <div key={l} className="rounded-xl bg-white/5 py-3">
                    <p className="font-display text-lg font-bold text-white">{v}</p>
                    <p className="text-slate-400">{l}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* PROBLEM */}
      <section className="mx-auto max-w-7xl px-5 py-20">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal">The problem today</p>
        <h2 className="font-display mt-3 max-w-2xl text-3xl font-bold text-white sm:text-4xl">
          Gate security still runs on names and phone calls
        </h2>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PROBLEMS.map(([t, d]) => (
            <div key={t} className="glass card-hover rounded-2xl border-l-4 !border-l-rose-500 p-6">
              <h3 className="font-display font-semibold text-white">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="scroll-mt-20 bg-navy-900/60 py-20">
        <div className="mx-auto max-w-7xl px-5">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal">Differentiation</p>
          <h2 className="font-display mt-3 max-w-3xl text-3xl font-bold text-white sm:text-4xl">
            Ten features that make it <span className="text-gradient">one of a kind</span>
          </h2>
          <p className="mt-4 max-w-2xl text-slate-400">
            Visitor logs and OTP passes are table stakes. Verified identity plus resident safety is the moat.
          </p>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {FEATURES.map((f, i) => (
              <div key={f.title} className="glass card-hover flex flex-col rounded-2xl p-5">
                <div className="flex items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-teal/80 to-brand-blue/80 text-navy-950">
                    <f.icon size={22} />
                  </span>
                  <span className="text-xs font-bold text-slate-600">{String(i + 1).padStart(2, "0")}</span>
                </div>
                <span className={`mt-4 w-fit rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wider ${TAG_COLORS[f.tag]}`}>
                  {f.tag}
                </span>
                <h3 className="font-display mt-2 font-semibold text-white">{f.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-400">{f.text}</p>
                <p className="mt-4 text-xs font-semibold text-teal">{f.win}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* HOW */}
      <section id="how" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal">How it works</p>
        <h2 className="font-display mt-3 text-3xl font-bold text-white sm:text-4xl">
          In through the gate in seconds
        </h2>
        <ol className="mt-12 grid gap-5 md:grid-cols-5">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="glass relative rounded-2xl p-5">
              <span className="font-display flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-teal to-brand-blue font-bold text-navy-950">
                {i + 1}
              </span>
              <h3 className="font-display mt-4 font-semibold text-white">{t}</h3>
              <p className="mt-1 text-sm text-slate-400">{d}</p>
            </li>
          ))}
        </ol>
        <div className="mt-6 flex flex-wrap gap-3 text-sm">
          <span className="flex items-center gap-2 rounded-full bg-amber-500/10 px-4 py-2 text-amber-200"><Eye size={15} /> Failed match → resident decides live</span>
          <span className="flex items-center gap-2 rounded-full bg-rose-500/10 px-4 py-2 text-rose-200"><Siren size={15} /> Duress PIN → silent alert</span>
          <span className="flex items-center gap-2 rounded-full bg-sky-500/10 px-4 py-2 text-sky-200"><BellRing size={15} /> No response in 30s → SMS / IVR backup</span>
        </div>
      </section>

      {/* ROLES */}
      <section id="roles" className="scroll-mt-20 bg-navy-900/60 py-20">
        <div className="mx-auto max-w-7xl px-5">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal">Who uses it</p>
          <h2 className="font-display mt-3 text-3xl font-bold text-white sm:text-4xl">One platform, three portals</h2>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {PUBLIC_ROLES.map((r) => (
              <Link
                key={r}
                href={`/login/${r}`}
                className="glass card-hover group rounded-3xl p-7"
              >
                <span className={`flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br ${ROLES[r].accent} text-2xl`}>
                  {ROLES[r].emoji}
                </span>
                <h3 className="font-display mt-5 text-xl font-semibold text-white">{ROLES[r].label} portal</h3>
                <p className="mt-1 text-slate-400">{ROLES[r].desc}</p>
                <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-teal">
                  Login <ArrowRight size={16} className="transition group-hover:translate-x-1" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* SECURITY */}
      <section id="security" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20">
        <div className="glass rounded-3xl bg-gradient-to-br from-navy-800/80 to-teal/10 p-8 sm:p-12">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal">Trust is the product</p>
          <h2 className="font-display mt-3 max-w-2xl text-3xl font-bold text-white sm:text-4xl">
            Privacy by design. Built for India&apos;s DPDP Act.
          </h2>
          <ul className="mt-8 grid gap-3 text-slate-300 sm:grid-cols-2">
            {[
              "Consent captured at the gate, in the visitor's language",
              "Photos and face templates auto-deleted after 30 days",
              "Every photo view is audit-logged",
              "Data stays in India (AWS Mumbai)",
              "Residents can download or delete their data",
              "We never sell ad space or visitor data",
            ].map((t) => (
              <li key={t} className="flex items-start gap-3">
                <ShieldCheck size={18} className="mt-0.5 shrink-0 text-teal" /> {t}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <footer className="border-t border-white/10 py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-5 text-sm text-slate-500 sm:flex-row">
          <Logo />
          <nav aria-label="Portal logins" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            {(Object.keys(ROLES) as Role[]).map((r) => (
              <Link key={r} href={`/login/${r}`} className="transition hover:text-white">
                {ROLES[r].label} login
              </Link>
            ))}
          </nav>
          <p>© 2026 DwaraIQ · Smart gates for safer communities</p>
        </div>
      </footer>
    </>
  );
}
