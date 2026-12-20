import type { BienThe } from "@/lib/pos";

/** Phân hệ kho YoFaSo — kiểu dữ liệu & hàm nghiệp vụ đồng bộ MySQL DonHang / ChiTietDonHang / BienDongKho. */

export type WhStatus = "CHO_XAC_NHAN" | "DANG_DONG_GOI" | "CHO_SHIPPER" | "DANG_GIAO_HANG" | "DA_HUY" | "TRA_HANG" | "HOAN_TAT";

export interface Shelf {
  day: string;
  ke: string;
  tang: number;
}

export function parseShelf(raw: unknown): Shelf {
  if (raw && typeof raw === "object" && "day" in raw && "ke" in raw) {
    return raw as Shelf;
  }
  if (typeof raw === "string" && raw.trim()) {
    const clean = raw.trim().toUpperCase();
    const m = clean.match(/(?:KE-)?([A-Z])[-_]?(\d+)?/);
    const day = m && m[1] ? m[1] : clean.charAt(0) || "A";
    const tang = m && m[2] ? (parseInt(m[2], 10) % 4) + 1 : 1;
    return { day, ke: clean, tang };
  }
  return { day: "A", ke: "KHO-01", tang: 1 };
}

export interface WhLine {
  sku: string;
  barcode: string;
  ten: string;
  size: string;
  mau: string;
  shelf: Shelf;
  qty: number;
  variantId?: string;
  unitPrice?: number;
}

export interface WhOrder {
  id: string;
  orderId?: string;
  returnPending?: boolean | number;
  paymentStatus?: string;
  channel?: string;
  placedAt: string;
  shipper: string;
  shipperId?: string;
  carrierId?: string | null;
  carrierName?: string | null;
  externalTrackingCode?: string | null;
  carrierTrackingUrl?: string | null;
  payment: "VIETQR" | "COD";
  cod: number;
  receiver: string;
  phone: string;
  address: string;
  status: WhStatus;
  orderNote?: string | null;
  cancelReason?: string;
  lines: WhLine[];
}

/* ---------- UC_WH_01: Pick List tổng hợp tối ưu lộ trình kệ ---------- */

export interface PickItem {
  barcode: string;
  ten: string;
  size: string;
  mau: string;
  qty: number;
  orderIds: string[];
}

export interface PickGroup {
  shelf: Shelf;
  items: PickItem[];
}

/** Gom các đơn đã chọn thành phiếu nhặt hàng nhóm theo vị trí kệ, sắp xếp Dãy A → B → C → D. */
export function buildPickList(orders: WhOrder[]): PickGroup[] {
  const byShelf = new Map<string, PickGroup>();
  for (const order of orders) {
    if (order.status === "DA_HUY") continue;
    for (const line of order.lines) {
      const sh = parseShelf(line.shelf);
      const key = `${sh.day}-${sh.ke}-${sh.tang}`;
      let group = byShelf.get(key);
      if (!group) {
        group = { shelf: sh, items: [] };
        byShelf.set(key, group);
      }
      let item = group.items.find((i) => i.barcode === line.barcode);
      if (!item) {
        item = { barcode: line.barcode, ten: line.ten, size: line.size, mau: line.mau, qty: 0, orderIds: [] };
        group.items.push(item);
      }
      item.qty += line.qty;
      if (!item.orderIds.includes(order.id)) item.orderIds.push(order.id);
    }
  }
  return [...byShelf.values()].sort(
    (a, b) =>
      a.shelf.day.localeCompare(b.shelf.day) ||
      a.shelf.ke.localeCompare(b.shelf.ke) ||
      a.shelf.tang - b.shelf.tang,
  );
}

export function countItems(orders: WhOrder[]): number {
  return orders.filter((o) => o.status !== "DA_HUY").reduce((s, o) => s + o.lines.reduce((x, l) => x + l.qty, 0), 0);
}

/* ---------- UC_WH_02: Đối soát barcode tại trạm đóng gói ---------- */

export type ScanResult =
  | { kind: "ok"; line: WhLine; done: number; total: number }
  | { kind: "line-complete"; line: WhLine }
  | { kind: "wrong-variant"; scanned: string; expected: WhLine }
  | { kind: "unknown"; scanned: string };

/** Đối soát barcode hoặc nhập mã SKU (hỗ trợ bội số số lượng) với danh sách món cần đóng gói. */
export function verifyScan(lines: WhLine[], scanned: Record<string, number>, barcode: string, increment = 1): ScanResult {
  const code = barcode.trim().toUpperCase();
  const line = lines.find((l) => l.barcode.toUpperCase() === code || l.sku.toUpperCase() === code);
  if (!line) {
    // Quét nhầm biến thể khác của cùng mẫu (sai size/màu)
    const expected = lines.find((l) => {
      const prefix = l.barcode.split("-").slice(0, 2).join("-");
      return code.startsWith(prefix) || code.includes(prefix);
    });
    if (expected) return { kind: "wrong-variant", scanned: code, expected };
    return { kind: "unknown", scanned: code };
  }
  const done = scanned[line.barcode] ?? 0;
  if (done >= line.qty) return { kind: "line-complete", line };
  const nextDone = Math.min(line.qty, done + Math.max(1, increment));
  return { kind: "ok", line, done: nextDone, total: line.qty };
}

