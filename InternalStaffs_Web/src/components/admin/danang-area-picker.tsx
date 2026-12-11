"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, MapPin, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import { normalizeSearchText } from "@/lib/search";
import { pushToast } from "@/lib/feedback";

export interface DaNangWard {
  code: string;
  name: string;
  type?: string;
}

const MAX_AREA_LENGTH = 255;

let cachedDaNangWards: DaNangWard[] | null = null;
let inflightDaNangWards: Promise<DaNangWard[]> | null = null;

function loadDaNangWards(): Promise<DaNangWard[]> {
  if (cachedDaNangWards) return Promise.resolve(cachedDaNangWards);
  if (!inflightDaNangWards) {
    inflightDaNangWards = api<DaNangWard[]>("/new-provinces/48/wards")
      .then((res) => {
        const list = Array.isArray(res) ? res : [];
        cachedDaNangWards = list;
        return list;
      })
      .catch((err) => {
        inflightDaNangWards = null;
        throw err;
      });
  }
  return inflightDaNangWards;
}

/** Chuẩn hóa tên khu vực Đà Nẵng (bỏ dấu & bỏ tiền tố hành chính phường/xã/quận/huyện/đặc khu). */
export function normalizeDaNangAreaToken(raw: string): string {
  return normalizeSearchText(raw)
    .replace(/^(phuong|xa|dac khu|quan|huyen|thi xa|tp|thanh pho)\s+/i, "")
    .trim();
}

function parseTokens(value: string): string[] {
  return value
    .split(/[,;|/]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Bộ chọn đa khu vực phụ trách cho Shipper nội bộ — chỉ gồm các phường/xã/đặc khu thuộc Thành phố Đà Nẵng.
 * Đơn hàng ngoài Đà Nẵng tự động điều phối cho đối tác vận chuyển 3PL.
 */
export function DaNangAreaPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  const [wards, setWards] = useState<DaNangWard[]>(cachedDaNangWards ?? []);
  const [loading, setLoading] = useState(!cachedDaNangWards);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let mounted = true;
    if (cachedDaNangWards) {
      setWards(cachedDaNangWards);
      setLoading(false);
      return;
    }
    setLoading(true);
    loadDaNangWards()
      .then((list) => {
        if (!mounted) return;
        setWards(list);
        setLoadError("");
      })
      .catch(() => {
        if (!mounted) return;
        setLoadError("Không tải được danh sách phường/xã Đà Nẵng.");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Tự động ánh xạ tên cũ (VD: "Hải Châu, Thanh Khê") sang tên phường/xã chuẩn khi mở form sửa
  const selectedTokens = useMemo(() => {
    const rawTokens = parseTokens(value);
    if (wards.length === 0) return rawTokens;
    const byExact = new Map<string, string>();
    const byCore = new Map<string, string>();
    for (const w of wards) {
      byExact.set(normalizeSearchText(w.name), w.name);
      const core = normalizeDaNangAreaToken(w.name);
      if (core && !byCore.has(core)) byCore.set(core, w.name);
    }
    const dedup = new Set<string>();
    const out: string[] = [];
    for (const token of rawTokens) {
      const exactMatch = byExact.get(normalizeSearchText(token));
      const coreMatch = byCore.get(normalizeDaNangAreaToken(token));
      const resolved = exactMatch || coreMatch || token;
      const key = normalizeSearchText(resolved);
      if (!dedup.has(key)) {
        dedup.add(key);
        out.push(resolved);
      }
    }
    return out;
  }, [value, wards]);

  const selectedSet = useMemo(
    () => new Set(selectedTokens.map((t) => normalizeSearchText(t))),
    [selectedTokens],
  );

  const filteredWards = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return wards;
    return wards.filter(
      (w) =>
        normalizeSearchText(w.name).includes(q) ||
        normalizeDaNangAreaToken(w.name).includes(q),
    );
  }, [wards, query]);

  const commitTokens = (nextTokens: string[]) => {
    const joined = nextTokens.join(", ");
    if (joined.length > MAX_AREA_LENGTH) {
      pushToast({
        tone: "warning",
        title: "Vượt giới hạn 255 ký tự khu vực phụ trách",
        detail: "Vui lòng chọn ít khu vực hơn hoặc bỏ bớt phường/xã trước khi thêm mới.",
      });
      return;
    }
    onChange(joined);
  };

  const toggleWard = (wardName: string) => {
    if (disabled) return;
    const norm = normalizeSearchText(wardName);
    if (selectedSet.has(norm)) {
      commitTokens(selectedTokens.filter((t) => normalizeSearchText(t) !== norm));
    } else {
      commitTokens([...selectedTokens, wardName]);
    }
  };

  const removeToken = (token: string) => {
    if (disabled) return;
    const norm = normalizeSearchText(token);
    commitTokens(selectedTokens.filter((t) => normalizeSearchText(t) !== norm));
  };

  const joinedLength = selectedTokens.join(", ").length;

  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface-muted/40 p-2.5">
      <div className="flex items-start justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-accent-hover" />
          <span>
            Chỉ chọn phường/xã/đặc khu thuộc <strong className="text-foreground">Thành phố Đà Nẵng</strong> (đơn ngoài Đà Nẵng do đối tác 3PL phụ trách).
          </span>
        </span>
        <span
          className={`shrink-0 font-mono text-[10px] font-semibold ${
            joinedLength > 230 ? "text-warning" : "text-muted-foreground"
          }`}
        >
          {joinedLength}/{MAX_AREA_LENGTH}
        </span>
      </div>

      {/* Selected chips */}
      {selectedTokens.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {selectedTokens.map((token) => (
            <span
              key={token}
              className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-accent-subtle px-2.5 py-0.5 text-xs font-medium text-foreground"
            >
              {token}
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Bỏ ${token}`}
                  onClick={() => removeToken(token)}
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-background/60 hover:text-destructive"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange("")}
              className="ml-auto text-[11px] font-semibold text-muted-foreground underline hover:text-destructive"
            >
              Xóa tất cả
            </button>
          )}
        </div>
      ) : (
        <p className="text-[11px] italic text-muted-foreground">
          Chưa chọn khu vực cụ thể (để trống = linh hoạt toàn nội thành Đà Nẵng).
        </p>
      )}

      {/* Search within Da Nang wards */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          disabled={disabled}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm nhanh phường / xã thuộc Đà Nẵng (VD: Hải Châu, Sơn Trà, Hòa Xuân)..."
          className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-xs text-foreground outline-none focus:border-primary disabled:opacity-50"
        />
      </div>

      {loadError ? (
        <p className="text-xs text-destructive">{loadError}</p>
      ) : loading ? (
        <p className="py-2 text-center text-xs text-muted-foreground">
          Đang tải danh sách phường/xã Thành phố Đà Nẵng…
        </p>
      ) : (
        <div className="max-h-44 overflow-y-auto rounded-md border border-border bg-surface p-1.5">
          {filteredWards.length === 0 ? (
            <p className="py-3 text-center text-xs text-muted-foreground">
              Không tìm thấy phường/xã thuộc Đà Nẵng khớp với &ldquo;{query}&rdquo;.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {filteredWards.map((w) => {
                const active = selectedSet.has(normalizeSearchText(w.name));
                return (
                  <button
                    key={w.code}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleWard(w.name)}
                    className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? "bg-primary/10 font-semibold text-primary"
                        : "text-foreground hover:bg-muted/60"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background"
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                    </span>
                    <span className="truncate">{w.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
