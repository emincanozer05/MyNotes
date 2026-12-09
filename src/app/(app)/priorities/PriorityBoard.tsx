"use client";

import { useCallback, useMemo, useRef, useState, type DragEvent } from "react";
import { Icon } from "@/components/Icon";
import { PageHeader } from "@/components/PageHeader";
import {
  PRIORITY_LEVELS,
  STARTER_CATEGORIES,
  dueInfo,
  laneItems,
  todayKey,
  type PriorityCategory,
  type PriorityItem,
  type PriorityLevel,
  type PriorityLevelInfo,
  type PriorityTask,
} from "@/lib/priorities";
import {
  deletePriorityCategory,
  deletePriorityItem,
  savePriorityCategories,
  savePriorityItems,
} from "./actions";
import { CategoryDialog, type CategoryDraft } from "./CategoryDialog";
import { ItemDialog, type ItemDraft } from "./ItemDialog";
import { TaskBox } from "./TaskBox";

type SaveState = { kind: "idle" | "saving" | "saved" } | { kind: "error"; message: string };
type Result = { error: string | null };
type Scope = "all" | string;
type DropTarget = { level: PriorityLevel; index: number } | null;

const key = (s: string) => s.toLocaleLowerCase("tr");
const uid = () => crypto.randomUUID();

/**
 * Hedefler ve Öncelikler: tasks/goals grouped into user-defined categories
 * (whose order is itself a priority ranking) and, inside each category, into
 * four priority lanes. Everything lives in local state and is written through
 * to Supabase optimistically, in order.
 */
