"use client";

import {
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type DragEvent,
  type KeyboardEvent,
  type SetStateAction,
} from "react";
import { Icon } from "@/components/Icon";
import { sortTasks, type PriorityTask } from "@/lib/priorities";
import { deletePriorityTasks, savePriorityTasks } from "./actions";

type Result = { error: string | null };

/**
 * "Görevler" box: a plain to-do list of things to get done, independent of the
 * categories and priority lanes. Writes go through the board's ordered save
 * queue (`run`), so they share its save badge and error banner.
 */
export function TaskBox({
  tasks,
  setTasks,
  setupError,
  run,
}: {
  tasks: PriorityTask[];
  setTasks: Dispatch<SetStateAction<PriorityTask[]>>;
  setupError: string | null;
  run: (task: () => Promise<Result>) => void;
}) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const dragId = useRef<string | null>(null);

  const { open, done } = useMemo(() => sortTasks(tasks), [tasks]);

  function put(changed: PriorityTask[]) {
    if (changed.length === 0) return;
    const byId = new Map(changed.map((t) => [t.id, t]));
    setTasks((prev) => [
      ...prev.map((t) => byId.get(t.id) ?? t),
      ...changed.filter((c) => !prev.some((p) => p.id === c.id)),
    ]);
    run(() => savePriorityTasks(changed));
  }

  function remove(ids: string[]) {
    if (ids.length === 0) return;
    const gone = new Set(ids);
    setTasks((prev) => prev.filter((t) => !gone.has(t.id)));
    run(() => deletePriorityTasks(ids));
  }

  function add() {
    const title = draft.trim().slice(0, 300);
    if (!title) return;
    put([
      {
        id: crypto.randomUUID(),
        title,
        done: false,
        sort_order: open.reduce((m, t) => Math.max(m, t.sort_order), -1) + 1,
        completed_at: null,
        created_at: new Date().toISOString(),
      },
    ]);
    setDraft("");
  }

  function toggle(task: PriorityTask) {
    const nowDone = !task.done;
    put([
      {
        ...task,
        done: nowDone,
        completed_at: nowDone ? new Date().toISOString() : null,
        // Reopened tasks go back to the end of the open list.
        sort_order: nowDone
          ? task.sort_order
          : open.reduce((m, t) => Math.max(m, t.sort_order), -1) + 1,
      },
    ]);
  }

  function commitEdit() {
    if (!editing) return;
    const task = tasks.find((t) => t.id === editing.id);
    const title = editing.text.trim().slice(0, 300);
    setEditing(null);
    if (!task || title === task.title) return;
    if (!title) remove([task.id]);
    else put([{ ...task, title }]);
  }

  function editKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      commitEdit();
    } else if (e.key === "Escape") {
      setEditing(null);
    }
  }

  // ------------------------------------------------------------ reordering
  function dragStart(e: DragEvent, id: string) {
    dragId.current = id;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
    requestAnimationFrame(() => setDragging(id));
  }

  function dragEnd() {
    dragId.current = null;
    setDragging(null);
    setDropIndex(null);
  }

  function dragOver(e: DragEvent<HTMLUListElement>) {
    if (!dragId.current) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-task]")].filter(
      (el) => el.dataset.id !== dragId.current,
    );
    let index = rows.length;
    for (let n = 0; n < rows.length; n++) {
      const r = rows[n].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        index = n;
        break;
      }
    }
    if (index !== dropIndex) setDropIndex(index);
  }

  function drop(e: DragEvent) {
    e.preventDefault();
    const id = dragId.current;
    const task = open.find((t) => t.id === id);
    if (task && dropIndex !== null) {
      const list = open.filter((t) => t.id !== id);
      list.splice(Math.min(dropIndex, list.length), 0, task);
      const before = new Map(open.map((t) => [t.id, t.sort_order]));
      put(
        list
          .map((t, n) => ({ ...t, sort_order: n }))
          .filter((t) => before.get(t.id) !== t.sort_order),
      );
    }
    dragEnd();
  }

  const others = open.filter((t) => t.id !== dragging);
  const line = <span aria-hidden className="block h-0.5 rounded-full bg-[var(--brand-1)]" />;

  return (
    <section
      aria-label="Görevler"
      className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-2)] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
          <Icon name="check" className="h-3.5 w-3.5" /> Görevler
        </span>
        <span
          className={`rounded-full px-1.5 py-px text-[11px] font-semibold tabular-nums ${
            open.length > 0
              ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
              : "bg-[var(--surface-3)] text-[var(--muted)]"
          }`}
          title={`${open.length} açık görev`}
        >
          {open.length}
        </span>
      </div>

      {setupError ? (
        <p className="px-3 py-3 text-[12px] leading-relaxed text-rose-700 dark:text-rose-300">
          {setupError}
        </p>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
            className="m-2 flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 transition-colors focus-within:border-[var(--border-strong)] focus-within:bg-[var(--surface)]"
          >
            <Icon name="plus" className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Halletmen gereken bir iş yaz…"
              maxLength={300}
              aria-label="Yeni görev"
              className="no-focus-ring min-w-0 flex-1 bg-transparent py-1.5 text-[13px] outline-none placeholder:text-[var(--muted)]"
            />
          </form>

          <div className="max-h-[45vh] overflow-y-auto">
            {open.length === 0 ? (
              <p className="px-3 pb-3 pt-1 text-[12px] text-[var(--muted)]">
                Bekleyen iş yok — yazıp Enter&apos;a bas.
              </p>
            ) : (
              <ul
                role="list"
                className="px-1.5 pb-1.5"
                onDragOver={dragOver}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropIndex(null);
                }}
                onDrop={drop}
              >
                {open.map((task) => {
                  const isDragged = task.id === dragging;
                  const showLine = !isDragged && dropIndex === others.indexOf(task);
                  return (
                    <li key={task.id}>
                      {showLine && line}
                      <TaskRow
                        task={task}
                        faded={isDragged}
                        editing={editing?.id === task.id ? editing.text : null}
                        onToggle={() => toggle(task)}
                        onEdit={() => setEditing({ id: task.id, text: task.title })}
                        onEditChange={(text) => setEditing({ id: task.id, text })}
                        onEditCommit={commitEdit}
                        onEditKey={editKey}
                        onDelete={() => remove([task.id])}
                        onDragStart={(e) => dragStart(e, task.id)}
                        onDragEnd={dragEnd}
                      />
                    </li>
                  );
                })}
                {dropIndex !== null && dropIndex >= others.length && <li>{line}</li>}
              </ul>
            )}

            {done.length > 0 && (
              <div className="border-t border-[var(--border)]">
                <div className="flex items-center justify-between px-3 py-1.5">
                  <button
                    type="button"
                    aria-expanded={showDone}
                    onClick={() => setShowDone((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--foreground)]"
                  >
                    <Icon
                      name="chevron-down"
                      className={`h-3.5 w-3.5 transition-transform ${showDone ? "" : "-rotate-90"}`}
                    />
                    Tamamlananlar ({done.length})
                  </button>
                  {showDone && (
                    <button
                      type="button"
                      onClick={() => remove(done.map((t) => t.id))}
                      className="text-[11px] text-[var(--muted)] hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      Temizle
                    </button>
                  )}
                </div>
                {showDone && (
                  <ul role="list" className="px-1.5 pb-1.5">
                    {done.map((task) => (
                      <li key={task.id}>
                        <TaskRow
                          task={task}
                          faded={false}
                          editing={null}
                          onToggle={() => toggle(task)}
                          onDelete={() => remove([task.id])}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function TaskRow({
  task,
  faded,
  editing,
  onToggle,
  onEdit,
  onEditChange,
  onEditCommit,
  onEditKey,
  onDelete,
  onDragStart,
  onDragEnd,
}: {
  task: PriorityTask;
  faded: boolean;
  editing: string | null;
  onToggle: () => void;
  onEdit?: () => void;
  onEditChange?: (text: string) => void;
  onEditCommit?: () => void;
  onEditKey?: (e: KeyboardEvent<HTMLInputElement>) => void;
  onDelete: () => void;
  onDragStart?: (e: DragEvent) => void;
  onDragEnd?: () => void;
}) {
  const draggable = !!onDragStart && editing === null;
  return (
    <div
      data-task
      data-id={task.id}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`group flex items-start gap-2 rounded-md px-1.5 py-1.5 transition-[opacity,background-color] hover:bg-[var(--surface-2)] ${
        draggable ? "cursor-grab active:cursor-grabbing" : ""
      } ${faded ? "opacity-35" : ""}`}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={task.done}
        aria-label={task.done ? "Tamamlanmadı olarak işaretle" : "Tamamlandı olarak işaretle"}
        onClick={onToggle}
        className={`mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded border-[1.5px] transition-colors ${
          task.done
            ? "border-[var(--brand-1)] bg-[var(--brand-1)] text-white"
            : "border-[var(--border-strong)] hover:border-[var(--brand-1)]"
        }`}
      >
        {task.done && <Icon name="check" className="h-3 w-3" strokeWidth={3} />}
      </button>

      {editing !== null ? (
        <input
          autoFocus
          value={editing}
          onChange={(e) => onEditChange?.(e.target.value)}
          onBlur={onEditCommit}
          onKeyDown={onEditKey}
          maxLength={300}
          aria-label="Görevi düzenle"
          className="no-focus-ring min-w-0 flex-1 border-b border-[var(--border-strong)] bg-transparent text-[13px] leading-snug outline-none focus:border-[var(--muted)]"
        />
      ) : (
        <button
          type="button"
          onClick={onEdit}
          disabled={!onEdit}
          title={onEdit ? "Düzenlemek için tıkla" : undefined}
          className={`min-w-0 flex-1 break-words text-left text-[13px] leading-snug ${
            task.done ? "text-[var(--muted)] line-through" : ""
          } ${onEdit ? "cursor-text" : "cursor-default"}`}
        >
          {task.title}
        </button>
      )}

      <button
        type="button"
        aria-label="Görevi sil"
        title="Sil"
        onClick={onDelete}
        className="touch-show flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--muted)] opacity-0 transition-opacity hover:bg-[var(--surface-3)] hover:text-rose-600 focus-visible:opacity-100 group-hover:opacity-100 dark:hover:text-rose-400"
      >
        <Icon name="x" className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
