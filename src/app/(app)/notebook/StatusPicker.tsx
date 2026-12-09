"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { NOTEBOOK_STATUSES, type NotebookStatus } from "@/lib/notebook";

/**
 * Coloured status pill (Başlanmadı / Okunuyor / Tamamlandı); clicking it
 * opens a small menu to change the status.
 */
export function StatusPicker({
  value,
  onChange,
}: {
  value: NotebookStatus;
  onChange: (next: NotebookStatus) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = NOTEBOOK_STATUSES.find((s) => s.key === value) ?? NOTEBOOK_STATUSES[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Durum: ${current.label}. Değiştir`}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold transition-[filter] hover:brightness-110"
        style={{ background: `${current.color}22`, color: current.color }}
      >
        <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: current.color }} />
        {current.label}
        <Icon name="chevron-down" className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="menu"
          className="animate-pop absolute bottom-full left-0 z-30 mb-1.5 w-44 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow-[var(--shadow-2)]"
        >
          {NOTEBOOK_STATUSES.map((s) => {
            const selected = s.key === value;
            return (
              <button
                key={s.key}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  onChange(s.key);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-[var(--surface-2)] ${
                  selected ? "font-semibold" : "text-[var(--foreground)]"
                }`}
              >
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                <span className="flex-1">{s.label}</span>
                {selected && <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.5} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
