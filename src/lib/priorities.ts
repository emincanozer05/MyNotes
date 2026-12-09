/**
 * Hedefler ve Öncelikler: pure types + helpers shared by the page, its server
 * actions and the client UI. Rows are sanitised through the normalize*
 * functions on both sides, so a tampered client can't write malformed data.
 */
import type { IconName } from "@/components/Icon";
import { NOTEBOOK_ICONS } from "@/lib/notebook";

export type PriorityLevel = "critical" | "high" | "medium" | "low";
export type ItemStatus = "todo" | "done";

export interface PriorityCategory {
  id: string;
  name: string;
  icon: IconName;
  color: string;
  /** Category's own rank: 0 = most important. */
  sort_order: number;
}

export interface PriorityItem {
  id: string;
  category_id: string;
  title: string;
  notes: string;
  priority: PriorityLevel;
  status: ItemStatus;
  /** yyyy-mm-dd or null. */
  due_date: string | null;
  /** Order inside its category + priority lane. */
  sort_order: number;
  completed_at: string | null;
  created_at: string;
}

export interface PriorityLevelInfo {
  key: PriorityLevel;
  label: string;
  /** Short hint shown under the lane title. */
  hint: string;
  color: string;
}

export const PRIORITY_LEVELS: PriorityLevelInfo[] = [
  { key: "critical", label: "Kritik", hint: "Hemen yap", color: "#e5484d" },
  { key: "high", label: "Yüksek", hint: "Bu hafta planla", color: "#f08c2e" },
  { key: "medium", label: "Orta", hint: "Sırası gelince", color: "#4072e5" },
  { key: "low", label: "Düşük", hint: "Fırsat buldukça", color: "#8b8d98" },
];

export const PRIORITY_BY_KEY = new Map(PRIORITY_LEVELS.map((p) => [p.key, p]));

/** Icons offered in the category picker (same set as Not Defterim). */
export const CATEGORY_ICONS = NOTEBOOK_ICONS;

export const CATEGORY_COLORS = [
  "#4072e5", // blue
  "#10b981", // emerald
  "#f08c2e", // orange
  "#e5484d", // red
  "#a855f7", // purple
  "#ec4899", // pink
  "#06b6d4", // cyan
  "#84cc16", // lime
  "#78716c", // stone
];

/** Starter categories offered (once) on an empty page. */
export const STARTER_CATEGORIES: { name: string; icon: IconName; color: string }[] = [
  { name: "Kariyer", icon: "briefcase", color: "#4072e5" },
  { name: "Antrenman & Sağlık", icon: "heart", color: "#10b981" },
  { name: "Öğrenme", icon: "graduation", color: "#a855f7" },
  { name: "Kişisel", icon: "home", color: "#f08c2e" },
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

function int(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1_000_000, Math.round(n))) : 0;
}

function isLevel(v: unknown): v is PriorityLevel {
  return typeof v === "string" && PRIORITY_BY_KEY.has(v as PriorityLevel);
}

export function normalizeCategory(raw: Record<string, unknown>): PriorityCategory | null {
  if (!raw || !isUuid(raw.id)) return null;
  const name = str(raw.name, 60).trim();
  if (!name) return null;
  const icon = (CATEGORY_ICONS as string[]).includes(raw.icon as string)
    ? (raw.icon as IconName)
    : "tag";
  const color = typeof raw.color === "string" && COLOR_RE.test(raw.color) ? raw.color : CATEGORY_COLORS[0];
  return { id: raw.id, name, icon, color, sort_order: int(raw.sort_order) };
}

export function normalizeItem(raw: Record<string, unknown>): PriorityItem | null {
  if (!raw || !isUuid(raw.id) || !isUuid(raw.category_id)) return null;
  const title = str(raw.title, 300).trim();
  if (!title) return null;
  const due = typeof raw.due_date === "string" ? raw.due_date.slice(0, 10) : "";
  const status: ItemStatus = raw.status === "done" ? "done" : "todo";
  return {
    id: raw.id,
    category_id: raw.category_id,
    title,
    notes: str(raw.notes, 5000),
    priority: isLevel(raw.priority) ? raw.priority : "medium",
    status,
    due_date: DATE_RE.test(due) ? due : null,
    sort_order: int(raw.sort_order),
    completed_at:
      status === "done" && typeof raw.completed_at === "string" ? raw.completed_at : null,
    created_at: typeof raw.created_at === "string" ? raw.created_at : new Date().toISOString(),
  };
}

/** Today's date as yyyy-mm-dd in the browser's local time zone. */
export function todayKey(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Short Turkish label + urgency for a due date. */
export function dueInfo(
  due: string | null,
  today = todayKey(),
): { label: string; tone: "overdue" | "today" | "soon" | "later" } | null {
  if (!due) return null;
  const d = new Date(`${due}T00:00:00`);
  const t = new Date(`${today}T00:00:00`);
  const days = Math.round((d.getTime() - t.getTime()) / 86_400_000);
  if (days < 0) return { label: `${-days} gün gecikti`, tone: "overdue" };
  if (days === 0) return { label: "Bugün", tone: "today" };
  if (days === 1) return { label: "Yarın", tone: "soon" };
  if (days <= 7) return { label: `${days} gün kaldı`, tone: "soon" };
  return {
    label: d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" }),
    tone: "later",
  };
}

/** Items of one lane in display order. */
export function laneItems(
  items: PriorityItem[],
  level: PriorityLevel,
  categoryRank: Map<string, number>,
): PriorityItem[] {
  return items
    .filter((i) => i.priority === level)
    .sort(
      (a, b) =>
        Number(a.status === "done") - Number(b.status === "done") ||
        (categoryRank.get(a.category_id) ?? 0) - (categoryRank.get(b.category_id) ?? 0) ||
        a.sort_order - b.sort_order ||
        a.created_at.localeCompare(b.created_at),
    );
}

// ------------------------------------------------------------ Görevler box

/** A plain to-do ("halletmem gereken iş"), independent of categories and lanes. */
export interface PriorityTask {
  id: string;
  title: string;
  done: boolean;
  /** Order in the open list. */
  sort_order: number;
  completed_at: string | null;
  created_at: string;
}

export function normalizeTask(raw: Record<string, unknown>): PriorityTask | null {
  if (!raw || !isUuid(raw.id)) return null;
  const title = str(raw.title, 300).trim();
  if (!title) return null;
  const done = raw.done === true;
  return {
    id: raw.id,
    title,
    done,
    sort_order: int(raw.sort_order),
    completed_at: done && typeof raw.completed_at === "string" ? raw.completed_at : null,
    created_at: typeof raw.created_at === "string" ? raw.created_at : new Date().toISOString(),
  };
}

/** Open tasks in list order, then done ones (most recently finished first). */
export function sortTasks(tasks: PriorityTask[]): { open: PriorityTask[]; done: PriorityTask[] } {
  const open = tasks
    .filter((t) => !t.done)
    .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
  const done = tasks
    .filter((t) => t.done)
    .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
  return { open, done };
}
