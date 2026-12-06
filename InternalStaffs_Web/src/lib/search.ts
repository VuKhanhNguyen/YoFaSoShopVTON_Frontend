"use client";

import { useEffect, useState } from "react";

/** Chuẩn hóa chuỗi tìm kiếm tiếng Việt không dấu, bỏ khoảng trắng thừa để lọc realtime chính xác. */
export function normalizeSearchText(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Kiểm tra chuỗi haystack có chứa toàn bộ từ khóa của query (không phân biệt hoa thường & dấu tiếng Việt). */
export function matchesSearch(haystack: string | null | undefined, query: string): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  const h = normalizeSearchText(haystack);
  return h.includes(q);
}

/** Kiểm tra bất kỳ trường nào trong danh sách có khớp từ khóa tìm kiếm không dấu. */
export function matchesAny(
  query: string,
  ...fields: Array<string | number | null | undefined>
): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  return fields.some((f) => f != null && normalizeSearchText(String(f)).includes(q));
}

/** Hook debounce gọn nhẹ cho ô tìm kiếm realtime gọi API hoặc lọc danh sách lớn. */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}