export function PriorityBoard({
  initialCategories,
  initialItems,
  initialTasks,
  setupError,
  tasksSetupError,
}: {
  initialCategories: PriorityCategory[];
  initialItems: PriorityItem[];
  initialTasks: PriorityTask[];
  setupError: string | null;
  tasksSetupError: string | null;
}) {
  const [categories, setCategories] = useState(() =>
    [...initialCategories].sort((a, b) => a.sort_order - b.sort_order),
  );
  const [items, setItems] = useState(initialItems);
  const [tasks, setTasks] = useState(initialTasks);
  const [scope, setScope] = useState<Scope>(() => initialCategories[0]?.id ?? "all");
  const [query, setQuery] = useState("");
  const [showDone, setShowDone] = useState(false);
  // Items ticked off in this view stay visible (struck through) until the view changes.
  const [justDone, setJustDone] = useState<Set<string>>(new Set());
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [catDialog, setCatDialog] = useState<{ open: boolean; editing: PriorityCategory | null }>({
    open: false,
    editing: null,
  });
  const [itemDialog, setItemDialog] = useState<{
    open: boolean;
    editing: PriorityItem | null;
    preset?: Partial<ItemDraft>;
  }>({ open: false, editing: null });

  // ------------------------------------------------------------ persistence
  const queue = useRef<Promise<void>>(Promise.resolve());
  const inflight = useRef(0);
  const run = useCallback((task: () => Promise<Result>) => {
    inflight.current += 1;
    setSave({ kind: "saving" });
    queue.current = queue.current.then(async () => {
      let error: string | null = null;
      try {
        error = (await task()).error;
      } catch {
        // No answer (flaky connection): retry once before reporting.
        try {
          await new Promise((r) => setTimeout(r, 1500));
          error = (await task()).error;
        } catch {
          error = "Bağlantı hatası: değişiklikler kaydedilemedi.";
        }
      }
      inflight.current -= 1;
      if (error) setSave({ kind: "error", message: error });
      else if (inflight.current === 0) setSave((s) => (s.kind === "error" ? s : { kind: "saved" }));
    });
  }, []);

  const putItems = useCallback(
    (changed: PriorityItem[]) => {
      if (changed.length === 0) return;
      const byId = new Map(changed.map((i) => [i.id, i]));
      setItems((prev) => [
        ...prev.map((i) => byId.get(i.id) ?? i),
        ...changed.filter((c) => !prev.some((p) => p.id === c.id)),
      ]);
      run(() => savePriorityItems(changed));
    },
    [run],
  );

  const putCategories = useCallback(
    (changed: PriorityCategory[]) => {
      if (changed.length === 0) return;
      const byId = new Map(changed.map((c) => [c.id, c]));
      setCategories((prev) =>
        [
          ...prev.map((c) => byId.get(c.id) ?? c),
          ...changed.filter((c) => !prev.some((p) => p.id === c.id)),
        ].sort((a, b) => a.sort_order - b.sort_order),
      );
      run(() => savePriorityCategories(changed));
    },
    [run],
  );

  // ---------------------------------------------------------------- derived
  const rank = useMemo(() => new Map(categories.map((c, i) => [c.id, i])), [categories]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const current = scope === "all" ? null : (catById.get(scope) ?? null);
  const today = todayKey();

  const scoped = useMemo(
    () => (current ? items.filter((i) => i.category_id === current.id) : items),
    [items, current],
  );

  const visible = useMemo(() => {
    const q = key(query.trim());
    return scoped.filter(
      (i) =>
        (showDone || i.status === "todo" || justDone.has(i.id)) &&
        (!q || key(i.title).includes(q) || key(i.notes).includes(q)),
    );
  }, [scoped, query, showDone, justDone]);

  const lanes = useMemo(
    () =>
      new Map(PRIORITY_LEVELS.map((p) => [p.key, laneItems(visible, p.key, rank)] as const)),
    [visible, rank],
  );

  const stats = useMemo(() => {
    const per = new Map<string, { open: number; done: number }>();
    for (const i of items) {
      const s = per.get(i.category_id) ?? { open: 0, done: 0 };
      if (i.status === "done") s.done += 1;
      else s.open += 1;
      per.set(i.category_id, s);
    }
    const open = scoped.filter((i) => i.status === "todo");
    return {
      per,
      totalOpen: items.filter((i) => i.status === "todo").length,
      open: open.length,
      done: scoped.length - open.length,
      overdue: open.filter((i) => i.due_date && i.due_date < today).length,
      openByLevel: new Map(
        PRIORITY_LEVELS.map((p) => [p.key, open.filter((i) => i.priority === p.key).length]),
      ),
    };
  }, [items, scoped, today]);

  function selectScope(next: Scope) {
    setScope(next);
    setJustDone(new Set());
  }

  // ------------------------------------------------------------------ items
  function nextOrder(categoryId: string, level: PriorityLevel) {
    return (
      items
        .filter((i) => i.category_id === categoryId && i.priority === level)
        .reduce((m, i) => Math.max(m, i.sort_order), -1) + 1
    );
  }

  function addItem(title: string, level: PriorityLevel, categoryId: string) {
    const t = title.trim();
    if (!t || !catById.has(categoryId)) return;
    putItems([
      {
        id: uid(),
        category_id: categoryId,
        title: t.slice(0, 300),
        notes: "",
        priority: level,
        status: "todo",
        due_date: null,
        sort_order: nextOrder(categoryId, level),
        completed_at: null,
        created_at: new Date().toISOString(),
      },
    ]);
  }

  function toggleDone(item: PriorityItem) {
    const done = item.status !== "done";
    if (done) setJustDone((s) => new Set(s).add(item.id));
    putItems([
      {
        ...item,
        status: done ? "done" : "todo",
        completed_at: done ? new Date().toISOString() : null,
      },
    ]);
  }

  function saveItemDraft(draft: ItemDraft) {
    const prev = itemDialog.editing;
    if (prev) {
      const moved = prev.category_id !== draft.category_id || prev.priority !== draft.priority;
      const done = draft.status === "done";
      putItems([
        {
          ...prev,
          ...draft,
          sort_order: moved ? nextOrder(draft.category_id, draft.priority) : prev.sort_order,
          completed_at: done ? (prev.completed_at ?? new Date().toISOString()) : null,
        },
      ]);
    } else {
      putItems([
        {
          id: uid(),
          ...draft,
          sort_order: nextOrder(draft.category_id, draft.priority),
          completed_at: draft.status === "done" ? new Date().toISOString() : null,
          created_at: new Date().toISOString(),
        },
      ]);
    }
  }

  function removeItem(id: string) {
    setItems((prev) => prev.filter((i) => i.id !== id));
    run(() => deletePriorityItem(id));
  }

  /** Drops an item into a lane: sets its priority and its place in the lane. */
  function moveItem(id: string, level: PriorityLevel, index: number) {
    const item = items.find((i) => i.id === id);
    if (!item) return;
    if (item.status === "done") {
      if (item.priority !== level) {
        putItems([{ ...item, priority: level, sort_order: nextOrder(item.category_id, level) }]);
      }
      return;
    }
    const lane = laneItems(
      items.filter((i) => i.category_id === item.category_id && i.status === "todo" && i.id !== id),
      level,
      rank,
    );
    // The drop index maps onto the lane only when the lane shows exactly this
    // category's open items (category view, no search); otherwise append.
    const exact = scope !== "all" && !query.trim();
    const at = exact ? Math.min(index, lane.length) : lane.length;
    lane.splice(at, 0, { ...item, priority: level });
    const changed = lane
      .map((i, n) => ({ ...i, sort_order: n }))
      .filter((i) => {
        const before = items.find((x) => x.id === i.id);
        return !before || before.sort_order !== i.sort_order || before.priority !== i.priority;
      });
    putItems(changed);
  }

  /** Moves an item into another category (dropped on a category row). */
  function moveItemToCategory(id: string, categoryId: string) {
    const item = items.find((i) => i.id === id);
    if (!item || item.category_id === categoryId) return;
    putItems([
      { ...item, category_id: categoryId, sort_order: nextOrder(categoryId, item.priority) },
    ]);
  }

  // ------------------------------------------------------------- categories
  function saveCategoryDraft(draft: CategoryDraft) {
    const prev = catDialog.editing;
    if (prev) {
      putCategories([{ ...prev, ...draft }]);
    } else {
      const created: PriorityCategory = {
        id: uid(),
        ...draft,
        sort_order: categories.reduce((m, c) => Math.max(m, c.sort_order), -1) + 1,
      };
      putCategories([created]);
      selectScope(created.id);
    }
  }

  function removeCategory(cat: PriorityCategory) {
    setCategories((prev) => prev.filter((c) => c.id !== cat.id));
    setItems((prev) => prev.filter((i) => i.category_id !== cat.id));
    if (scope === cat.id) selectScope("all");
    run(() => deletePriorityCategory(cat.id));
  }

  function moveCategory(id: string, to: number) {
    const list = categories.filter((c) => c.id !== id);
    const cat = categories.find((c) => c.id === id);
    if (!cat) return;
    list.splice(Math.max(0, Math.min(to, list.length)), 0, cat);
    const changed = list
      .map((c, n) => ({ ...c, sort_order: n }))
      .filter((c) => catById.get(c.id)?.sort_order !== c.sort_order);
    putCategories(changed);
  }

  function addStarterCategories() {
    const created = STARTER_CATEGORIES.map((c, n) => ({ id: uid(), ...c, sort_order: n }));
    putCategories(created);
    selectScope(created[0].id);
  }

  // ------------------------------------------------------------ drag & drop
  const drag = useRef<{ kind: "item" | "category"; id: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dragKind, setDragKind] = useState<"item" | "category" | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget>(null);
  const [catDrop, setCatDrop] = useState<{ id: string; mode: "into" | "before" | "after" } | null>(
    null,
  );

  function startDrag(e: DragEvent, kind: "item" | "category", id: string) {
    drag.current = { kind, id };
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
    // Defer so the browser snapshots the card before it fades.
    requestAnimationFrame(() => {
      setDragging(id);
      setDragKind(kind);
    });
  }

  function endDrag() {
    drag.current = null;
    setDragging(null);
    setDragKind(null);
    setDropTarget(null);
    setCatDrop(null);
  }

  function laneDragOver(e: DragEvent<HTMLElement>, level: PriorityLevel) {
    if (drag.current?.kind !== "item") return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const cards = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-card]")].filter(
      (el) => el.dataset.id !== drag.current?.id,
    );
    let index = cards.length;
    for (let n = 0; n < cards.length; n++) {
      const r = cards[n].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        index = n;
        break;
      }
    }
    if (dropTarget?.level !== level || dropTarget.index !== index) setDropTarget({ level, index });
  }

  function laneDrop(e: DragEvent, level: PriorityLevel) {
    e.preventDefault();
    const d = drag.current;
    if (d?.kind === "item" && dropTarget?.level === level) moveItem(d.id, level, dropTarget.index);
    endDrag();
  }

  function categoryDragOver(e: DragEvent<HTMLElement>, cat: PriorityCategory) {
    const d = drag.current;
    if (!d) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    let mode: "into" | "before" | "after" = "into";
    if (d.kind === "category") {
      if (d.id === cat.id) return setCatDrop(null);
      const r = e.currentTarget.getBoundingClientRect();
      mode = e.clientY < r.top + r.height / 2 ? "before" : "after";
    }
    if (catDrop?.id !== cat.id || catDrop.mode !== mode) setCatDrop({ id: cat.id, mode });
  }

  function categoryDrop(e: DragEvent, cat: PriorityCategory) {
    e.preventDefault();
    const d = drag.current;
    if (d?.kind === "item") moveItemToCategory(d.id, cat.id);
    else if (d?.kind === "category" && catDrop?.id === cat.id && d.id !== cat.id) {
      const others = categories.filter((c) => c.id !== d.id);
      const at = others.findIndex((c) => c.id === cat.id);
      moveCategory(d.id, catDrop.mode === "before" ? at : at + 1);
    }
    endDrag();
  }

  // ----------------------------------------------------------------- render
  const doneShare = stats.open + stats.done > 0 ? stats.done / (stats.open + stats.done) : 0;
  const taskBox = (
    <TaskBox tasks={tasks} setTasks={setTasks} setupError={tasksSetupError} run={run} />
  );

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      <PageHeader
        title="Hedefler ve Öncelikler"
        description="Görev ve hedeflerini kategorilere ayır, her kategoride önem sırasına koy."
        actions={
          <>
            <SaveBadge state={save} />
            <button
              type="button"
              onClick={() => setCatDialog({ open: true, editing: null })}
              className="btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold"
            >
              <Icon name="plus" /> Kategori
            </button>
            <button
              type="button"
              disabled={categories.length === 0}
              onClick={() =>
                setItemDialog({
                  open: true,
                  editing: null,
                  preset: { category_id: current?.id ?? categories[0]?.id },
                })
              }
              className="btn-gradient inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50"
            >
              <Icon name="plus" /> Yeni görev
            </button>
          </>
        }
      />

      {setupError && (
        <p className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[13px] text-rose-700 dark:text-rose-300">
          {setupError}
        </p>
      )}
      {save.kind === "error" && (
        <p className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[13px] text-rose-700 dark:text-rose-300">
          {save.message}
        </p>
      )}

      {categories.length === 0 ? (
        <div className="mx-auto max-w-xl space-y-5">
          <EmptyState
            onStarter={addStarterCategories}
            onCreate={() => setCatDialog({ open: true, editing: null })}
          />
          {taskBox}
        </div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <div className="grid items-start gap-4 md:grid-cols-2 lg:sticky lg:top-20 lg:grid-cols-1">
            {/* ------------------------------------------------ category rail */}
            <aside className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Kategoriler
                </span>
                <span className="text-[11px] text-[var(--muted)]">önem sırası</span>
              </div>
              <ul className="p-1.5" role="list">
                <li>
                  <button
                    type="button"
                    onClick={() => selectScope("all")}
                    aria-pressed={scope === "all"}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors ${
                      scope === "all"
                        ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
                        : "hover:bg-[var(--surface-2)]"
                    }`}
                  >
                    <span aria-hidden className="w-3 shrink-0" />
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--surface-2)] text-[var(--muted)]">
                      <Icon name="layers" className="h-3.5 w-3.5" />
                    </span>
                    <span className="flex-1">Tümü</span>
                    <span className="text-[11px] tabular-nums text-[var(--muted)]">{stats.totalOpen}</span>
                  </button>
                </li>
                {categories.map((cat, n) => {
                  const s = stats.per.get(cat.id) ?? { open: 0, done: 0 };
                  const total = s.open + s.done;
                  const active = scope === cat.id;
                  const hint = catDrop?.id === cat.id ? catDrop.mode : null;
                  return (
                    <li
                      key={cat.id}
                      draggable
                      onDragStart={(e) => startDrag(e, "category", cat.id)}
                      onDragEnd={endDrag}
                      onDragOver={(e) => categoryDragOver(e, cat)}
                      onDragLeave={() => setCatDrop((c) => (c?.id === cat.id ? null : c))}
                      onDrop={(e) => categoryDrop(e, cat)}
                      className={`group relative rounded-md transition-opacity ${
                        dragging === cat.id ? "opacity-40" : ""
                      } ${hint === "into" ? "ring-2 ring-[var(--ring)]" : ""}`}
                    >
                      {hint === "before" && <DropLine className="-top-px" />}
                      {hint === "after" && <DropLine className="-bottom-px" />}
                      <button
                        type="button"
                        onClick={() => selectScope(cat.id)}
                        aria-pressed={active}
                        className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 pr-8 text-left text-[13px] transition-colors [@media(hover:none)]:pr-[5.25rem] ${
                          active
                            ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
                            : "hover:bg-[var(--surface-2)]"
                        }`}
                      >
                        <span
                          aria-label={`${n + 1}. öncelik`}
                          className="w-3 shrink-0 text-center text-[11px] font-semibold tabular-nums text-[var(--muted)]"
                        >
                          {n + 1}
                        </span>
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
                          style={{ background: `${cat.color}1f`, color: cat.color }}
                        >
                          <Icon name={cat.icon} className="h-3.5 w-3.5" />
                        </span>
                        <span
                          className="min-w-0 flex-1 truncate"
                          title={total ? `${cat.name} · ${s.done}/${total} tamamlandı` : cat.name}
                        >
                          {cat.name}
                        </span>
                      </button>
                      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] tabular-nums text-[var(--muted)] transition-opacity group-hover:opacity-0">
                        {s.open}
                      </span>
                      {/* Controls slide over the row end on hover, so names use the full width. */}
                      <span
                        className="touch-show absolute inset-y-0 right-0 flex items-center rounded-r-md pl-3 pr-1 opacity-0 [@media(hover:none)]:!bg-none transition-opacity focus-within:opacity-100 group-hover:opacity-100"
                        style={{
                          background: `linear-gradient(to right, transparent, ${
                            active
                              ? "color-mix(in srgb, var(--brand-1) 12%, var(--surface))"
                              : "var(--surface-2)"
                          } 0.75rem)`,
                        }}
                      >
                        <RailButton
                          label="Önceliğini artır"
                          icon="chevron-up"
                          disabled={n === 0}
                          onClick={() => moveCategory(cat.id, n - 1)}
                        />
                        <RailButton
                          label="Önceliğini azalt"
                          icon="chevron-down"
                          disabled={n === categories.length - 1}
                          onClick={() => moveCategory(cat.id, n + 1)}
                        />
                        <RailButton
                          label="Düzenle"
                          icon="pencil"
                          onClick={() => setCatDialog({ open: true, editing: cat })}
                        />
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="border-t border-[var(--border)] px-3 py-2 text-[11px] leading-relaxed text-[var(--muted)]">
                Sırayı sürükleyerek ya da oklarla değiştir. Bir görevi kategoriye sürüklersen oraya taşınır.
              </p>
            </aside>

            {/* ---------------------------------------------- Görevler (to-dos) */}
            {taskBox}
          </div>

          {/* --------------------------------------------------- main board */}
          <section className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                  style={
                    current
                      ? { background: `${current.color}1f`, color: current.color }
                      : { background: "var(--surface-2)", color: "var(--muted)" }
                  }
                >
                  <Icon name={current?.icon ?? "layers"} className="h-[18px] w-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-[15px] font-semibold">{current?.name ?? "Tüm kategoriler"}</h2>
                    {current && (
                      <span className="shrink-0 rounded bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--muted)]">
                        {(rank.get(current.id) ?? 0) + 1}. öncelik
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center gap-2.5 text-[11px] text-[var(--muted)]">
                    <span className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--surface-3)] sm:w-36">
                      <span
                        className="block h-full rounded-full bg-[var(--brand-1)] transition-[width] duration-500"
                        style={{ width: `${doneShare * 100}%` }}
                      />
                    </span>
                    <span className="tabular-nums">
                      {stats.done}/{stats.open + stats.done} tamamlandı
                    </span>
                    {stats.overdue > 0 && (
                      <span className="font-semibold text-rose-600 dark:text-rose-400">
                        · {stats.overdue} geciken
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <label className="relative flex-1 sm:w-56 sm:flex-none">
                  <span className="sr-only">Görevlerde ara</span>
                  <Icon
                    name="search"
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]"
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Görevlerde ara…"
                    className="w-full border border-[var(--border)] bg-[var(--surface)] py-1.5 pl-8 pr-2 text-[13px] outline-none focus:border-[var(--border-strong)]"
                  />
                </label>
                <button
                  type="button"
                  aria-pressed={showDone}
                  onClick={() => setShowDone((v) => !v)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                    showDone
                      ? "border-transparent bg-[var(--accent-soft)] text-[var(--accent-text)]"
                      : "border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface-2)]"
                  }`}
                >
                  <Icon name="check" className="h-3.5 w-3.5" /> Tamamlananlar
                </button>
              </div>
            </div>

            <div className="@container">
              <div className="grid items-stretch gap-3 @2xl:grid-cols-2 @6xl:grid-cols-4">
              {PRIORITY_LEVELS.map((level) => (
                <Lane
                  key={level.key}
                  level={level}
                  items={lanes.get(level.key) ?? []}
                  openCount={stats.openByLevel.get(level.key) ?? 0}
                  showCategory={!current}
                  categories={categories}
                  catById={catById}
                  defaultCategory={current?.id ?? categories[0].id}
                  today={today}
                  dragging={dragging}
                  itemDragging={dragKind === "item"}
                  drop={dropTarget?.level === level.key ? dropTarget.index : null}
                  onAdd={(title, catId) => addItem(title, level.key, catId)}
                  onToggle={toggleDone}
                  onOpen={(item) => setItemDialog({ open: true, editing: item })}
                  onDragStart={(e, id) => startDrag(e, "item", id)}
                  onDragEnd={endDrag}
                  onDragOver={(e) => laneDragOver(e, level.key)}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setDropTarget((t) => (t?.level === level.key ? null : t));
                    }
                  }}
                  onDrop={(e) => laneDrop(e, level.key)}
                />
              ))}
              </div>
            </div>
          </section>
        </div>
      )}

      <CategoryDialog
        open={catDialog.open}
        editing={catDialog.editing}
        itemCount={
          catDialog.editing
            ? items.filter((i) => i.category_id === catDialog.editing?.id).length
            : 0
        }
        onClose={() => setCatDialog({ open: false, editing: null })}
        onSave={saveCategoryDraft}
        onDelete={removeCategory}
      />
      <ItemDialog
        open={itemDialog.open}
        editing={itemDialog.editing}
        preset={itemDialog.preset}
        categories={categories}
        onClose={() => setItemDialog({ open: false, editing: null })}
        onSave={saveItemDraft}
        onDelete={removeItem}
      />
    </div>
  );
}

// ---------------------------------------------------------------- pieces

function SaveBadge({ state }: { state: SaveState }) {
  if (state.kind === "idle") return null;
  const text =
    state.kind === "saving" ? "Kaydediliyor…" : state.kind === "saved" ? "Kaydedildi" : "Kaydedilemedi";
  return (
    <span
      aria-live="polite"
      className={`hidden text-[11px] sm:inline ${
        state.kind === "error" ? "text-rose-600 dark:text-rose-400" : "text-[var(--muted)]"
      }`}
    >
      {text}
    </span>
  );
}

function DropLine({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-[var(--brand-1)] ${className}`}
    />
  );
}

