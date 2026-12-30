"use client";

import { useRef } from "react";
import { QRCodeCanvas } from "qrcode.react";
import jsQR from "jsqr";
import { Camera, Download, Share2 } from "lucide-react";

// QR payload is just the pass code with a prefix. Validity is always checked by the API.
const PREFIX = "DWARAIQ:";

const actionCls =
  "flex items-center gap-2 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20";

export function QrShare({ code, name }: { code: string; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  const toFile = () =>
    new Promise<File | null>((resolve) =>
      canvas.current?.toBlob(
        (b) => resolve(b ? new File([b], `gate-pass-${code}.png`, { type: "image/png" }) : null),
        "image/png",
      ),
    );

  const download = () => {
    if (!canvas.current) return;
    const a = document.createElement("a");
    a.href = canvas.current.toDataURL("image/png");
    a.download = `gate-pass-${code}.png`;
    a.click();
  };

  // The system share sheet (WhatsApp etc.) only exists on HTTPS/localhost; otherwise download.
  const share = async () => {
    const file = await toFile();
    if (!file || !navigator.canShare?.({ files: [file] })) return download();
    try {
      await navigator.share({ files: [file], text: `Gate pass for ${name}. Code: ${code}` });
    } catch {
      /* user closed the share sheet */
    }
  };

  return (
    <div className="flex w-full flex-col items-center gap-3 pt-2">
      <div className="rounded-xl bg-white p-3">
        <QRCodeCanvas ref={canvas} value={PREFIX + code} size={192} marginSize={2} />
      </div>
      <p className="text-xs text-slate-400">Show this at the gate, or tell the guard code {code}.</p>
      <div className="flex gap-2">
        <button type="button" onClick={share} className={actionCls}><Share2 size={14} /> Share</button>
        <button type="button" onClick={download} className={actionCls}><Download size={14} /> Download</button>
      </div>
    </div>
  );
}

async function readCode(file: File): Promise<string | null> {
  const img = await createImageBitmap(file);
  // Downscale large phone photos so decoding stays fast.
  const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  const text = jsQR(data, width, height)?.data;
  const match = text?.match(new RegExp(`^${PREFIX}(\\d{6})$`));
  return match ? match[1] : null;
}

// File input with `capture` opens the camera on phones (works over plain HTTP) and a file picker on PCs.
export function QrScan({
  disabled, onCode, onError,
}: {
  disabled?: boolean;
  onCode: (code: string) => void;
  onError: (msg: string) => void;
}) {
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const code = await readCode(file);
      if (code) onCode(code);
      else onError("No gate pass QR found in that picture. Try again or type the code.");
    } catch {
      onError("Could not read that picture.");
    } finally {
      input.value = "";
    }
  };

  return (
    <label className="mx-6 mb-6 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-white/20 py-3 text-sm font-semibold text-slate-200 focus-within:border-teal hover:border-teal hover:text-teal">
      <Camera size={16} /> Scan QR pass
      <input type="file" accept="image/*" capture="environment" disabled={disabled} onChange={pick} className="sr-only" />
    </label>
  );
}
