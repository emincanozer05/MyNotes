"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/Icon";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { LinkPendingOverlay } from "@/components/LinkPending";
import {
  NOTEBOOK_STATUSES,
  searchKey,
  type NotebookCategory,
  type NotebookStatus,
} from "@/lib/notebook";
import { createNotebookEntry, deleteNotebookEntry, setNotebookEntryStatus } from "./actions";
import { CategoryDialog } from "./CategoryDialog";
import { EntryThumb } from "./EntryThumb";
import { StatusPicker } from "./StatusPicker";

export interface NotebookEntryCard {
  id: string;
  title: string;
  category: string;
  createdAt: string;
  /** List thumbnail (data URL), set by paste or right-click upload. */
  cover: string | null;
  authors: string[];
  status: NotebookStatus;
  noteTitles: string[];
  /** Plain text of every titled note (preview + search). */
  text: string;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** Short excerpt around the first match (or the start of the text). */
function excerpt(text: string, query: string, size = 160): string {
  if (!text) return "";
  if (query) {
    const idx = searchKey(text).indexOf(searchKey(query));
    if (idx > 40) {
      const start = idx - 40;
      return `…${text.slice(start, start + size)}${start + size < text.length ? "…" : ""}`;
    }
  }
  return text.length > size ? `${text.slice(0, size)}…` : text;
}

export function NotebookBoard({
  entries,
  categories: initialCategories,
  initialCategory,
}: {
  entries: NotebookEntryCard[];
  categories: NotebookCategory[];
  initialCategory: string;
}) {
  const router = useRouter();
  const [categories, setCategories] = useState(initialCategories);
  const [category, setCategory] = useState(initialCategory);
  const [dialog, setDialog] = useState<"add" | "edit" | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<NotebookStatus | "all">("all");
  // Optimistic status changes, keyed by entry id (server value otherwise).
  const [statusOverride, setStatusOverride] = useState<Map<string, NotebookStatus>>(new Map());
  const [statusError, setStatusError] = useState<string | null>(null);
  const [creating, startCreate] = useTransition();
  const [createError, setCreateError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Keep local state in step with server refreshes (e.g. after router.refresh).
  const [lastCategories, setLastCategories] = useState(initialCategories);
  if (lastCategories !== initialCategories) {
    setLastCategories(initialCategories);
    setCategories(initialCategories);
  }

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  const active = categories.find((c) => c.slug === category) ?? categories[0];
  const known = useMemo(() => new Set(categories.map((c) => c.slug)), [categories]);
  // Pages whose category no longer exists fall under the first tab.
  const entryCategory = (e: NotebookEntryCard) =>
    known.has(e.category) ? e.category : categories[0]?.slug;
  const categoryBySlug = (slug: string | undefined) =>
    categories.find((c) => c.slug === slug) ?? categories[0];

  const q = query.trim();
  const searching = q.length > 0;
  const statusOf = (e: NotebookEntryCard) => statusOverride.get(e.id) ?? e.status;
  const inScope = searching
    ? entries.filter((e) =>
        searchKey(`${e.title} ${e.authors.join(" ")} ${e.noteTitles.join(" ")} ${e.text}`).includes(
          searchKey(q),
        ),
      )
    : entries.filter((e) => entryCategory(e) === active?.slug);
  const statusCounts = new Map<NotebookStatus, number>(
    NOTEBOOK_STATUSES.map((st) => [st.key, inScope.filter((e) => statusOf(e) === st.key).length]),
  );
  const shown =
    statusFilter === "all" ? inScope : inScope.filter((e) => statusOf(e) === statusFilter);

  function changeStatus(e: NotebookEntryCard, next: NotebookStatus) {
    const prev = statusOf(e);
    if (prev === next) return;
    setStatusError(null);
    setStatusOverride((m) => new Map(m).set(e.id, next));
    setNotebookEntryStatus(e.id, next)
      .then((res) => {
        if (res.error) throw new Error(res.error);
      })
      .catch((err: unknown) => {
        setStatusOverride((m) => new Map(m).set(e.id, prev));
        setStatusError(
          `Durum kaydedilemedi: ${err instanceof Error ? err.message : "bağlantı hatası"}`,
        );
      });
  }

  function switchCategory(slug: string) {
    setCategory(slug);
    window.history.replaceState(null, "", `/notebook?category=${slug}`);
  }

  function closeSearch() {
    setSearchOpen(false);
    setQuery("");
  }

  function createEntry() {
    if (!active) return;
    setCreateError(null);
    startCreate(async () => {
      const res = await createNotebookEntry(active.slug);
      if (res.error || !res.id) {
        setCreateError(res.error ?? "Not oluşturulamadı.");
        return;
      }
      router.push(`/notebook/${res.id}`);
    });
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Not Defterim"
        description="Kategorilere ayrılmış kişisel notların — her sayfada başlıklı notlar tut, biçimlendir, görsel ekle."
        actions={
          <>
            <button
              type="button"
              onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
              aria-label="Notlarda ara"
              aria-pressed={searchOpen}
              title="Ara"
              className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                searchOpen
                  ? "border-[var(--border-strong)] bg-[var(--surface-2)] text-[var(--foreground)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--foreground)]"
              }`}
            >
              <Icon name="search" className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={createEntry}
              disabled={creating || !active}
              className="btn-gradient px-3.5 py-1.5 text-sm font-semibold disabled:opacity-60"
            >
              {creating ? "Oluşturuluyor…" : "+ Yeni Not"}
            </button>
          </>
        }
      />

      {createError && (
        <p className="text-sm text-rose-600 dark:text-rose-400">{createError}</p>
      )}

      {searchOpen && (
        <div className="relative">
          <Icon
            name="search"
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
          />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && closeSearch()}
            placeholder="Tüm kategorilerde başlık ve not içeriğinde ara…"
            aria-label="Not Defterim'de ara"
            className="w-full border border-[var(--border)] bg-[var(--surface)] py-2 pl-10 pr-4 text-sm outline-none focus:border-[var(--brand-1)]"
          />
        </div>
      )}

      {/* Kategori sekmeleri */}
      <div className="cat-tabs">
        {categories.map((c) => {
          const isActive = !searching && c.slug === active?.slug;
          return (
            <button
              key={c.slug}
              type="button"
              onClick={() => {
                if (searching) closeSearch();
                switchCategory(c.slug);
              }}
              aria-pressed={isActive}
              className="cat-tab"
            >
              <Icon name={c.icon} className="h-4 w-4" />
              {c.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setDialog("add")}
          className="cat-tab"
        >
          <Icon name="plus" className="h-3.5 w-3.5" />
          Kategori
        </button>
        {active && !searching && (
          <button
            type="button"
            onClick={() => setDialog("edit")}
            aria-label={`${active.label} kategorisini düzenle`}
            title="Kategoriyi düzenle (ad, simge)"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--foreground)]"
          >
            <Icon name="pencil" className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Durum filtresi */}
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Duruma göre filtrele"
          className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1"
        >
          <FilterChip
            label="Tümü"
            count={inScope.length}
            active={statusFilter === "all"}
            onClick={() => setStatusFilter("all")}
          />
          {NOTEBOOK_STATUSES.map((st) => (
            <FilterChip
              key={st.key}
              label={st.label}
              color={st.color}
              count={statusCounts.get(st.key) ?? 0}
              active={statusFilter === st.key}
              onClick={() => setStatusFilter(st.key)}
            />
          ))}
        </div>
        {searching && (
          <p className="text-xs text-[var(--muted)]">
            “{q}” için {shown.length} sonuç
          </p>
        )}
      </div>

      {statusError && (
        <p className="text-sm text-rose-600 dark:text-rose-400">{statusError}</p>
      )}

      {shown.length > 0 ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map((e) => {
            const cat = categoryBySlug(entryCategory(e));
            const preview = excerpt(e.text, q, 140);
            const status = statusOf(e);
            const statusColor =
              NOTEBOOK_STATUSES.find((st) => st.key === status)?.color ?? "var(--border)";
            return (
              <li
                key={e.id}
                className="group relative flex gap-3 rounded-lg border border-l-[3px] border-[var(--border)] bg-[var(--surface)] p-3 transition-colors hover:border-[var(--border-strong)]"
                style={{ borderLeftColor: statusColor }}
              >
                <EntryThumb
                  entryId={e.id}
                  cover={e.cover}
                  fallbackIcon={cat?.icon ?? "file-text"}
                  title={e.title}
                />
                <div className="flex min-w-0 flex-1 flex-col">
                  <Link
                    href={`/notebook/${e.id}`}
                    className="relative -m-1 block rounded-md p-1 pr-7"
                  >
                    <LinkPendingOverlay className="rounded-md" />
                    <span className="line-clamp-2 text-sm font-semibold leading-snug">
                      {e.title}
                    </span>
                    <span
                      className={`mt-0.5 flex items-center gap-1 truncate text-xs ${
                        e.authors.length ? "text-[var(--foreground)]" : "text-[var(--muted)]"
                      }`}
                    >
                      <Icon name="pencil" className="h-3 w-3 shrink-0 text-[var(--muted)]" />
                      <span className="truncate">
                        {e.authors.length ? e.authors.join(", ") : "Yazar belirtilmemiş"}
                      </span>
                    </span>
                    {(preview || searching) && (
                      <span className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--muted)]">
                        {searching && cat ? `${cat.label} · ` : ""}
                        {preview || "Boş sayfa"}
                      </span>
                    )}
                  </Link>
                  <div className="mt-auto flex items-center gap-3 pt-2 text-xs text-[var(--muted)]">
                    <StatusPicker value={status} onChange={(next) => changeStatus(e, next)} />
                    {e.noteTitles.length > 0 && (
                      <span className="hidden sm:inline">{e.noteTitles.length} başlık</span>
                    )}
                    <time dateTime={e.createdAt} className="ml-auto tabular-nums">
                      {dateFmt.format(new Date(e.createdAt))}
                    </time>
                  </div>
                </div>
                <form action={deleteNotebookEntry} className="absolute right-2 top-2">
                  <input type="hidden" name="id" value={e.id} />
                  <ConfirmSubmit
                    ariaLabel="Notu sil"
                    title="Sil"
                    message={`"${e.title}" silinsin mi?`}
                    className="touch-show flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] opacity-0 transition-all hover:bg-rose-500/10 hover:text-rose-600 group-hover:opacity-100"
                  >
                    <Icon name="trash" className="h-3.5 w-3.5" />
                  </ConfirmSubmit>
                </form>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-[var(--border-strong)] p-10 text-center text-sm text-[var(--muted)]">
          {statusFilter !== "all" && inScope.length > 0
            ? `Bu filtrede not yok (${NOTEBOOK_STATUSES.find((st) => st.key === statusFilter)?.label}).`
            : searching
            ? "Aramanla eşleşen not bulunamadı."
            : `${active?.label ?? "Bu"} kategorisinde henüz not yok. Sağ üstteki “+ Yeni Not” ile başla.`}
        </p>
      )}

      <CategoryDialog
        open={dialog !== null}
        onClose={() => setDialog(null)}
        editing={dialog === "edit" ? (active ?? null) : null}
        onSaved={(c) => {
          setCategories((prev) =>
            prev.some((x) => x.slug === c.slug)
              ? prev.map((x) => (x.slug === c.slug ? c : x))
              : [...prev, c],
          );
          switchCategory(c.slug);
          router.refresh();
        }}
        onDeleted={(slug) => {
          const rest = categories.filter((c) => c.slug !== slug);
          setCategories(rest);
          if (rest[0]) switchCategory(rest[0].slug);
          router.refresh();
        }}
      />
    </div>
  );
}

function FilterChip({
  label,
  count,
  color,
  active,
  onClick,
}: {
  label: string;
  count: number;
  color?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] font-semibold transition-colors ${
        active
          ? "bg-[var(--surface-3)] text-[var(--foreground)]"
          : "text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--foreground)]"
      }`}
      style={active && color ? { background: `${color}26`, color } : undefined}
    >
      {color && <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: color }} />}
      {label}
      <span className="text-[11px] font-medium tabular-nums opacity-75">{count}</span>
    </button>
  );
}
