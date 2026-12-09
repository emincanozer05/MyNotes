import { createClient } from "@/lib/supabase/server";
import {
  normalizeCategory,
  normalizeItem,
  normalizeTask,
  type PriorityCategory,
  type PriorityItem,
  type PriorityTask,
} from "@/lib/priorities";
import { PriorityBoard } from "./PriorityBoard";

export const metadata = { title: "Hedefler ve Öncelikler" };

export default async function PrioritiesPage() {
  const supabase = await createClient();
  const [cats, items, tasks] = await Promise.all([
    supabase.from("priority_categories").select("*").order("sort_order", { ascending: true }),
    supabase.from("priority_items").select("*").order("sort_order", { ascending: true }),
    supabase.from("priority_tasks").select("*").order("sort_order", { ascending: true }),
  ]);

  const categories: PriorityCategory[] = (cats.data ?? [])
    .map((r) => normalizeCategory(r as Record<string, unknown>))
    .filter((c): c is PriorityCategory => c !== null);
  const list: PriorityItem[] = (items.data ?? [])
    .map((r) => normalizeItem(r as Record<string, unknown>))
    .filter((i): i is PriorityItem => i !== null);
  const todo: PriorityTask[] = (tasks.data ?? [])
    .map((r) => normalizeTask(r as Record<string, unknown>))
    .filter((t): t is PriorityTask => t !== null);

  return (
    <PriorityBoard
      initialCategories={categories}
      initialItems={list}
      initialTasks={todo}
      tasksSetupError={
        tasks.error
          ? "Görevler tablosu yüklenemedi. Supabase'de 0018_priority_tasks migration'ını çalıştırın."
          : null
      }
      setupError={
        cats.error || items.error
          ? "Öncelik tabloları yüklenemedi. Supabase'de 0017_priorities migration'ının çalıştırıldığından emin olun."
          : null
      }
    />
  );
}
