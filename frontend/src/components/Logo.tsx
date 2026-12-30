import Link from "next/link";

export function ShieldMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 44" fill="none" aria-hidden>
      <defs>
        <linearGradient id="dq-g" x1="0" y1="0" x2="40" y2="44">
          <stop stopColor="#2dd4bf" />
          <stop offset="1" stopColor="#6c8cff" />
        </linearGradient>
      </defs>
      <path d="M20 2 4 8v14c0 11 7 18 16 21 9-3 16-10 16-21V8L20 2Z" fill="url(#dq-g)" />
      <path
        d="M13 14v16M20 12v20M27 14v16M11 21h18"
        stroke="#0a1230"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <ShieldMark />
      <span className="font-display text-xl font-bold tracking-tight text-white">
        Dwara<span className="text-gradient">IQ</span>
      </span>
    </Link>
  );
}