export function applyScan(scanned: Record<string, number>, line: WhLine, increment = 1): Record<string, number> {
  const next = Math.min(line.qty, (scanned[line.barcode] ?? 0) + Math.max(1, increment));
  return { ...scanned, [line.barcode]: next };
}

export function setLineScannedQty(scanned: Record<string, number>, line: WhLine, qty: number): Record<string, number> {
  const clamped = Math.max(0, Math.min(line.qty, Math.floor(qty || 0)));
  return { ...scanned, [line.barcode]: clamped };
}

export function scanProgress(lines: WhLine[], scanned: Record<string, number>): { done: number; total: number; complete: boolean } {
  const total = lines.reduce((s, l) => s + l.qty, 0);
  const done = lines.reduce((s, l) => s + Math.min(l.qty, scanned[l.barcode] ?? 0), 0);
  return { done, total, complete: total > 0 && done >= total };
}

/* ---------- UC_LOG: Bàn giao shipper & nhận hàng hoàn ---------- */

export function returnDecision(restock: boolean): { movement: "NHAP_KHO_HANG_HOAN" | "NHAP_KHO_HANG_LOI"; restoreStock: boolean } {
  return restock
    ? { movement: "NHAP_KHO_HANG_HOAN", restoreStock: true }
    : { movement: "NHAP_KHO_HANG_LOI", restoreStock: false };
}

/* ---------- UC_WH_AUDIT: Kiểm kê & báo cáo xuất - nhập - tồn ---------- */

export interface AuditItem {
  ke: string;
  sku: string;
  variantId?: string;
  ten: string;
  size: string;
  mau: string;
  book: number;
  revision?: number;
}

export function variance(book: number, counted: number): number {
  return counted - book;
}

export function auditSummary(items: AuditItem[], counts: Record<string, number>): {
  checked: number;
  matched: number;
  mismatched: number;
  totalDiff: number;
} {
  let checked = 0;
  let matched = 0;
  let mismatched = 0;
  let totalDiff = 0;
  for (const item of items) {
    const c = counts[item.sku];
    if (c === undefined || Number.isNaN(c)) continue;
    checked += 1;
    const diff = variance(item.book, c);
    if (diff === 0) matched += 1;
    else {
      mismatched += 1;
      totalDiff += diff;
    }
  }
  return { checked, matched, mismatched, totalDiff };
}

export const LOW_STOCK_THRESHOLD = 5;

export type AuditCountFilter = "all" | "uncounted" | "matched" | "mismatched";
export type AuditStockLevelFilter = "all" | "zero" | "low" | "in_stock";

export interface AuditFilterCriteria {
  searchQuery: string;
  status: AuditCountFilter;
  shelf: string;
  size: string;
  color: string;
  stockLevel: AuditStockLevelFilter;
}

export function filterAuditItems(
  items: AuditItem[],
  counts: Record<string, number>,
  criteria: AuditFilterCriteria,
  textMatcher: (query: string, ...fields: (string | undefined)[]) => boolean,
): AuditItem[] {
  const q = criteria.searchQuery.trim();
  return items.filter((item) => {
    if (q && !textMatcher(q, item.ten, item.sku, item.ke, item.mau, item.size)) {
      return false;
    }
    if (criteria.shelf !== "ALL" && item.ke !== criteria.shelf) {
      return false;
    }
    if (criteria.size !== "ALL" && item.size !== criteria.size) {
      return false;
    }
    if (criteria.color !== "ALL" && item.mau !== criteria.color) {
      return false;
    }
    if (criteria.stockLevel === "zero" && item.book !== 0) {
      return false;
    }
    if (criteria.stockLevel === "low" && !(item.book > 0 && item.book <= LOW_STOCK_THRESHOLD)) {
      return false;
    }
    if (criteria.stockLevel === "in_stock" && item.book <= LOW_STOCK_THRESHOLD) {
      return false;
    }
    const c = counts[item.sku];
    const hasCount = c !== undefined && !Number.isNaN(c);
    if (criteria.status === "uncounted") return !hasCount;
    if (criteria.status === "matched") return hasCount && variance(item.book, c) === 0;
    if (criteria.status === "mismatched") return hasCount && variance(item.book, c) !== 0;
    return true;
  });
}

export function findAuditItemPage(items: AuditItem[], sku: string, pageSize: number): number | null {
  const idx = items.findIndex((it) => it.sku === sku);
  return idx === -1 ? null : Math.floor(idx / Math.max(1, pageSize)) + 1;
}

/** Danh sách biến thể chạm ngưỡng tồn an toàn. */
export function lowStock(products: BienThe[], threshold = LOW_STOCK_THRESHOLD): BienThe[] {
  return products.filter((p) => p.ton > 0 && p.ton <= threshold);
}
