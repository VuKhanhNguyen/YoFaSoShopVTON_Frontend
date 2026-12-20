import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Camera, CheckCircle2, ClipboardCheck, Minus, Plus, RotateCcw, Search, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TablePagination } from "@/components/admin/shared";
import { CameraBarcodeScanner, extractScannedCode } from "@/components/barcode-scanner";
import {
  auditSummary,
  filterAuditItems,
  findAuditItemPage,
  variance,
  LOW_STOCK_THRESHOLD,
  type AuditCountFilter,
  type AuditItem,
  type AuditStockLevelFilter,
} from "@/lib/warehouse";
import { useResource } from "@/hooks/use-resource";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { useAuth } from "@/lib/auth";
import { matchesAny } from "@/lib/search";
import { api } from "@/lib/api";
import { pushToast } from "@/lib/feedback";

const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL", "XXXL", "FREESIZE"];
const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;
const LOWS_PAGE_SIZE = 6;

const selectClass =
  "h-9 rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-primary";

/** UC_WH_AUDIT + UC_WH_REPORT + UC_LOW_STOCK — Kiểm kê theo dãy kệ (tối ưu cả Desktop & Mobile PWA + Camera quét SKU). */
export function AuditReport({ onRefresh }: { onRefresh?: () => void }) {
  const { data: remoteZones, loading: loadingZones, reload: reloadZones } = useResource<
    Record<string, { label: string; items: AuditItem[] }>
  >("/staff/inventory/audit-zones");
  const { data: remoteSummary, loading: loadingSummary, reload: reloadSummary } = useResource<{
    tonDau: number;
    nhapMoi: number;
    xuatBan: number;
    tonCuoi: number;
  }>("/staff/inventory/summary");
  const { data: remoteLows, reload: reloadLows } = useResource<Record<string, unknown>[]>(
    "/staff/inventory/low-stock?threshold=5",
  );

  const { user } = useAuth();
  const zones = useMemo(() => remoteZones ?? {}, [remoteZones]);
  const zoneKeys = useMemo(() => Object.keys(zones), [zones]);
  const [zone, setZone] = usePersistedState<string>("wh:audit-zone", "", { userId: user?.code });
  const [filter, setFilter] = useState<AuditCountFilter>("all");
  const [shelfFilter, setShelfFilter] = useState("ALL");
  const [sizeFilter, setSizeFilter] = useState("ALL");
  const [colorFilter, setColorFilter] = useState("ALL");
  const [stockFilter, setStockFilter] = useState<AuditStockLevelFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [lowsPage, setLowsPage] = useState(1);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [highlightedSku, setHighlightedSku] = useState<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (zoneKeys.length > 0 && !zones[zone]) {
      setZone(zoneKeys[0]);
    }
  }, [zones, zoneKeys, zone, setZone]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const [counts, setCounts, { clear: clearCounts }] = usePersistedState<Record<string, number>>(
    "wh:audit-counts",
    {},
    { userId: user?.code },
  );
  const [reason, setReason, { clear: clearReason }] = usePersistedState<string>(
    "wh:audit-reason",
    "",
    { userId: user?.code },
  );
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const zoneData = useMemo(
    () => zones[zone] ?? { label: "Chưa chọn dãy kệ", items: [] },
    [zones, zone],
  );
  const summary = useMemo(() => auditSummary(zoneData.items, counts), [zoneData, counts]);

  const shelfOptions = useMemo(() => {
    return Array.from(new Set(zoneData.items.map((it) => it.ke).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, "vi", { numeric: true }),
    );
  }, [zoneData.items]);

  const sizeOptions = useMemo(() => {
    const rank = (s: string) => {
      const idx = SIZE_ORDER.indexOf(s.trim().toUpperCase());
      return idx === -1 ? SIZE_ORDER.length : idx;
    };
    return Array.from(new Set(zoneData.items.map((it) => it.size).filter(Boolean))).sort(
      (a, b) => rank(a) - rank(b) || a.localeCompare(b, "vi"),
    );
  }, [zoneData.items]);

  const colorOptions = useMemo(() => {
    return Array.from(new Set(zoneData.items.map((it) => it.mau).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, "vi"),
    );
  }, [zoneData.items]);

  const effectiveShelf = shelfFilter !== "ALL" && shelfOptions.includes(shelfFilter) ? shelfFilter : "ALL";
  const effectiveSize = sizeFilter !== "ALL" && sizeOptions.includes(sizeFilter) ? sizeFilter : "ALL";
  const effectiveColor = colorFilter !== "ALL" && colorOptions.includes(colorFilter) ? colorFilter : "ALL";

  const filteredItems = useMemo(
    () =>
      filterAuditItems(
        zoneData.items,
        counts,
        {
          searchQuery,
          status: filter,
          shelf: effectiveShelf,
          size: effectiveSize,
          color: effectiveColor,
          stockLevel: stockFilter,
        },
        matchesAny,
      ),
    [zoneData.items, counts, searchQuery, filter, effectiveShelf, effectiveSize, effectiveColor, stockFilter],
  );

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedItems = useMemo(
    () => filteredItems.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredItems, safePage, pageSize],
  );

  const hasActiveFilters =
    filter !== "all" ||
    effectiveShelf !== "ALL" ||
    effectiveSize !== "ALL" ||
    effectiveColor !== "ALL" ||
    stockFilter !== "all" ||
    searchQuery.trim() !== "";

  const resetFilters = () => {
    setFilter("all");
    setShelfFilter("ALL");
    setSizeFilter("ALL");
    setColorFilter("ALL");
    setStockFilter("all");
    setSearchQuery("");
    setPage(1);
  };

  const xnt = remoteSummary ?? { tonDau: 0, nhapMoi: 0, xuatBan: 0, tonCuoi: 0 };
  const lows = useMemo(() => remoteLows ?? [], [remoteLows]);
  const totalLowsPages = Math.max(1, Math.ceil(lows.length / LOWS_PAGE_SIZE));
  const safeLowsPage = Math.min(lowsPage, totalLowsPages);
  const paginatedLows = useMemo(
    () => lows.slice((safeLowsPage - 1) * LOWS_PAGE_SIZE, safeLowsPage * LOWS_PAGE_SIZE),
    [lows, safeLowsPage],
  );

  const setCount = (sku: string, v: string) => {
    const n = v === "" ? NaN : Math.max(0, Math.floor(Number(v)));
    setCounts((c) => ({ ...c, [sku]: n }));
  };

  const stepCount = (item: AuditItem, delta: number) => {
    setCounts((prev) => {
      const cur = prev[item.sku];
      const base = cur === undefined || Number.isNaN(cur) ? item.book : cur;
      return { ...prev, [item.sku]: Math.max(0, base + delta) };
    });
  };

  const handleCameraScanSku = (raw: string) => {
    const clean = extractScannedCode(raw);
    if (!clean) return;
    for (const [zKey, zVal] of Object.entries(zones)) {
      const matched = zVal.items.find(
        (it) => it.sku.toUpperCase() === clean || it.variantId?.toUpperCase() === clean,
      );
      if (matched) {
        const cur = counts[matched.sku];
        const next = cur === undefined || Number.isNaN(cur) ? 1 : cur + 1;
        const nextCounts = { ...counts, [matched.sku]: next };
        setCounts(nextCounts);

        const zoneChanged = zKey !== zone;
        if (zoneChanged) setZone(zKey);

        const nextCriteria = {
          searchQuery: zoneChanged ? "" : searchQuery,
          status: zoneChanged || filter === "uncounted" ? ("all" as AuditCountFilter) : filter,
          shelf: zoneChanged ? "ALL" : effectiveShelf,
          size: zoneChanged ? "ALL" : effectiveSize,
          color: zoneChanged ? "ALL" : effectiveColor,
          stockLevel: zoneChanged ? ("all" as AuditStockLevelFilter) : stockFilter,
        };

        let visibleItems = filterAuditItems(zVal.items, nextCounts, nextCriteria, matchesAny);
        let targetPage = findAuditItemPage(visibleItems, matched.sku, pageSize);

        if (targetPage === null) {
          setFilter("all");
          setShelfFilter("ALL");
          setSizeFilter("ALL");
          setColorFilter("ALL");
          setStockFilter("all");
          setSearchQuery("");
          visibleItems = zVal.items;
          targetPage = findAuditItemPage(visibleItems, matched.sku, pageSize) ?? 1;
        } else if (zoneChanged) {
          setFilter("all");
          setShelfFilter("ALL");
          setSizeFilter("ALL");
          setColorFilter("ALL");
          setStockFilter("all");
          setSearchQuery("");
        } else if (filter === "uncounted") {
          setFilter("all");
        }

        setPage(targetPage);
        setHighlightedSku(matched.sku);
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => setHighlightedSku(null), 2500);

        pushToast({
          tone: "success",
          title: `Đã đếm ${matched.ten} (${matched.size}): ${next} (Sổ sách: ${matched.book}) · Trang ${targetPage}`,
        });
        return;
      }
    }
    pushToast({ tone: "warning", title: `Không tìm thấy mã SKU "${clean}" trên các dãy kệ.` });
  };

  const submit = async () => {
    if (summary.checked === 0) {
      pushToast({ tone: "warning", title: "Vui lòng nhập số thực đếm cho ít nhất 1 SKU." });
      return;
    }
    if (summary.mismatched > 0 && !reason.trim()) {
      pushToast({ tone: "warning", title: "Có chênh lệch kiểm kê — bắt buộc nhập lý do giải trình." });
      return;
    }
    setSubmitting(true);
    try {
      const lines = zoneData.items.flatMap((item) => {
        const counted = counts[item.sku];
        return item.variantId &&
          item.revision != null &&
          Number.isInteger(counted) &&
          counted !== item.book
          ? [{ variantId: item.variantId, book: item.book, counted, revision: item.revision }]
          : [];
      });
      const draft = await api<{ id: string }>("/staff/inventory/audits", "POST", {
        reason: reason.trim(),
        lines,
      });
      setSent(true);
      clearCounts();
      clearReason();
      pushToast({ tone: "success", title: "Đã gửi phiếu " + draft.id + " cho chủ shop duyệt." });
      reloadZones();
      reloadSummary();
      reloadLows();
      onRefresh?.();
    } catch (e: unknown) {
      pushToast({
        tone: "error",
        title: e instanceof Error ? e.message : "Không thể lưu phiếu điều chỉnh kiểm kê.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const uncountedCount = Math.max(0, zoneData.items.length - summary.checked);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-surface">
        <div className="space-y-3 border-b border-border px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-bold">KIỂM KÊ KHO — {zoneData.label}</h2>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCameraOpen((v) => !v)}
              className="h-9 gap-1.5 text-xs font-semibold"
            >
              <Camera className="h-3.5 w-3.5" />
              {cameraOpen ? "Đóng Camera" : "Camera quét đếm SKU"}
            </Button>
          </div>

          <CameraBarcodeScanner
            open={cameraOpen}
            continuous
            title="Quét thẻ bài SKU để cộng +1 số thực đếm"
            onScan={handleCameraScanSku}
            onClose={() => setCameraOpen(false)}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {zoneKeys.map((z) => (
                <Button
                  key={z}
                  variant={zone === z ? "default" : "outline"}
                  size="sm"
                  aria-pressed={zone === z}
                  onClick={() => {
                    setZone(z);
                    setShelfFilter("ALL");
                    setSizeFilter("ALL");
                    setColorFilter("ALL");
                    setPage(1);
                    setSent(false);
                  }}
                  className="rounded-full"
                >
                  Dãy {z}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1 rounded-lg border border-border bg-surface-muted p-1 text-xs">
              {(
                [
                  ["all", `Tất cả (${zoneData.items.length})`],
                  ["uncounted", `Chưa đếm (${uncountedCount})`],
                  ["matched", `Đã khớp (${summary.matched})`],
                  ["mismatched", `Đang lệch (${summary.mismatched})`],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setFilter(k);
                    setPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    filter === k
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm nhanh theo tên sản phẩm, SKU, màu sắc, size hoặc mã kệ..."
              aria-label="Tìm nhanh SKU kiểm kê"
              className="h-10 w-full rounded-md border border-border bg-background pl-9 pr-9 text-sm outline-none focus:border-primary"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Xóa từ khóa tìm kiếm"
                onClick={() => {
                  setSearchQuery("");
                  setPage(1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Lọc theo vị trí kệ"
              value={effectiveShelf}
              onChange={(e) => {
                setShelfFilter(e.target.value);
                setPage(1);
              }}
              className={selectClass}
            >
              <option value="ALL">Tất cả kệ</option>
              {shelfOptions.map((ke) => (
                <option key={ke} value={ke}>
                  Kệ {ke}
                </option>
              ))}
            </select>

            <select
              aria-label="Lọc theo size"
              value={effectiveSize}
              onChange={(e) => {
                setSizeFilter(e.target.value);
                setPage(1);
              }}
              className={selectClass}
            >
              <option value="ALL">Tất cả size</option>
              {sizeOptions.map((sz) => (
                <option key={sz} value={sz}>
                  Size {sz}
                </option>
              ))}
            </select>

            <select
              aria-label="Lọc theo màu sắc"
              value={effectiveColor}
              onChange={(e) => {
                setColorFilter(e.target.value);
                setPage(1);
              }}
              className={selectClass}
            >
              <option value="ALL">Tất cả màu</option>
              {colorOptions.map((color) => (
                <option key={color} value={color}>
                  Màu {color}
                </option>
              ))}
            </select>

            <select
              aria-label="Lọc theo mức tồn sổ sách"
              value={stockFilter}
              onChange={(e) => {
                setStockFilter(e.target.value as AuditStockLevelFilter);
                setPage(1);
              }}
              className={selectClass}
            >
              <option value="all">Tất cả mức tồn</option>
              <option value="zero">Hết hàng (= 0)</option>
              <option value="low">Sắp hết (1–{LOW_STOCK_THRESHOLD})</option>
              <option value="in_stock">Còn nhiều (&gt; {LOW_STOCK_THRESHOLD})</option>
            </select>

            <select
              aria-label="Số SKU mỗi trang"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className={`${selectClass} ml-auto`}
            >
              {PAGE_SIZE_OPTIONS.map((sz) => (
                <option key={sz} value={sz}>
                  {sz} SKU / trang
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetFilters}
                className="h-9 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Xóa bộ lọc
              </Button>
            )}
          </div>
        </div>

        {/* MOBILE PWA CARDS (< md) */}
        <div className="divide-y divide-border md:hidden">
          {loadingZones && (
            <p className="p-6 text-center text-sm text-muted-foreground">
              Đang tải danh mục giá kệ kiểm kê…
            </p>
          )}
          {!loadingZones && filteredItems.length === 0 && (
            <p className="p-6 text-center text-sm text-muted-foreground">
              Không có SKU nào trong bộ lọc này.
            </p>
          )}
          {paginatedItems.map((item) => {
            const c = counts[item.sku];
            const hasCount = c !== undefined && !Number.isNaN(c);
            const diff = hasCount ? variance(item.book, c) : null;
            const isHighlighted = highlightedSku === item.sku;
            return (
              <div
                key={item.sku}
                className={`space-y-2.5 p-3.5 transition-colors ${
                  isHighlighted ? "bg-accent-subtle/40 ring-2 ring-inset ring-accent/60" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      {item.ten}{" "}
                      <span className="font-normal text-xs text-muted-foreground">
                        ({item.size} / {item.mau})
                      </span>
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      Kệ {item.ke} · {item.sku}
                    </p>
                  </div>
                  {diff === null ? (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                      Chưa đếm
                    </span>
                  ) : diff === 0 ? (
                    <span className="rounded-full bg-success-subtle px-2 py-0.5 text-[10px] font-bold text-success">
                      Khớp 100%
                    </span>
                  ) : (
                    <span className="rounded-full bg-danger-subtle px-2 py-0.5 text-[10px] font-bold text-destructive">
                      {diff > 0 ? `Thừa +${diff}` : `Thiếu ${diff}`}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted px-3 py-2">
                  <span className="text-xs text-muted-foreground">
                    Sổ sách: <b className="font-mono text-sm text-foreground">{item.book}</b>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepCount(item, -1)}
                      aria-label={`Giảm số đếm ${item.sku}`}
                      className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface text-foreground"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      aria-label={`Số thực đếm ${item.sku}`}
                      value={hasCount ? c : ""}
                      placeholder="—"
                      onChange={(e) => setCount(item.sku, e.target.value)}
                      className="h-10 w-16 rounded-md border border-border bg-surface text-center font-mono text-sm font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => stepCount(item, 1)}
                      aria-label={`Tăng số đếm ${item.sku}`}
                      className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface text-foreground"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* DESKTOP TABLE (>= md) */}
        <table className="hidden w-full text-sm md:table">
          <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5">Vị trí kệ</th>
              <th className="px-3 py-2.5">SKU</th>
              <th className="px-3 py-2.5">Tên hàng</th>
              <th className="px-3 py-2.5 text-right">Tồn sổ sách</th>
              <th className="px-3 py-2.5 text-center">Số thực đếm</th>
              <th className="px-3 py-2.5 text-right">Chênh lệch</th>
              <th className="px-4 py-2.5">Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {loadingZones && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-sm text-muted-foreground">
                  Đang tải danh mục giá kệ kiểm kê từ MySQL…
                </td>
              </tr>
            )}
            {!loadingZones && filteredItems.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-sm text-muted-foreground">
                  Không có biến thể nào trong bộ lọc này.
                </td>
              </tr>
            )}
            {paginatedItems.map((item) => {
              const c = counts[item.sku];
              const hasCount = c !== undefined && !Number.isNaN(c);
              const diff = hasCount ? variance(item.book, c) : null;
              const isHighlighted = highlightedSku === item.sku;
              return (
                <tr
                  key={item.sku}
                  className={`border-b border-border last:border-b-0 transition-colors ${
                    isHighlighted ? "bg-accent-subtle/40" : ""
                  }`}
                >
                  <td className="px-4 py-2.5 font-mono text-xs">Kệ {item.ke}</td>
                  <td className="px-3 py-2.5 font-mono text-xs">{item.sku}</td>
                  <td className="px-3 py-2.5">
                    {item.ten}{" "}
                    <span className="text-xs text-muted-foreground">
                      ({item.size} / {item.mau})
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold">{item.book}</td>
                  <td className="px-3 py-2.5">
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      aria-label={`Số thực đếm ${item.sku}`}
                      value={hasCount ? c : ""}
                      onChange={(e) => setCount(item.sku, e.target.value)}
                      className="mx-auto block h-10 w-20 rounded-md border border-border bg-background text-center font-mono text-sm font-bold outline-none focus:border-primary"
                    />
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono font-bold ${
                      diff === null ? "" : diff === 0 ? "text-success" : "text-destructive"
                    }`}
                  >
                    {diff === null ? "—" : diff > 0 ? `+${diff}` : diff}
                  </td>
                  <td className="px-4 py-2.5">
                    {diff === null ? (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                        Chưa đếm
                      </span>
                    ) : diff === 0 ? (
                      <span className="rounded-full bg-success-subtle px-2 py-0.5 text-[11px] font-bold text-success">
                        Khớp 100%
                      </span>
                    ) : (
                      <span className="rounded-full bg-danger-subtle px-2 py-0.5 text-[11px] font-bold text-destructive">
                        {diff > 0 ? `Thừa ${diff}` : `Thiếu ${-diff}`}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {filteredItems.length > 0 && (
          <div className="px-4 pb-3">
            <TablePagination
              page={safePage}
              totalPages={totalPages}
              totalItems={filteredItems.length}
              pageSize={pageSize}
              onPageChange={setPage}
              unit="SKU"
            />
          </div>
        )}

        <div className="space-y-3 border-t border-border p-4">
          <p className="text-sm">
            Tổng SKU đã kiểm: <b className="font-mono">{summary.checked}</b>/{zoneData.items.length}{" "}
            — Khớp: <b className="font-mono text-success">{summary.matched}</b> — Lệch:{" "}
            <b className="font-mono text-destructive">{summary.mismatched}</b>
            {summary.totalDiff !== 0 && (
              <>
                {" "}
                (Tổng lệch:{" "}
                <b className="font-mono text-destructive">
                  {summary.totalDiff > 0 ? `+${summary.totalDiff}` : summary.totalDiff}
                </b>
                )
              </>
            )}
          </p>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Lý do giải trình chênh lệch: VD 1 áo sơ mi size L bị rách khuy khi thử đồ tại shop…"
            rows={2}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
          />
          {sent ? (
            <p className="flex items-center gap-2 rounded-md bg-success-subtle px-3 py-2.5 text-sm font-semibold text-success">
              <CheckCircle2 className="h-4 w-4" /> Đã gửi phiếu kiểm kê chờ Chủ shop phê duyệt.
            </p>
          ) : (
            <Button
              disabled={!remoteZones || summary.mismatched === 0 || !reason.trim() || submitting}
              onClick={() => void submit()}
              className="h-12 w-full gap-2 text-sm font-bold sm:w-auto sm:px-8"
            >
              <Send className="h-4 w-4" />
              {submitting ? "Đang lưu…" : "GỬI PHIẾU ĐỀ XUẤT ĐIỀU CHỈNH"}
            </Button>
          )}
          {summary.mismatched > 0 && !reason.trim() && !sent && (
            <p className="text-xs text-warning">
              Có SKU lệch — bắt buộc nhập lý do giải trình trước khi gửi.
            </p>
          )}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="text-sm font-bold">
            Báo cáo Xuất — Nhập — Tồn{" "}
            {loadingSummary && (
              <span className="text-xs font-normal text-muted-foreground">(Đang tải…)</span>
            )}
          </h2>
          <div className="mt-4 flex items-end justify-around gap-3">
            {[
              { label: "Tồn đầu kỳ", value: xnt.tonDau, cls: "bg-primary" },
              { label: "Nhập mới", value: xnt.nhapMoi, cls: "bg-success" },
              { label: "Xuất bán", value: xnt.xuatBan, cls: "bg-warning" },
              { label: "Tồn cuối kỳ", value: xnt.tonCuoi, cls: "bg-accent" },
            ].map((b) => (
              <div key={b.label} className="flex flex-1 flex-col items-center gap-1">
                <span className="font-mono text-sm font-bold">{b.value}</span>
                <div
                  className={`w-full max-w-16 rounded-t-md ${b.cls}`}
                  style={{
                    height: `${Math.max(
                      16,
                      Math.min(
                        140,
                        Math.round(
                          ((b.value || 1) / Math.max(xnt.tonDau || 1, xnt.tonCuoi || 1, 100)) * 120,
                        ),
                      ),
                    )}px`,
                  }}
                />
                <span className="text-center text-[11px] text-muted-foreground">{b.label}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Số liệu tự động đối soát từ sổ cái biến động kho.
          </p>
        </section>

        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <AlertTriangle className="h-4 w-4 text-warning" />
            Cảnh báo tồn tối thiểu (≤ {LOW_STOCK_THRESHOLD} chiếc)
          </h2>
          <ul className="mt-3 space-y-2">
            {paginatedLows.map((p) => {
              const name = String(p.productName || p.name || p.ten || "Sản phẩm");
              const sku = String(p.sku || p.barcode || p.variantId || "");
              const size = String(p.size || p.kichCo || "M");
              const stock = Number(p.stock ?? p.ton ?? p.quantity ?? 0);
              return (
                <li
                  key={sku}
                  className="flex items-center justify-between rounded-lg border border-warning/40 bg-warning-subtle px-3 py-2"
                >
                  <div>
                    <p className="text-sm font-semibold">
                      {name} (Size {size})
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">{sku}</p>
                  </div>
                  <span className="text-right">
                    <span className="block font-mono text-sm font-bold text-warning">
                      Còn {stock}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      Ngưỡng an toàn: {LOW_STOCK_THRESHOLD}
                    </span>
                  </span>
                </li>
              );
            })}
            {lows.length === 0 && (
              <p className="py-4 text-center text-sm text-muted-foreground">
                Không có SKU nào dưới ngưỡng an toàn.
              </p>
            )}
          </ul>
          <TablePagination
            page={safeLowsPage}
            totalPages={totalLowsPages}
            totalItems={lows.length}
            pageSize={LOWS_PAGE_SIZE}
            onPageChange={setLowsPage}
            unit="SKU cảnh báo"
          />
        </section>
      </div>
    </div>
  );
}
