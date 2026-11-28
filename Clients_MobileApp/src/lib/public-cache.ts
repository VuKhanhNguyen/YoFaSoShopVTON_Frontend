import AsyncStorage from "@react-native-async-storage/async-storage";
import { BASE_URL } from "./api";

const KEY = "yofaso.public-cache.v1";
type Entries = { path: string; base: string; value: unknown }[];

let memEntries: Entries | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

async function ensureLoaded(): Promise<Entries> {
  if (memEntries) return memEntries;
  try {
    memEntries = JSON.parse((await AsyncStorage.getItem(KEY)) || "[]");
  } catch {
    memEntries = [];
  }
  return memEntries!;
}

export async function cached<T>(path: string): Promise<T | undefined> {
  const entries = await ensureLoaded();
  return entries.find((e) => e.path === path && e.base === BASE_URL)?.value as
    | T
    | undefined;
}

export async function cache(path: string, value: unknown) {
  const entries = await ensureLoaded();
  memEntries = [
    { path, base: BASE_URL, value },
    ...entries.filter((e) => e.path !== path || e.base !== BASE_URL),
  ].slice(0, 20);

  // Debounce JSON.stringify + SQLite write off the navigation/render critical path
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (memEntries) {
      void AsyncStorage.setItem(KEY, JSON.stringify(memEntries)).catch(() => {});
    }
  }, 400);
}
