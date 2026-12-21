"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CLUE_IMAGE_MAX_BYTES, CLUE_IMAGE_MAX_SIDE } from "@/lib/clue-image-limits";

/** Shrinks a picture to fit. Redrawing it also drops the photo's hidden data, such as where it was taken. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("This browser can't open that picture. Try a JPEG or PNG");
  });
  for (let side = CLUE_IMAGE_MAX_SIDE; side >= 400; side = Math.round(side * 0.75)) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (blob && blob.size <= CLUE_IMAGE_MAX_BYTES) return blob;
  }
  throw new Error("That picture is too detailed to shrink. Try another one");
}

/** The clue drawer's picture: saved as soon as it's chosen, separately from the text. */
export function CluePicture({ clueId, imageAt }: { clueId: string; imageAt: number | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = `/api/studio/clue-image?clue=${encodeURIComponent(clueId)}`;

  const run = async (request: () => Promise<Response>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await request();
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) throw new Error(data.error);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the picture");
    } finally {
      setBusy(false);
    }
  };

  const upload = (file: File) =>
    run(async () => {
      const form = new FormData();
      form.set("file", await shrink(file), "picture.jpg");
      return fetch(url, { method: "POST", body: form });
    });

  return (
    <div>
      <span className="mb-1 block text-xs font-semibold text-slate-400">Picture (optional, shown with the clue)</span>
      {imageAt !== null && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`${url}&v=${imageAt}`} alt="This clue's picture" className="mb-2 max-h-48 max-w-full rounded-lg border border-line" />
      )}
      <div className="flex items-center gap-3 text-sm">
        <label className="cursor-pointer rounded-lg border border-line px-3 py-1.5 font-semibold text-slate-300 transition-colors focus-within:outline-2 focus-within:outline-[var(--wtq-accent)] hover:border-[var(--wtq-accent)]/60 hover:text-white">
          {busy ? "Saving…" : imageAt !== null ? "Replace picture" : "Add a picture"}
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ""; // choosing the same file again must fire
              if (file) void upload(file);
            }}
          />
        </label>
        {imageAt !== null && (
          <button type="button" disabled={busy} onClick={() => run(() => fetch(url, { method: "DELETE" }))} className="text-slate-400 underline hover:text-white disabled:opacity-50">
            Remove
          </button>
        )}
      </div>
      {error && <p className="mt-1 text-sm text-red-400">{error}</p>}
    </div>
  );
}
