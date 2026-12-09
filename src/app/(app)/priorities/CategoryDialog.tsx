"use client";

import { useState } from "react";
import { Icon, type IconName } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import { CATEGORY_COLORS, CATEGORY_ICONS, type PriorityCategory } from "@/lib/priorities";

export interface CategoryDraft {
  name: string;
  icon: IconName;
  color: string;
}

/** Add / edit a priority category: name, colour and icon (plus delete). */
export function CategoryDialog({
  open,
  editing,
  itemCount,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  editing: PriorityCategory | null;
  itemCount: number;
  onClose: () => void;
  onSave: (draft: CategoryDraft) => void;
  onDelete: (category: PriorityCategory) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} labelledBy="prio-cat-title" maxWidth="max-w-md">
      {open && (
        <CategoryForm
          key={editing?.id ?? "new"}
          editing={editing}
          itemCount={itemCount}
          onClose={onClose}
          onSave={onSave}
          onDelete={onDelete}
        />
      )}
    </Modal>
  );
}

function CategoryForm({
  editing,
  itemCount,
  onClose,
  onSave,
  onDelete,
}: {
  editing: PriorityCategory | null;
  itemCount: number;
  onClose: () => void;
  onSave: (draft: CategoryDraft) => void;
  onDelete: (category: PriorityCategory) => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [icon, setIcon] = useState<IconName>(editing?.icon ?? "target");
  const [color, setColor] = useState(editing?.color ?? CATEGORY_COLORS[0]);
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const value = name.trim();
    if (!value) return setError("Kategori adı boş olamaz.");
    onSave({ name: value.slice(0, 60), icon, color });
    onClose();
  }

  function remove() {
    if (!editing) return;
    const extra = itemCount > 0 ? ` İçindeki ${itemCount} görev de silinecek.` : "";
    if (!window.confirm(`"${editing.name}" kategorisi silinsin mi?${extra}`)) return;
    onDelete(editing);
    onClose();
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4"
    >
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors"
            style={{ background: `${color}1f`, color }}
          >
            <Icon name={icon} className="h-[18px] w-[18px]" />
          </span>
          <h2 id="prio-cat-title" className="text-lg font-bold">
            {editing ? "Kategoriyi düzenle" : "Yeni kategori"}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Kapat"
          className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-2)]"
        >
          <Icon name="x" />
        </button>
      </div>

      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-[var(--muted)]">Ad</span>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          placeholder="Örn. Kariyer"
          className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--border-strong)]"
        />
      </label>

      <fieldset>
        <legend className="mb-1.5 text-xs font-semibold text-[var(--muted)]">Renk</legend>
        <div className="flex flex-wrap gap-2">
          {CATEGORY_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={c}
              aria-pressed={c === color}
              className="flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-110"
              style={{
                background: c,
                boxShadow: c === color ? `0 0 0 2px var(--surface), 0 0 0 4px ${c}` : undefined,
              }}
            >
              {c === color && <Icon name="check" className="h-3.5 w-3.5 text-white" strokeWidth={3} />}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-1.5 text-xs font-semibold text-[var(--muted)]">Simge</legend>
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
          {CATEGORY_ICONS.map((n) => {
            const selected = n === icon;
            return (
              <button
                key={n}
                type="button"
                onClick={() => setIcon(n)}
                aria-label={n}
                aria-pressed={selected}
                className={`flex aspect-square items-center justify-center rounded-md border transition-colors ${
                  selected
                    ? "border-transparent"
                    : "border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--foreground)]"
                }`}
                style={selected ? { background: `${color}1f`, color, borderColor: color } : undefined}
              >
                <Icon name={n} className="h-[18px] w-[18px]" />
              </button>
            );
          })}
        </div>
      </fieldset>

      {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

      <div className="flex items-center justify-between gap-2 pt-1">
        {editing ? (
          <button
            type="button"
            onClick={remove}
            className="flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
          >
            <Icon name="trash" /> Sil
          </button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="btn-ghost px-4 py-2 text-sm font-semibold">
            Vazgeç
          </button>
          <button type="submit" className="btn-gradient px-4 py-2 text-sm font-semibold">
            Kaydet
          </button>
        </div>
      </div>
    </form>
  );
}
