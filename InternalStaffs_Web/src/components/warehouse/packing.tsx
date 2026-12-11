import { pushToast } from "@/lib/feedback";
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCheck,
  CheckCircle2,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  ScanBarcode,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  CameraBarcodeScanner,
  Code128Barcode,
  extractOrderCode,
  extractScannedCode,
  parseMultipliedSkuInput,
} from "@/components/barcode-scanner";
import {
  applyScan,
  scanProgress,
  setLineScannedQty,
  verifyScan,
  type WhLine,
  type WhOrder,
} from "@/lib/warehouse";
import { vnd } from "@/lib/pos";
import { api } from "@/lib/api";
import { exportWaybillPdf } from "@/lib/receipt-pdf";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { useAuth } from "@/lib/auth";

/** UC_WH_02 — Trạm đóng gói: đối soát barcode 100% (hỗ trợ Camera + đếm nhanh số lượng lớn) & in tem vận đơn A6 chuẩn Code 128. */
export function PackingStation({
  orders,
  onRefresh,
}: {
  orders: WhOrder[];
  onRefresh?: () => void;
}) {
  const { user } = useAuth();
  const packable = orders.filter(
    (o) =>
      (o.status === "CHO_XAC_NHAN" || o.status === "DANG_DONG_GOI") &&
      (o.payment !== "VIETQR" || o.paymentStatus === "DA_THANH_TOAN"),
  );
  const [orderId, setOrderId, { clear: clearOrderId }] = usePersistedState<string>(
    "wh:pack-orderId",
    "",
    { userId: user?.code },
  );
  const [order, setOrder] = useState<WhOrder | null>(null);
  const [scanned, setScanned, { clear: clearScanned }] = usePersistedState<Record<string, number>>(
    "wh:pack-scanned",
    {},
    { userId: user?.code },
  );
  const [error, setError] = useState("");
  const [flash, setFlash] = useState(false);
  const [showWaybill, setShowWaybill] = useState(false);
  const [done, setDone] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [camStep1, setCamStep1] = useState(false);
  const [camStep2, setCamStep2] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!order && orderId && packable.length > 0) {
      const restoredOrder = packable.find((o) => o.id === orderId);
      if (restoredOrder) setOrder(restoredOrder);
    }
  }, [order, orderId, packable]);

  useEffect(() => {
    if (order) scanRef.current?.focus();
  }, [order]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(false), 900);
    return () => clearTimeout(t);
  }, [flash]);

  const openOrder = (explicitRaw?: string) => {
    const raw = (explicitRaw ?? orderId).trim();
    if (!raw) return;
    const normalizedOrder = extractOrderCode(raw);
    const cleanSku = extractScannedCode(raw);

    const found = packable.find((o) => {
      const matchId =
        o.id.toUpperCase() === normalizedOrder ||
        o.id.toUpperCase().endsWith(cleanSku);
      const matchSku = o.lines?.some(
        (l) =>
          l.sku?.toUpperCase() === cleanSku ||
          l.barcode?.toUpperCase() === cleanSku ||
          l.sku?.toUpperCase().includes(cleanSku),
      );
      return matchId || matchSku;
    });

    if (!found) {
      const msg = `Không tìm thấy đơn hàng hoặc mã SKU "${raw}" cần đóng gói`;
      setError(msg);
      pushToast({ tone: "warning", title: msg });
      return;
    }
    setError("");
    setOrder(found);
    setOrderId(found.id);
    setScanned({});
    setDone(false);
    pushToast({ tone: "info", title: `Đã mở đơn #${found.id} tại trạm đóng gói` });
  };

  const progress = order
    ? scanProgress(order.lines, scanned)
    : { done: 0, total: 0, complete: false };

  const scan = (explicitInput?: string) => {
    const raw = (explicitInput ?? code).trim();
    if (!order || !raw) return;
    const { code: parsedSku, multiplier } = parseMultipliedSkuInput(raw);
    if (!parsedSku) return;

    const result = verifyScan(order.lines, scanned, parsedSku, multiplier);
    if (result.kind === "ok") {
      setScanned((s) => applyScan(s, result.line, multiplier));
      setError("");
      pushToast({
        tone: "success",
        title: `Khớp mã: ${result.line.ten} (${result.line.size}) · ${result.done}/${result.total}`,
      });
    } else if (result.kind === "line-complete") {
      const msg = `Món ${result.line.ten} (Size ${result.line.size}) đã đủ ${result.line.qty}/${result.line.qty}`;
      setError(msg);
      pushToast({ tone: "warning", title: msg });
      setFlash(true);
    } else if (result.kind === "wrong-variant") {
      pushToast({
        tone: "error",
        title: `SAI MÃ SKU! Đơn yêu cầu ${result.expected.ten} Size ${result.expected.size} (${result.expected.mau}) nhưng vừa quét ${result.scanned}!`,
      });
      setError(
        `LỖI SAI SIZE/MÀU! Đơn yêu cầu ${result.expected.ten} Size ${result.expected.size} (${result.expected.mau}), bạn đang quét ${result.scanned}. Vui lòng kiểm tra lại!`,
      );
      setFlash(true);
    } else {
      const msg = `Mã ${result.scanned} không thuộc đơn hàng #${order.id}!`;
      setError(msg);
      pushToast({ tone: "error", title: msg });
      setFlash(true);
    }
    setCode("");
    scanRef.current?.focus();
  };

  const adjustLineQty = (line: WhLine, targetQty: number) => {
    setScanned((prev) => setLineScannedQty(prev, line, targetQty));
    setError("");
  };

  const finish = async () => {
    if (!progress.complete || !order) return;
    if (order.status === "CHO_XAC_NHAN") {
      try {
        await api(`/staff/orders/${order.id}/pack`, "POST");
        pushToast({ tone: "success", title: `Đã đóng gói đơn #${order.id} thành công!` });
        setOrder((prev) => (prev ? { ...prev, status: "DANG_DONG_GOI" } : prev));
        clearScanned();
        onRefresh?.();
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "Không thể xác nhận đóng gói.";
        setError(msg);
        pushToast({ tone: "error", title: msg });
        return;
      }
    }
    setShowWaybill(true);
  };

  const closeWaybill = () => {
    setShowWaybill(false);
    if (order?.status === "DANG_DONG_GOI") {
      clearOrderId();
      setOrder(null);
      setDone(false);
    }
  };

  const printWaybill = async () => {
    if (!order || downloading) return;
    setDownloading(true);
    try {
      const filename = await exportWaybillPdf(order);
      setDone(true);
      pushToast({
        tone: "success",
        title: "Đã xuất & tải Tem Vận Đơn A6 (PDF)",
        detail: `Đã lưu tự động: ${filename}`,
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Không thể xuất PDF tem vận đơn A6",
        detail: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      {flash && (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-50 animate-pulse bg-destructive/25"
        />
      )}

      {/* Bước 1: Mở đơn hàng */}
      <div className="rounded-xl border border-border bg-surface p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          Bước 1 — Mở đơn hàng cần đóng gói
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && openOrder()}
            placeholder="Nhập mã đơn (VD: DH00000027, 27) hoặc mã SKU…"
            className="h-12 min-w-[200px] flex-1 rounded-md border-2 border-primary bg-background px-3.5 font-mono text-sm outline-none"
          />
          <Button
            type="button"
            variant="outline"
            className="h-12 gap-1.5 px-3.5 font-semibold"
            onClick={() => setCamStep1((v) => !v)}
          >
            <Camera className="h-4 w-4" /> Quét
          </Button>
          <Button className="h-12 px-5 font-bold" onClick={() => openOrder()}>
            Mở đơn
          </Button>
        </div>

        <CameraBarcodeScanner
          open={camStep1}
          title="Quét mã đơn / mã SKU để mở trạm đóng gói"
          onScan={(decoded) => openOrder(decoded)}
          onClose={() => setCamStep1(false)}
        />

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <span>Đơn chờ đóng gói ({packable.length}):</span>
          {packable.length === 0 && <span>Không có đơn cần đóng gói</span>}
          {packable.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => {
                setOrderId(o.id);
                setOrder(o);
                setScanned({});
                setDone(false);
                setError("");
              }}
              className={`rounded-md border px-2 py-1 font-bold transition-colors ${
                order?.id === o.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-muted text-primary hover:bg-accent-subtle"
              }`}
            >
              #{o.id}
            </button>
          ))}
        </div>
      </div>

      {order && (
        <div className="rounded-xl border border-border bg-surface">
          <div className="border-b border-border px-4 py-3">
            <h3 className="text-sm font-bold">
              TRẠM ĐÓNG GÓI — Đơn hàng <span className="font-mono">#{order.id}</span>
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Người nhận: <b className="text-foreground">{order.receiver}</b> ({order.phone}) —{" "}
              {order.address} — Thu hộ COD:{" "}
              <b className="font-mono text-foreground">
                {order.cod > 0 ? vnd(order.cod) : "0 đ (đã thanh toán)"}
              </b>
            </p>
          </div>

          <div className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Bước 2 — Đối soát mã SKU sản phẩm (hỗ trợ cú pháp nhân nhanh VD: 10*SKU)
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 text-xs font-semibold"
                onClick={() => setCamStep2((v) => !v)}
              >
                <Camera className="h-3.5 w-3.5" />
                {camStep2 ? "Đóng Camera SKU" : "Camera quét SKU"}
              </Button>
            </div>

            <CameraBarcodeScanner
              open={camStep2}
              continuous
              title="Quét mã vạch thẻ bài sản phẩm (SKU)"
              hint="Hướng camera vào mã vạch Code 128 hoặc QR trên thẻ bài quần áo"
              onScan={(decoded) => scan(decoded)}
              onClose={() => setCamStep2(false)}
            />

            <div className="mt-2 flex gap-2">
              <div className="relative flex-1">
                <ScanBarcode className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-primary" />
                <input
                  ref={scanRef}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && scan()}
                  placeholder="Quét hoặc nhập SKU (VD: YFS-W-AKB-007-XAM-M hoặc 10*YFS-W-AKB-007-XAM-M)…"
                  className="h-12 w-full rounded-md border-2 border-primary bg-muted pl-11 pr-3 font-mono text-sm outline-none focus:bg-surface"
                />
              </div>
              <Button
                type="button"
                disabled={!code.trim()}
                onClick={() => scan()}
                className="h-12 shrink-0 px-4 font-bold"
              >
                Đối soát
              </Button>
            </div>

            {error && (
              <p
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-md bg-danger-subtle px-3 py-2 text-sm font-semibold text-destructive"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </p>
            )}

            <ul className="mt-4 space-y-2.5">
              {order.lines.map((l) => {
                const got = Math.min(l.qty, scanned[l.barcode] ?? 0);
                const full = got >= l.qty;
                // Khi đã quét khớp >= 1 lần (xác thực đúng màu/size), mở khóa xác nhận nhanh số lượng còn lại
                const unlockedQuickQty = got >= 1 && l.qty > 1;

                return (
                  <li key={l.barcode} className="rounded-xl border border-border p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {l.ten} (Size {l.size} · {l.mau})
                        </p>
                        <button
                          type="button"
                          title="Chạm để điền mã SKU vào ô quét"
                          onClick={() => {
                            setCode(l.barcode);
                            scanRef.current?.focus();
                          }}
                          className="font-mono text-[11px] text-muted-foreground hover:text-primary hover:underline"
                        >
                          SKU/Barcode: {l.barcode}
                        </button>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 font-mono text-xs font-bold ${
                          full
                            ? "bg-success-subtle text-success"
                            : "bg-warning-subtle text-warning"
                        }`}
                      >
                        {full ? `ĐÃ ĐỦ ${got}/${l.qty}` : `CHỜ QUÉT ${got}/${l.qty}`}
                      </span>
                    </div>

                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        className={`h-full rounded-full transition-all ${
                          full ? "bg-success" : "bg-warning"
                        }`}
                        style={{ width: `${(got / l.qty) * 100}%` }}
                      />
                    </div>

                    {l.qty > 1 && !unlockedQuickQty && (
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        Quét hoặc nhập đúng mã <b>{l.barcode}</b> lần đầu tiên để xác thực đúng Size/Màu và mở khóa xác nhận nhanh {l.qty} chiếc.
                      </p>
                    )}

                    {unlockedQuickQty && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-muted px-2.5 py-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Đã xác thực đúng mẫu ({l.size} · {l.mau}) — kiểm đếm số lượng:
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!full && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => adjustLineQty(l, got + 1)}
                              className="h-9 gap-1 font-mono text-xs font-bold"
                            >
                              <Plus className="h-3.5 w-3.5" /> +1
                            </Button>
                          )}
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label={`Số lượng đã đếm ${l.barcode}`}
                            value={qtyDrafts[l.barcode] !== undefined ? qtyDrafts[l.barcode] : String(got)}
                            onFocus={(e) => {
                              setQtyDrafts((prev) => ({ ...prev, [l.barcode]: String(got) }));
                              e.currentTarget.select();
                            }}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/[^0-9]/g, "");
                              setQtyDrafts((prev) => ({ ...prev, [l.barcode]: cleaned }));
                            }}
                            onBlur={(e) => {
                              const raw = e.currentTarget.value.trim();
                              setQtyDrafts((prev) => {
                                const next = { ...prev };
                                delete next[l.barcode];
                                return next;
                              });
                              if (!raw) return;
                              const parsed = Number.parseInt(raw, 10);
                              if (!Number.isFinite(parsed)) return;
                              adjustLineQty(l, Math.max(1, Math.min(l.qty, parsed)));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                e.currentTarget.blur();
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                setQtyDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[l.barcode];
                                  return next;
                                });
                                e.currentTarget.blur();
                              }
                            }}
                            className="h-9 w-16 rounded-md border border-border bg-surface text-center font-mono text-xs font-bold outline-none focus:border-accent"
                          />
                          {!full && (
                            <Button
                              type="button"
                              size="sm"
                              variant="accent"
                              onClick={() => {
                                adjustLineQty(l, l.qty);
                                pushToast({
                                  tone: "success",
                                  title: `Đã xác nhận đủ ${l.qty}/${l.qty} chiếc ${l.ten} (${l.size})`,
                                });
                              }}
                              className="h-9 gap-1 text-xs font-bold"
                            >
                              <CheckCheck className="h-3.5 w-3.5" />
                              Đủ {l.qty}/{l.qty}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => adjustLineQty(l, 0)}
                            className="h-9 gap-1 px-2 text-xs text-muted-foreground"
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Đặt lại
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            <Button
              variant={progress.complete ? "success" : "secondary"}
              disabled={!progress.complete}
              onClick={() => void finish()}
              className="mt-4 h-14 w-full gap-2 text-sm sm:text-base font-bold"
            >
              <CheckCircle2 className="h-5 w-5" />
              HOÀN TẤT ĐÓNG GÓI &amp; IN TEM VẬN ĐƠN — {progress.done}/{progress.total}
            </Button>
          </div>
        </div>
      )}

      {/* Waybill A6 modal */}
      <Dialog
        open={showWaybill}
        onOpenChange={(open) => {
          if (!open) closeWaybill();
          else setShowWaybill(true);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogTitle>Tem vận đơn A6 (100×150mm)</DialogTitle>
          <DialogDescription>
            Mã vạch Code 128 và QR định danh thật — Shipper hoặc Kho dùng Camera quét nhận được ngay.
          </DialogDescription>
          {order && <Waybill order={order} />}
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button variant="outline" onClick={closeWaybill}>
              Đóng
            </Button>
            <Button disabled={downloading} onClick={() => void printWaybill()} className="gap-2">
              {downloading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Printer className="h-4 w-4" />
              )}
              {downloading ? "Đang tạo PDF…" : "In / Tải tem A6 (PDF)"}
            </Button>
          </div>
          {done && (
            <p className="text-sm font-semibold text-success">
              Đã xuất tem vận đơn A6 — kiện hàng sẵn sàng bàn giao shipper.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Waybill({ order }: { order: WhOrder }) {
  const waybillCode = `YFS${order.id}`;
  return (
    <article className="waybill mx-auto rounded-md border-2 border-primary bg-white p-3 text-slate-900">
      <div className="flex items-center justify-between border-b-2 border-slate-900 pb-2">
        <span className="font-editorial text-lg font-semibold">YoFaSo Shop</span>
        <span className="rounded-sm bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
          HÀNG THỜI TRANG
        </span>
      </div>
      <div className="border-b border-slate-200 py-2.5 text-center">
        <Code128Barcode value={waybillCode} height={46} width={1.9} />
        <p className="mt-1 font-mono text-sm font-bold tracking-widest">{waybillCode}</p>
      </div>
      <div className="grid grid-cols-[1fr_auto] items-center gap-2 border-b border-slate-200 py-2.5 text-[11px] leading-relaxed">
        <div>
          <p>
            <b>Người gửi:</b> YoFaSo Shop — 162 Lê Duẩn, Hải Châu, Đà Nẵng
          </p>
          <p className="mt-1">
            <b>Người nhận:</b> {order.receiver} — {order.phone}
          </p>
          <p>
            <b>Địa chỉ:</b> {order.address}
          </p>
          <p className="mt-1">
            <b>Nội dung:</b>{" "}
            {order.lines.map((l) => `${l.ten} (${l.size} · ${l.mau}) ×${l.qty}`).join("; ")}
          </p>
        </div>
        <div data-waybill-qr="true" className="waybill-qr rounded border border-slate-200 bg-white p-1">
          <QRCodeSVG value={waybillCode} size={68} />
        </div>
      </div>
      <div className="flex items-center justify-between py-2">
        <span className="text-[11px] font-bold uppercase">Tiền thu hộ COD</span>
        <span className="rounded-md border-2 border-slate-900 px-3 py-1 font-mono text-lg font-bold">
          {order.cod > 0 ? vnd(order.cod) : "0 đ"}
        </span>
      </div>
      <p className="border-t border-dashed border-slate-300 pt-2 text-center text-[10px] font-semibold">
        Cho xem hàng, không cho thử · Thời trang YoFaSo Shop
      </p>
    </article>
  );
}
