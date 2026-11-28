import { cache, cached } from "@/lib/public-cache";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, onApiMutation } from "@/lib/api";

interface MemoryEntry {
  data: unknown;
  at: number;
  stale: boolean;
}

const memoryCache = new Map<string, MemoryEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();
const resourceListeners = new Map<string, Set<(value: unknown) => void>>();

let listenerBound = false;
function ensureMutationListener() {
  if (listenerBound) return;
  listenerBound = true;
  onApiMutation((reason) => {
    if (reason === "auth") {
      memoryCache.clear();
      return;
    }
    memoryCache.forEach((entry) => {
      entry.stale = true;
    });
  });
}

export function clearResourceMemoryCache() {
  memoryCache.clear();
}

function broadcastResource(path: string, value: unknown) {
  const subs = resourceListeners.get(path);
  if (!subs) return;
  subs.forEach((fn) => fn(value));
}

function readFreshHit<T>(path: string | null, maxAgeMs = 12000): { found: boolean; fresh: boolean; value?: T } {
  if (!path) return { found: false, fresh: false };
  const hit = memoryCache.get(path);
  if (!hit || hit.stale) return { found: false, fresh: false };
  return {
    found: true,
    fresh: Date.now() - hit.at < maxAgeMs,
    value: hit.data as T,
  };
}

interface ResourceSnapshot<T> {
  forPath: string | null;
  data: T | undefined;
  loading: boolean;
  error: string;
}

export function useResource<T>(path: string | null) {
  ensureMutationListener();

  const [snap, setSnap] = useState<ResourceSnapshot<T>>(() => {
    const initial = readFreshHit<T>(path);
    return {
      forPath: path,
      data: initial.found ? initial.value : undefined,
      loading: Boolean(path) && !initial.fresh,
      error: "",
    };
  });
  const [version, setVersion] = useState(0);
  const localInFlightRef = useRef(false);

  // Derive current path state during render (avoids synchronous setState inside useEffect)
  const isSamePath = snap.forPath === path;
  const hitNow = !isSamePath ? readFreshHit<T>(path) : null;
  const data: T | undefined = !path
    ? undefined
    : isSamePath
      ? snap.data
      : hitNow?.found
        ? hitNow.value
        : undefined;
  const loading: boolean = !path
    ? false
    : isSamePath
      ? snap.loading
      : !hitNow?.fresh;
  const error: string = !path || !isSamePath ? "" : snap.error;

  const setData = useCallback(
    (updater: T | undefined | ((prev: T | undefined) => T | undefined)) => {
      setSnap((prev) => {
        const base = prev.forPath === path ? prev.data : undefined;
        const nextData =
          typeof updater === "function"
            ? (updater as (p: T | undefined) => T | undefined)(base)
            : updater;
        if (path && nextData !== undefined) {
          memoryCache.set(path, { data: nextData, at: Date.now(), stale: false });
        }
        return { forPath: path, data: nextData, loading: false, error: "" };
      });
    },
    [path],
  );

  // Sync cross-component updates (e.g., adding to /cart updates all mounted ShopHeaders)
  useEffect(() => {
    if (!path) return;
    let set = resourceListeners.get(path);
    if (!set) {
      set = new Set();
      resourceListeners.set(path, set);
    }
    const handler = (next: unknown) => {
      setSnap({ forPath: path, data: next as T, loading: false, error: "" });
    };
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) resourceListeners.delete(path);
    };
  }, [path]);

  useEffect(() => {
    if (!path) {
      localInFlightRef.current = false;
      return;
    }

    const hit = readFreshHit<T>(path, 12000);
    if (version === 0 && hit.fresh) {
      localInFlightRef.current = false;
      return;
    }

    let active = true;
    localInFlightRef.current = true;

    let req = inFlightRequests.get(path) as Promise<T> | undefined;
    if (!req) {
      req = api<T>(path).finally(() => {
        inFlightRequests.delete(path);
      });
      inFlightRequests.set(path, req);
    }

    req
      .then((value) => {
        memoryCache.set(path, { data: value, at: Date.now(), stale: false });
        if (active) {
          setSnap({ forPath: path, data: value, loading: false, error: "" });
        }
        broadcastResource(path, value);
        if (path.startsWith("/catalog/")) {
          void cache(path, value).catch(() => {});
        }
      })
      .catch(async (e) => {
        const saved = path.startsWith("/catalog/")
          ? await cached<T>(path).catch(() => undefined)
          : undefined;
        if (active) {
          setSnap((prev) => ({
            forPath: path,
            data: saved ?? (prev.forPath === path ? prev.data : undefined),
            loading: false,
            error: saved
              ? "Mất kết nối. Đang hiển thị catalog đã lưu; giá và tồn cần kiểm tra lại khi có mạng."
              : e.message,
          }));
        }
      })
      .finally(() => {
        localInFlightRef.current = false;
      });

    return () => {
      active = false;
      localInFlightRef.current = false;
    };
  }, [path, version]);

  const reload = useCallback(() => {
    if (!path || localInFlightRef.current || inFlightRequests.has(path)) return;
    setSnap((prev) => ({
      forPath: path,
      data: prev.forPath === path ? prev.data : undefined,
      loading: true,
      error: "",
    }));
    setVersion((v) => v + 1);
  }, [path]);

  const reloadIfStale = useCallback(
    (maxAgeMs = 20000) => {
      if (!path || localInFlightRef.current || inFlightRequests.has(path)) return;
      const hit = memoryCache.get(path);
      if (!hit || hit.stale || Date.now() - hit.at >= maxAgeMs) {
        setSnap((prev) => ({
          forPath: path,
          data: prev.forPath === path ? prev.data : undefined,
          loading: !hit,
          error: "",
        }));
        setVersion((v) => v + 1);
      }
    },
    [path],
  );

  return { data, loading, error, reload, reloadIfStale, setData };
}
