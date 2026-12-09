"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";

export interface TagFilterOption {
  name: string;
  color?: string | null;
  count: number;
}

const FALLBACK_COLOR = "#78716c";
const key = (s: string) => s.toLocaleLowerCase("tr");

/**
 * Tag filter as a custom dropdown: a trigger showing the active tag's colour
 * dot, name and count, and a popover list (with a quick search when there are
 * many tags). Replaces a native <select>, whose options can't show colours.
 */
export function TagFilterMenu({
  tags,
  active,
  onChange,
  allLabel = "Tüm etiketler",
}: {
  tags: TagFilterOption[];
  /** Active tag name; "" = all. */
  active: string;
  onChange: (name: string) => void;
  allLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const current = active ? tags.find((t) => t.name === active) : undefined;
  const showSearch = tags.length > 7;

  // Option list: "all" first, then tags (most used first, then A–Z).
  const options = useMemo(() => {
    const q = key(query.trim());
    const sorted = [...tags]
      .filter((t) => !q || key(t.name).includes(q))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"));
    return [
      ...(q ? [] : [{ name: "", color: null, count: 0 }]),
      ...sorted,
    ];
  }, [tags, query]);

  function openMenu() {
    setQuery("");
    // Options are rebuilt for an empty query, where "all" is index 0.
    const sorted = [...tags].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"));
    setCursor(active ? sorted.findIndex((t) => t.name === active) + 1 : 0);
    setOpen(true);
  }

  function pick(name: string) {
    onChange(name);
    setOpen(false);
  }

  // Close on outside click / Escape; focus the search box or the list on open.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    (showSearch ? searchRef.current : listRef.current)?.focus();
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, showSearch]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${cursor}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [cursor, open]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(options.length - 1, c + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const o = options[cursor];
      if (o) pick(o.name);
    }
  }

  const dot = (color: string | null | undefined, empty = false) => (
    <span
      aria-hidden
      className="h-2.5 w-2.5 shrink-0 rounded-full"
      style={
        empty
          ? { border: "1.5px solid var(--border-strong)" }
          : { background: color ?? FALLBACK_COLOR }
      }
    />
  );

  return (
    <div ref={rootRef} className="relative" onKeyDown={open ? onKeyDown : undefined}>
      <div
        className={`flex h-9 items-stretch overflow-hidden rounded-md border transition-colors ${
          current
            ? "border-[color-mix(in_srgb,var(--brand-1)_55%,var(--border))] bg-[var(--accent-soft)]"
            : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]"
        }`}
      >
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label="Etikete göre filtrele"
          onClick={() => (open ? setOpen(false) : openMenu())}
          onKeyDown={(e) => {
            if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              openMenu();
            }
          }}
          className="flex min-w-0 items-center gap-2 pl-3 pr-2 text-sm"
        >
          <Icon name="tag" className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
          {current ? (
            <>
              {dot(current.color)}
              <span className="max-w-[10rem] truncate font-semibold text-[var(--accent-text)]">
                {current.name}
              </span>
              <span className="rounded bg-[var(--surface)] px-1.5 text-[11px] font-semibold tabular-nums text-[var(--muted)]">
                {current.count}
              </span>
            </>
          ) : (
            <span className="font-medium">{allLabel}</span>
          )}
          <Icon
            name="chevron-down"
            className={`h-3.5 w-3.5 shrink-0 text-[var(--muted)] transition-transform ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>
        {current && (
          <button
            type="button"
            onClick={() => pick("")}
            title="Filtreyi temizle"
            aria-label="Etiket filtresini temizle"
            className="flex w-8 items-center justify-center border-l border-[color-mix(in_srgb,var(--brand-1)_30%,var(--border))] text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--foreground)]"
          >
            <Icon name="x" className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="animate-pop absolute left-0 top-full z-40 mt-1.5 w-64 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-2)]">
          {showSearch && (
            <div className="border-b border-[var(--border)] p-2">
              <div className="relative">
                <Icon
                  name="search"
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]"
                />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setCursor(0);
                  }}
                  placeholder="Etiket ara…"
                  aria-label="Etiket ara"
                  className="w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] py-1.5 pl-8 pr-2 text-[13px] outline-none focus:border-[var(--brand-1)] focus-visible:outline-none"
                />
              </div>
            </div>
          )}
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-label="Etiketler"
            className="max-h-72 overflow-y-auto p-1 outline-none"
          >
            {options.length === 0 && (
              <li className="px-3 py-4 text-center text-xs text-[var(--muted)]">Eşleşen etiket yok</li>
            )}
            {options.map((o, i) => {
              const selected = o.name === active;
              const isAll = o.name === "";
              return (
                <li
                  key={o.name || "__all"}
                  role="option"
                  aria-selected={selected}
                  data-index={i}
                  onPointerMove={() => setCursor(i)}
                  onClick={() => pick(o.name)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] ${
                    i === cursor ? "bg-[var(--surface-2)]" : ""
                  } ${selected ? "font-semibold text-[var(--accent-text)]" : ""}`}
                >
                  {isAll ? dot(null, true) : dot(o.color)}
                  <span className="min-w-0 flex-1 truncate">{isAll ? allLabel : o.name}</span>
                  {!isAll && (
                    <span className="text-[11px] tabular-nums text-[var(--muted)]">{o.count}</span>
                  )}
                  <span className="flex w-3.5 justify-center">
                    {selected && <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.5} />}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
