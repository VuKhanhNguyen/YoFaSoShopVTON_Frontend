import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, CheckSquare, FileText, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { buildPickList, countItems, type WhOrder, type WhStatus } from "@/lib/warehouse";
import { exportPickListPdf } from "@/lib/receipt-pdf";
import { pushToast } from "@/lib/feedback";
import { vnLabel } from "@/lib/vietnamese-labels";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { useAuth } from "@/lib/auth";

const STATUS_LABEL: Record<WhStatus, { label: string; cls: string }> = {
  CHO_XAC_NHAN: { label: "Chờ nhặt hàng", cls: "bg-warning-subtle text-warning" },
  DANG_DONG_GOI: { label: "Đang đóng gói", cls: "bg-info-subtle text-info" },
  CHO_SHIPPER: { label: "Chờ shipper nhận", cls: "bg-accent-subtle text-accent-hover" },
  DANG_GIAO_HANG: { label: "Đang giao hàng", cls: "bg-success-subtle text-success" },
  DA_HUY: { label: "Đã hủy", cls: "bg-danger-subtle text-destructive" },
  TRA_HANG: { label: "Trả hàng", cls: "bg-danger-subtle text-destructive" },
  HOAN_TAT: { label: "Hoàn tất", cls: "bg-success-subtle text-success" },
};

const DAY_LABEL: Record<string, string> = {
  A: "Dãy Kệ A (Áo Tops)",
  B: "Dãy Kệ B (Quần Bottoms)",
  C: "Dãy Kệ C (Váy)",
  D: "Dãy Kệ D (Đầm)",
  F: "Dãy Kệ F (Thời trang nữ / Áo Tops & Váy)",
  M: "Dãy Kệ M (Thời trang nam / Sơ mi & Quần)",
};

