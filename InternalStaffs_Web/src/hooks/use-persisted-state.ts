"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

export const DRAFT_STORAGE_PREFIX = "yofaso:draft:v1:";
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

interface StoredEnvelope<T> {
  savedAt: number;
  data: T;
}

function buildKey(scope: string, userId?: string | null): string {
  const owner = userId && userId.trim() ? userId.trim() : "anon";
  return `${DRAFT_STORAGE_PREFIX}${owner}:${scope}`;
}

/** Xóa toàn bộ nháp đang lưu trên trình duyệt (bắt buộc gọi khi đăng xuất để ca sau không thấy nháp ca trước). */
export function clearAllDrafts(): void {
  if (typeof window === "undefined") return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(DRAFT_STORAGE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

export interface PersistedStateOptions {
  userId?: string | null;
  ttlMs?: number;
  debounceMs?: number;
  enabled?: boolean;
}

/**
 * Lưu trạng thái dang dở vào localStorage an toàn SSR cho Next.js 16 (không gây Hydration Mismatch).
 * Tự cách ly theo userId + scope, tự hủy sau TTL, cung cấp clear() để xóa ngay sau khi submit.
 */
export function usePersistedState<T>(
  scope: string,
  initialValue: T,
  options: PersistedStateOptions = {},
): [T, Dispatch<SetStateAction<T>>, { hydrated: boolean; restored: boolean; clear: () => void }] {
  const { userId, ttlMs = DEFAULT_TTL_MS, debounceMs = 150, enabled = true } = options;
  const key = buildKey(scope, userId);

  const [state, setState] = useState<T>(initialValue);
  const [hydrated, setHydrated] = useState(false);
  const [restored, setRestored] = useState(false);
  const initialRef = useRef(initialValue);
  const skipNextWriteRef = useRef(false);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      setHydrated(true);
      return;
    }
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredEnvelope<T>>;
        if (
          parsed &&
          typeof parsed.savedAt === "number" &&
          Date.now() - parsed.savedAt <= ttlMs &&
          parsed.data !== undefined
        ) {
          skipNextWriteRef.current = true;
          setState(parsed.data);
          setRestored(true);
        } else {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore
      }
    } finally {
      setHydrated(true);
    }
  }, [key, ttlMs, enabled]);

  useEffect(() => {
    if (!enabled || !hydrated || typeof window === "undefined") return;
    if (skipNextWriteRef.current) {
      skipNextWriteRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        const payload: StoredEnvelope<T> = { savedAt: Date.now(), data: state };
        window.localStorage.setItem(key, JSON.stringify(payload));
      } catch {
        // ignore quota errors
      }
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [key, state, hydrated, debounceMs, enabled]);

  const clear = useCallback(() => {
    setRestored(false);
    setState(initialRef.current);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // ignore
      }
    }
  }, [key]);

  return [state, setState, { hydrated, restored, clear }];
}
