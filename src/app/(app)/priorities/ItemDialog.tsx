"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import {
  PRIORITY_LEVELS,
  type ItemStatus,
  type PriorityCategory,
  type PriorityItem,
  type PriorityLevel,
} from "@/lib/priorities";

export interface ItemDraft {
  category_id: string;
  title: string;
  notes: string;
  priority: PriorityLevel;
  status: ItemStatus;
  due_date: string | null;
}

/** Add / edit a task or goal: title, notes, category, priority, due date. */
export function ItemDialog({
  open,
  editing,
  preset,
  categories,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  editing: PriorityItem | null;
  preset?: Partial<ItemDraft>;
  categories: PriorityCategory[];
  onClose: () => void;
  onSave: (draft: ItemDraft) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} labelledBy="prio-item-title" maxWidth="max-w-lg">
      {open && (
        <ItemForm
          key={editing?.id ?? "new"}
          editing={editing}
          preset={preset}
          categories={categories}
          onClose={onClose}
          onSave={onSave}
          onDelete={onDelete}
        />
      )}
    </Modal>
  );
}

function ItemForm({
  editing,
  preset,
  categories,
  onClose,
  onSave,
  onDelete,
}: {
  editing: PriorityItem | null;
  preset?: Partial<ItemDraft>;
  categories: PriorityCategory[];
  onClose: () => void;
  onSave: (draft: ItemDraft) => void;
  onDelete: (id: string) => void;
}) {
  const base = editing ?? preset ?? {};
  const [title, setTitle] = useState(base.title ?? "");
  const [notes, setNotes] = useState(base.notes ?? "");
  const [categoryId, setCategoryId] = useState(base.category_id ?? categories[0]?.id ?? "");
  const [priority, setPriority] = useState<PriorityLevel>(base.priority ?? "medium");
  const [due, setDue] = useState(base.due_date ?? "");
  const [done, setDone] = useState(base.status === "done");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const t = title.trim();
    if (!t) return setError("Başlık boş olamaz.");
    if (!categories.some((c) => c.id === categoryId)) return setError("Bir kategori seç.");
    onSave({
      title: t.slice(0, 300),
      notes: notes.slice(0, 5000),
      category_id: categoryId,
      priority,
      status: done ? "done" : "todo",
      due_date: due || null,
    });
    onClose();
  }

  function remove() {
    if (!editing) return;
    if (!window.confirm(`"${editing.title}" silinsin mi?`)) return;
    onDelete(editing.id);
    onClose();
  }

  const fieldClass =
    "w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--border-strong)]";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4"
    >
      <div className="flex items-start justify-between">
        <h2 id="prio-item-title" className="text-lg font-bold">
          {editing ? "Görevi düzenle" : "Yeni görev / hedef"}
        </h2>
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
        <span className="mb-1 block text-xs font-semibold text-[var(--muted)]">Başlık</span>
        <input
          autoFocus={!editing}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={300}
          placeholder="Örn. CSCS sınavına başvur"
          className={fieldClass}
        />
      </label>

      <fieldset>
        <legend className="mb-1.5 text-xs font-semibold text-[var(--muted)]">Öncelik</legend>
        <div className="grid grid-cols-4 gap-1.5">
          {PRIORITY_LEVELS.map((p) => {
            const selected = p.key === priority;
            return (
              <button
                key={p.key}
                type="button"
                aria-pressed={selected}
                onClick={() => setPriority(p.key)}
                className="flex flex-col items-center gap-0.5 rounded-md border px-2 py-2 text-[12px] font-semibold transition-colors"
                style={
                  selected
                    ? { borderColor: p.color, background: `${p.color}1a`, color: p.color }
                    : { borderColor: "var(--border)", color: "var(--muted)" }
                }
              >
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
                  {p.label}
                </span>
                <span className="text-[10px] font-normal opacity-80">{p.hint}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-[var(--muted)]">Kategori</span>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className={fieldClass}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-[var(--muted)]">Son tarih</span>
          <span className="flex gap-1.5">
            <input
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className={fieldClass}
            />
            {due && (
              <button
                type="button"
                onClick={() => setDue("")}
                title="Tarihi kaldır"
                aria-label="Tarihi kaldır"
                className="btn-ghost flex w-9 shrink-0 items-center justify-center"
              >
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
            )}
          </span>
        </label>
      </div>

      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-[var(--muted)]">Notlar</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={4}
          maxLength={5000}
          placeholder="Ayrıntılar, adımlar, bağlantılar…"
          className={`${fieldClass} resize-y leading-relaxed`}
        />
      </label>

      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={done}
          onChange={(e) => setDone(e.target.checked)}
          className="h-4 w-4 accent-[var(--brand-1)]"
        />
        Tamamlandı
      </label>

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