function RailButton({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: "chevron-up" | "chevron-down" | "pencil";
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-6 w-6 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--surface-3)] hover:text-[var(--foreground)] disabled:pointer-events-none disabled:opacity-30"
    >
      <Icon name={icon} className="h-3.5 w-3.5" />
    </button>
  );
}

function EmptyState({ onStarter, onCreate }: { onStarter: () => void; onCreate: () => void }) {
  return (
    <div className="animate-in mx-auto flex max-w-xl flex-col items-center rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-6 py-12 text-center">
      <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)]">
        <Icon name="target" className="h-6 w-6" />
      </span>
      <h2 className="text-base font-semibold">Önce kategorilerini oluştur</h2>
      <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-[var(--muted)]">
        Görev ve hedeflerini Kariyer, Sağlık, Öğrenme gibi kategorilere ayır; kategorileri kendi
        aralarında sırala, her kategorideki işleri Kritik / Yüksek / Orta / Düşük önceliğe yerleştir.
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={onStarter}
          className="btn-gradient inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold"
        >
          <Icon name="sparkles" /> Örnek kategorilerle başla
        </button>
        <button
          type="button"
          onClick={onCreate}
          className="btn-ghost inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold"
        >
          <Icon name="plus" /> Kendi kategorimi oluştur
        </button>
      </div>
    </div>
  );
}