/** UC_WH_01 — Bảng điều phối đơn online & Checklist đi nhặt hàng trực tiếp trên điện thoại / xuất PDF A4. */
export function PickListBoard({
  orders,
  onGoPack,
}: {
  orders: WhOrder[];
  onPrint?: () => void;
  onGoPack?: () => void;
}) {
  const { user } = useAuth();
  const [selected, setSelected] = usePersistedState<string[]>("wh:pick-selected", [], { userId: user?.code });
  const [showPick, setShowPick] = useState(false);
  const [picked, setPicked] = usePersistedState<string[]>("wh:pick-checked", [], { userId: user?.code });
  const [downloading, setDownloading] = useState(false);
  const [filterMode, setFilterMode] = useState<"ready" | "all">("ready");

  const active = orders.filter(
    (o) => o.status === "CHO_XAC_NHAN" && (o.payment !== "VIETQR" || o.paymentStatus === "DA_THANH_TOAN"),
  );
  const visibleOrders = filterMode === "ready" ? active : orders;
  const chosen = active.filter((o) => selected.includes(o.id));
  const groups = useMemo(() => buildPickList(chosen), [chosen]);
  const totalPickPositions = useMemo(
    () => groups.reduce((s, g) => s + g.items.length, 0),
    [groups],
  );

  const toggle = (id: string) =>
    setSelected((ds) => (ds.includes(id) ? ds.filter((x) => x !== id) : [...ds, id]));
  const togglePick = (key: string) =>
    setPicked((ds) => (ds.includes(key) ? ds.filter((x) => x !== key) : [...ds, key]));

  const toggleAllReady = () => {
    const readyIds = active.map((o) => o.id);
    if (readyIds.length > 0 && readyIds.every((id) => selected.includes(id))) {
      setSelected([]);
    } else {
      setSelected(readyIds);
    }
  };

  const handleExportPdf = async () => {
    if (downloading || groups.length === 0) return;
    setDownloading(true);
    try {
      const filename = await exportPickListPdf(chosen, groups);
      pushToast({
        tone: "success",
        title: "Đã tải Phiếu Nhặt Hàng (PDF A4)",
        detail: `Đã lưu tự động: ${filename}`,
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Không thể xuất PDF phiếu nhặt hàng",
        detail: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5 rounded-lg border border-border bg-surface-muted p-1">
          <button
            type="button"
            onClick={() => setFilterMode("ready")}
            className={`rounded-md px-3 py-1.5 text-xs font-bold ${
              filterMode === "ready"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Đơn chờ nhặt ({active.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode("all")}
            className={`rounded-md px-3 py-1.5 text-xs font-bold ${
              filterMode === "all"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Tất cả đơn Online ({orders.length})
          </button>
        </div>

        {active.length > 0 && (
          <Button variant="outline" size="sm" onClick={toggleAllReady} className="h-9 gap-1.5 text-xs font-semibold">
            <CheckSquare className="h-4 w-4" />
            {active.every((o) => selected.includes(o.id))
              ? "Bỏ chọn tất cả"
              : `Chọn tất cả ${active.length} đơn chờ nhặt`}
          </Button>
        )}
      </div>

      {/* DANH SÁCH THẺ CARD TRÊN MOBILE PWA (< md) */}
      <div className="space-y-2.5 md:hidden">
        {visibleOrders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-surface p-6 text-center text-sm text-muted-foreground">
            Hiện không có đơn hàng nào đang chờ nhặt.
          </div>
        ) : (
          visibleOrders.map((o) => {
            const st = STATUS_LABEL[o.status] ?? {
              label: vnLabel(o.status),
              cls: "bg-muted text-muted-foreground",
            };
            const selectable =
              o.status === "CHO_XAC_NHAN" &&
              (o.payment !== "VIETQR" || o.paymentStatus === "DA_THANH_TOAN");
            const checked = selected.includes(o.id);
            const itemCount = o.lines.reduce((s, l) => s + l.qty, 0);

            return (
              <div
                key={o.id}
                onClick={() => selectable && toggle(o.id)}
                className={`rounded-xl border p-3.5 transition-colors ${
                  checked
                    ? "border-primary bg-accent-subtle/40"
                    : "border-border bg-surface"
                } ${selectable ? "cursor-pointer" : "opacity-75"}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {selectable && (
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(o.id)}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Chọn đơn ${o.id}`}
                        className="h-6 w-6 accent-[var(--color-primary)]"
                      />
                    )}
                    <div>
                      <p className="font-mono text-sm font-bold text-foreground">#{o.id}</p>
                      <p className="text-xs text-muted-foreground">{o.receiver}</p>
                    </div>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${st.cls}`}>
                    {st.label}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-semibold text-foreground">
                    Tổng: {itemCount} món
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      o.payment === "VIETQR"
                        ? "bg-success-subtle text-success"
                        : "bg-warning-subtle text-warning"
                    }`}
                  >
                    {o.payment === "VIETQR"
                      ? o.paymentStatus === "DA_THANH_TOAN"
                        ? "VietQR đã thanh toán"
                        : "VietQR chờ thanh toán"
                      : "Thu hộ COD"}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* BẢNG DESKTOP (>= md) */}
      <div className="hidden overflow-hidden rounded-xl border border-border bg-surface md:block">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="w-12 px-4 py-3" aria-label="Chọn" />
              <th className="px-3 py-3">Mã đơn</th>
              <th className="px-3 py-3">Thời gian đặt</th>
              <th className="px-3 py-3 text-center">Số món</th>
              <th className="px-3 py-3">Vận chuyển</th>
              <th className="px-3 py-3">Thanh toán</th>
              <th className="px-3 py-3">Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {visibleOrders.map((o) => {
              const st = STATUS_LABEL[o.status] ?? {
                label: vnLabel(o.status),
                cls: "bg-muted text-muted-foreground",
              };
              const selectable =
                o.status === "CHO_XAC_NHAN" &&
                (o.payment !== "VIETQR" || o.paymentStatus === "DA_THANH_TOAN");
              return (
                <tr
                  key={o.id}
                  className={`border-b border-border last:border-b-0 ${!selectable ? "opacity-60" : ""}`}
                >
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Chọn đơn ${o.id}`}
                      disabled={!selectable}
                      checked={selected.includes(o.id)}
                      onChange={() => toggle(o.id)}
                      className="h-5 w-5 cursor-pointer accent-[var(--color-primary)] disabled:cursor-not-allowed"
                    />
                  </td>
                  <td className="px-3 py-3 font-mono font-bold">#{o.id}</td>
                  <td className="px-3 py-3 font-mono text-xs text-muted-foreground">{o.placedAt}</td>
                  <td className="px-3 py-3 text-center font-mono font-bold">
                    {o.lines.reduce((s, l) => s + l.qty, 0)}
                  </td>
                  <td className="px-3 py-3 text-xs">{o.shipper}</td>
                  <td className="px-3 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        o.payment === "VIETQR"
                          ? "bg-success-subtle text-success"
                          : "bg-warning-subtle text-warning"
                      }`}
                    >
                      {o.payment === "VIETQR"
                        ? o.paymentStatus === "DA_THANH_TOAN"
                          ? "VietQR đã thanh toán"
                          : "VietQR chờ thanh toán"
                        : "COD"}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${st.cls}`}>
                      {st.label}
                    </span>
                  </td>
                </tr>
              );
            })}
            {visibleOrders.length === 0 && (
              <tr>
                <td colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                  Không có đơn hàng nào trong danh sách.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Thanh hành động gom lô nhặt hàng */}
      {chosen.length > 0 && (
        <div className="sticky bottom-16 z-30 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent bg-surface px-4 py-3 shadow-modal md:bottom-4">
          <span className="text-sm font-semibold">
            Đã chọn <span className="font-mono font-bold">{chosen.length}</span> đơn (
            <span className="font-mono font-bold">{countItems(chosen)}</span> món)
          </span>
          <Button
            className="h-12 w-full gap-2 px-5 text-sm font-bold sm:w-auto"
            onClick={() => {
              setPicked([]);
              setShowPick(true);
            }}
          >
            <FileText className="h-5 w-5" />
            MỞ LỘ TRÌNH NHẶT HÀNG THEO KỆ
          </Button>
        </div>
      )}

      {/* Checklist nhặt hàng trực tiếp trên điện thoại + tùy chọn tải PDF A4 */}
      <Dialog open={showPick} onOpenChange={setShowPick}>
        <DialogContent className="max-w-3xl">
          <DialogTitle className="text-lg">
            Checklist Đi Nhặt Hàng Theo Kệ ({picked.length}/{totalPickPositions} vị trí)
          </DialogTitle>
          <DialogDescription>
            {chosen.length} đơn · {countItems(chosen)} món · Chạm vào từng thẻ khi đã lấy đủ hàng trên kệ (không bắt buộc in giấy)
          </DialogDescription>

          <div className="h-2 overflow-hidden rounded-full bg-surface-muted">
            <div
              className="h-full rounded-full bg-success transition-all"
              style={{
                width: `${totalPickPositions > 0 ? (picked.length / totalPickPositions) * 100 : 0}%`,
              }}
            />
          </div>

          <div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
            {groups.map((g) => (
              <section
                key={`${g.shelf.day}-${g.shelf.ke}-${g.shelf.tang}`}
                className="overflow-hidden rounded-xl border border-border"
              >
                <h3 className="bg-surface-muted px-3 py-2 text-xs font-bold uppercase">
                  {DAY_LABEL[g.shelf.day] ?? `Dãy Kệ ${g.shelf.day}`}
                </h3>
                <ul>
                  {g.items.map((item) => {
                    const key = `${g.shelf.ke}-${item.barcode}`;
                    const done = picked.includes(key);
                    return (
                      <li
                        key={key}
                        onClick={() => togglePick(key)}
                        className={`flex cursor-pointer items-center gap-3 border-t border-border px-3 py-3 transition-colors ${
                          done ? "bg-success-subtle/30" : "hover:bg-surface-muted"
                        }`}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Đã nhặt ${item.ten} size ${item.size}`}
                          checked={done}
                          onChange={() => togglePick(key)}
                          onClick={(e) => e.stopPropagation()}
                          className="h-6 w-6 cursor-pointer accent-[var(--color-success)]"
                        />
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-semibold ${
                              done ? "text-muted-foreground line-through" : "text-foreground"
                            }`}
                          >
                            {item.ten} (Size {item.size} · {item.mau})
                          </p>
                          <p className="font-mono text-[11px] text-muted-foreground">
                            Kệ {g.shelf.ke} / Tầng {g.shelf.tang} · SKU: {item.barcode} · Đơn{" "}
                            {item.orderIds.map((id) => `#${id.slice(-3)}`).join(", ")}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-md bg-accent-subtle px-2.5 py-1 font-mono text-sm font-bold text-accent-hover">
                          ×{item.qty}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {groups.length === 0 && (
              <p className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <AlertTriangle className="h-4 w-4" /> Không có món nào cần nhặt.
              </p>
            )}
          </div>

          <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-3">
            <Button
              variant="outline"
              disabled={downloading || groups.length === 0}
              onClick={() => void handleExportPdf()}
              className="gap-1.5 text-xs"
            >
              {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
              {downloading ? "Đang tạo PDF…" : "Xuất PDF A4 (tùy chọn)"}
            </Button>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setShowPick(false)} className="text-xs">
                Đóng
              </Button>
              {onGoPack && (
                <Button
                  onClick={() => {
                    setShowPick(false);
                    onGoPack();
                  }}
                  className="gap-1.5 text-xs font-bold"
                >
                  Sang Trạm Đóng Gói <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
