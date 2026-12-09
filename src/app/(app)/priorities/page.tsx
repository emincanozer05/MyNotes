import { createClient } from "@/lib/supabase/server";
import {
  normalizeCategory,
  normalizeItem,
  type PriorityCategory,
  type PriorityItem,
} from "@/lib/priorities";
import { PriorityBoard } from "./PriorityBoard";

export const metadata = { title: "Hedefler ve Öncelikler" };

export default async function PrioritiesPage() {
  const supabase = await createClient();
  const [cats, items] = await Promise.all([
    supabase.from("priority_categories").select("*").order("sort_order", { ascending: true }),
    supabase.from("priority_items").select("*").order("sort_order", { ascending: true }),
  ]);

  const categories: PriorityCategory[] = (cats.data ?? [])
    .map((r) => normalizeCategory(r as Record<string, unknown>))
    .filter((c): c is PriorityCategory => c !== null);
  const list: PriorityItem[] = (items.data ?? [])
    .map((r) => normalizeItem(r as Record<string, unknown>))
    .filter((i): i is PriorityItem => i !== null);

  return (
    <PriorityBoard
      initialCategories={categories}
      initialItems={list}
      setupError={
        cats.error || items.error
          ? "Öncelik tabloları yüklenemedi. Supabase'de 0017_priorities migration'ının çalıştırıldığından emin olun."
          : null
      }
    />
  );
}