function Lane({
  level,
  items,
  openCount,
  showCategory,
  categories,
  catById,
  defaultCategory,
  today,
  dragging,
  itemDragging,
  drop,
  onAdd,
  onToggle,
  onOpen,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  level: PriorityLevelInfo;
  items: PriorityItem[];
  openCount: number;
  showCategory: boolean;
  categories: PriorityCategory[];
  catById: Map<string, PriorityCategory>;
  defaultCategory: string;
  today: string;
  dragging: string | null;
  itemDragging: boolean;
  drop: number | null;
  onAdd: (title: string, categoryId: string) => void;
  onToggle: (item: PriorityItem) => void;
  onOpen: (item: PriorityItem) => void;
  onDragStart: (e: DragEvent, id: string) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent<HTMLElement>) => void;
  onDragLeave: (e: DragEvent<HTMLElement>) => void;
  onDrop: (e: DragEvent) => void;
}) {
  const [draft, setDraft] = useState("");
  const [catId, setCatId] = useState(defaultCategory);
  const target = catById.has(catId) && showCategory ? catId : defaultCategory;

  // Drop line position counts only the cards other than the dragged one.
  const others = items.filter((i) => i.id !== dragging);
  const line = <DropLine className="relative inset-x-0 my-0.5 block" />;

  return (
    <section
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      aria-label={`${level.label} öncelik`}
      className="flex min-w-0 flex-col rounded-lg border border-t-[3px] border-[var(--border)] bg-[var(--background)] transition-[background-color,box-shadow]"
      style={{
        // Priority colour as a slim top strip; the frame itself stays neutral.
        borderTopColor: level.color,
        ...(drop !== null
          ? {
              background: `color-mix(in srgb, ${level.color} 6%, var(--background))`,
              boxShadow: `0 0 0 2px color-mix(in srgb, ${level.color} 35%, transparent)`,
            }
          : null),
      }}
    >
      <header className="flex items-baseline gap-2 px-3 pb-2 pt-2.5">
        <h3 className="text-[13px] font-semibold">{level.label}</h3>
        <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--muted)]">{level.hint}</span>
        <span
          className="shrink-0 rounded-full px-1.5 py-px text-[11px] font-semibold tabular-nums"
          style={
            openCount > 0
              ? { background: `color-mix(in srgb, ${level.color} 16%, transparent)`, color: level.color }
              : { background: "var(--surface-2)", color: "var(--muted)" }
          }
          title={`${openCount} açık görev`}
        >
          {openCount}
        </span>
      </header>

      <ul className="flex flex-col gap-1.5 px-2" role="list">
        {items.map((item) => {
          const isDragged = item.id === dragging;
          const before = !isDragged && drop === others.indexOf(item) ? line : null;
          return (
            <li key={item.id}>
              {before}
              <Card
                item={item}
                color={level.color}
                category={showCategory ? catById.get(item.category_id) : undefined}
                today={today}
                faded={isDragged}
                onToggle={() => onToggle(item)}
                onOpen={() => onOpen(item)}
                onDragStart={(e) => onDragStart(e, item.id)}
                onDragEnd={onDragEnd}
              />
            </li>
          );
        })}
        {drop !== null && drop >= others.length && <li>{line}</li>}
        {items.length === 0 &&
          (itemDragging ? (
            <li
              className="flex items-center justify-center rounded-md border border-dashed px-3 py-4 text-center text-[11px] text-[var(--muted)]"
              style={{ borderColor: `color-mix(in srgb, ${level.color} 45%, var(--border))` }}
            >
              Buraya bırak
            </li>
          ) : (
            <li className="px-1.5 py-1 text-[12px] text-[var(--muted)]">Görev yok</li>
          ))}
      </ul>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim()) return;
          onAdd(draft, target);
          setDraft("");
        }}
        className="m-2 mt-1.5 flex items-center gap-1 rounded-md border border-transparent px-1.5 transition-colors focus-within:border-[var(--border-strong)] focus-within:bg-[var(--surface)] hover:bg-[var(--surface-2)] focus-within:hover:bg-[var(--surface)]"
      >
        <Icon name="plus" className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Görev ekle…"
          maxLength={300}
          aria-label={`${level.label} önceliğe görev ekle`}
          className="no-focus-ring min-w-0 flex-1 bg-transparent px-1 py-1.5 text-[13px] outline-none placeholder:text-[var(--muted)]"
        />
        {showCategory && (draft || catId !== defaultCategory) && (
          <select
            value={target}
            onChange={(e) => setCatId(e.target.value)}
            aria-label="Kategori"
            className="max-w-28 shrink-0 border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 text-[11px] text-[var(--muted)]"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </form>
    </section>
  );
}

