"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Icon, type IconName } from "@/components/Icon";
import { imageFileToDataUrl } from "@/lib/imageDataUrl";
import { setNotebookEntryCover } from "./actions";

/** Keeps the stored thumbnail small: it is listed inline on every row. */
const THUMB_OPTS = { maxDim: 480, quality: 0.82, keepBelowBytes: 120_000 };
const MAX_DATA_URL = 400_000;

/**
 * Row thumbnail of a notebook page.
 *  - Copy an image anywhere, then hover (or click to select) this box and
 *    press Ctrl/Cmd+V to paste it.
 *  - Right-click (or tap on touch screens) opens the file picker.
 *  - The small × (or Delete while selected) removes the image.
 */
export function EntryThumb({
  entryId,
  cover: initialCover,
  fallbackIcon,
  title,
}: {
  entryId: string;
  cover: string | null;
  fallbackIcon: IconName;
  title: string;
}) {
  const [cover, setCover] = useState(initialCover);
  const [lastInitial, setLastInitial] = useState(initialCover);
  if (lastInitial !== initialCover) {
    setLastInitial(initialCover);
    setCover(initialCover);
  }
  const [hovered, setHovered] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const boxRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function save(next: string | null) {
    const previous = cover;
    setCover(next);
    setError(null);
    startTransition(async () => {
      const res = await setNotebookEntryCover(entryId, next);
      if (res.error) {
        setCover(previous);
        setError(res.error);
      }
    });
  }

  async function applyFile(file: File | null | undefined) {
    if (!file || !file.type.startsWith("image/")) {
      setError("Yalnızca görsel dosyası eklenebilir.");
      return;
    }
    const dataUrl = await imageFileToDataUrl(file, THUMB_OPTS);
    if (dataUrl.length > MAX_DATA_URL) {
      setError("Görsel çok büyük.");
      return;
    }
    save(dataUrl);
  }

  // Paste goes to the box under the pointer, or the selected (focused) one.
  const applyFileRef = useRef(applyFile);
  useEffect(() => {
    applyFileRef.current = applyFile;
  });
  useEffect(() => {
    if (!hovered) return;
    function onPaste(e: ClipboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      const item = Array.from(e.clipboardData?.items ?? []).find((i) =>
        i.type.startsWith("image/"),
      );
      if (!item) return;
      e.preventDefault();
      void applyFileRef.current(item.getAsFile());
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [hovered]);

  const hint = "Görsel: kopyaladığın görseli üzerine gelip Ctrl+V ile yapıştır · sağ tık: dosyadan yükle";

  return (
    <div className="relative shrink-0">
      <button
        ref={boxRef}
        type="button"
        title={error ?? hint}
        aria-label={`${title} görseli — yapıştırmak için Ctrl+V, yüklemek için sağ tık`}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => {
          if (document.activeElement !== boxRef.current) setHovered(false);
        }}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onPointerUp={(e) => {
          // No right-click on touch screens: a tap opens the picker instead.
          if (e.pointerType === "touch") fileRef.current?.click();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          fileRef.current?.click();
        }}
        onKeyDown={(e) => {
          if ((e.key === "Delete" || e.key === "Backspace") && cover) {
            e.preventDefault();
            save(null);
          } else if (e.key === "Enter") {
            e.preventDefault();
            fileRef.current?.click();
          }
        }}
        className={`flex h-16 w-24 items-center sm:h-20 sm:w-32 justify-center overflow-hidden rounded-md border text-[var(--muted)] outline-none transition-colors focus-visible:border-[var(--brand-1)] focus:border-[var(--brand-1)] ${
          cover
            ? "border-[var(--border)]"
            : "border-dashed border-[var(--border-strong)] hover:text-[var(--foreground)]"
        } ${error ? "border-rose-500" : ""} ${pending ? "opacity-60" : ""}`}
      >
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt="" className="h-full w-full object-cover" />
        ) : (
          <Icon name={hovered ? "image" : fallbackIcon} className="h-5 w-5" />
        )}
      </button>
      {cover && (
        <button
          type="button"
          onClick={() => save(null)}
          aria-label="Görseli kaldır"
          title="Görseli kaldır"
          className="touch-show absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] opacity-0 transition-opacity hover:text-rose-600 group-hover:opacity-100"
        >
          <Icon name="x" className="h-2.5 w-2.5" />
        </button>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void applyFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
