"use server";

import { createClient, getSessionUser } from "@/lib/supabase/server";
import {
  isUuid,
  normalizeCategory,
  normalizeItem,
  normalizeTask,
  type PriorityCategory,
  type PriorityItem,
  type PriorityTask,
} from "@/lib/priorities";

type Result = { error: string | null };

const MAX_BATCH = 500;

function friendly(message: string): string {
  if (/priority_tasks/i.test(message) && /relation|schema cache/i.test(message)) {
    return "Görevler tablosu yok. Supabase'de 0018_priority_tasks migration'ını çalıştırın.";
  }
  return /relation .*priority_|schema cache/i.test(message)
    ? "Öncelik tabloları yok. Supabase'de 0017_priorities migration'ını çalıştırın."
    : message;
}

async function client() {
  const supabase = await createClient();
  const user = await getSessionUser(supabase);
  return { supabase, user };
}

/** Inserts or updates categories (full rows, re-sanitised here). */
export async function savePriorityCategories(input: PriorityCategory[]): Promise<Result> {
  const { supabase, user } = await client();
  if (!user) return { error: "Oturum bulunamadı." };
  if (!Array.isArray(input) || input.length === 0) return { error: null };
  if (input.length > MAX_BATCH) return { error: "Tek seferde çok fazla kategori." };

  const now = new Date().toISOString();
  const rows = [];
  for (const raw of input) {
    const c = normalizeCategory(raw as unknown as Record<string, unknown>);
    if (!c) return { error: "Geçersiz kategori verisi." };
    rows.push({ ...c, updated_at: now });
  }
  const { error } = await supabase.from("priority_categories").upsert(rows, { onConflict: "id" });
  return { error: error ? friendly(error.message) : null };
}

/** Deletes a category together with its items (ON DELETE CASCADE). */
export async function deletePriorityCategory(id: string): Promise<Result> {
  const { supabase, user } = await client();
  if (!user) return { error: "Oturum bulunamadı." };
  if (!isUuid(id)) return { error: "Geçersiz kategori." };
  const { error } = await supabase.from("priority_categories").delete().eq("id", id);
  return { error: error ? friendly(error.message) : null };
}

/** Inserts or updates items (full rows, re-sanitised here). */
export async function savePriorityItems(input: PriorityItem[]): Promise<Result> {
  const { supabase, user } = await client();
  if (!user) return { error: "Oturum bulunamadı." };
  if (!Array.isArray(input) || input.length === 0) return { error: null };
  if (input.length > MAX_BATCH) return { error: "Tek seferde çok fazla görev." };

  const now = new Date().toISOString();
  const rows = [];
  for (const raw of input) {
    const i = normalizeItem(raw as unknown as Record<string, unknown>);
    if (!i) return { error: "Geçersiz görev verisi." };
    rows.push({ ...i, updated_at: now });
  }
  const { error } = await supabase.from("priority_items").upsert(rows, { onConflict: "id" });
  return { error: error ? friendly(error.message) : null };
}

export async function deletePriorityItem(id: string): Promise<Result> {
  const { supabase, user } = await client();
  if (!user) return { error: "Oturum bulunamadı." };
  if (!isUuid(id)) return { error: "Geçersiz görev." };
  const { error } = await supabase.from("priority_items").delete().eq("id", id);
  return { error: error ? friendly(error.message) : null };
}

/** Inserts or updates "Görevler" to-dos (full rows, re-sanitised here). */
export async function savePriorityTasks(input: PriorityTask[]): Promise<Result> {
  const { supabase, user } = await client();
  if (!user) return { error: "Oturum bulunamadı." };
  if (!Array.isArray(input) || input.length === 0) return { error: null };
  if (input.length > MAX_BATCH) return { error: "Tek seferde çok fazla görev." };

  const now = new Date().toISOString();
  const rows = [];
  for (const raw of input) {
    const t = normalizeTask(raw as unknown as Record<string, unknown>);
    if (!t) return { error: "Geçersiz görev verisi." };
    rows.push({ ...t, updated_at: now });
  }
  const { error } = await supabase.from("priority_tasks").upsert(rows, { onConflict: "id" });
  return { error: error ? friendly(error.message) : null };
}

export async function deletePriorityTasks(ids: string[]): Promise<Result> {
  const { supabase, user } = await client();
  if (!user) return { error: "Oturum bulunamadı." };
  if (!Array.isArray(ids) || ids.length === 0) return { error: null };
  if (ids.length > MAX_BATCH || !ids.every(isUuid)) return { error: "Geçersiz görev." };
  const { error } = await supabase.from("priority_tasks").delete().in("id", ids);
  return { error: error ? friendly(error.message) : null };
}