function Card({
  item,
  color,
  category,
  today,
  faded,
  onToggle,
  onOpen,
  onDragStart,
  onDragEnd,
}: {
  item: PriorityItem;
  color: string;
  category?: PriorityCategory;
  today: string;
  faded: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const done = item.status === "done";
  const due = done ? null : dueInfo(item.due_date, today);
  const dueClass =
    due?.tone === "overdue"
      ? "bg-rose-500/12 text-rose-600 dark:text-rose-400"
      : due?.tone === "today"
        ? "bg-orange-500/12 text-orange-600 dark:text-orange-400"
        : "bg-[var(--surface-2)] text-[var(--muted)]";

  return (
    <div
      data-card
      data-id={item.id}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`prio-card group flex cursor-grab items-start gap-2.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 shadow-[var(--shadow-1)] transition-[opacity,border-color,box-shadow] hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-2)] active:cursor-grabbing ${
        faded ? "opacity-35" : ""
      } ${done ? "opacity-70" : ""}`}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? "Tamamlanmadı olarak işaretle" : "Tamamlandı olarak işaretle"}
        onClick={onToggle}
        className={`prio-check mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors ${
          done ? "prio-check-done text-white" : "hover:bg-[var(--surface-2)]"
        }`}
        style={{ borderColor: color, background: done ? color : undefined }}
      >
        {done && <Icon name="check" className="h-3 w-3" strokeWidth={3} />}
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <span
          className={`block break-words text-[13px] leading-snug ${
            done ? "text-[var(--muted)] line-through" : "font-medium"
          }`}
        >
          {item.title}
        </span>
        {(category || due || item.notes.trim()) && (
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
            {category && (
              <span className="inline-flex max-w-full items-center gap-1 truncate">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: category.color }} />
                {category.name}
              </span>
            )}
            {due && (
              <span className={`inline-flex items-center gap-1 rounded px-1.5 py-px font-medium ${dueClass}`}>
                <Icon name="flag" className="h-3 w-3" />
                {due.label}
              </span>
            )}
            {item.notes.trim() && (
              <span title={item.notes.trim()} className="flex w-full min-w-0 items-start gap-1">
                <Icon name="file-text" className="mt-px h-3 w-3 shrink-0" />
                <span className="line-clamp-2 min-w-0 whitespace-pre-line break-words">
                  {item.notes.trim()}
                </span>
              </span>
            )}
          </span>
        )}
      </button>
    </div>
  );
}
