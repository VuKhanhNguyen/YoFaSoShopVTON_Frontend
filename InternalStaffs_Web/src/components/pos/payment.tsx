"use client";

import { useEffect, useState } from "react";
import { Banknote, CreditCard, QrCode, CheckCircle2, Printer, Loader2, Download, Sparkles, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Receipt } from "./receipt";
import { cashChange, orderDue, type Method, type Order } from "@/lib/pos-workflows";
import { vnd } from "@/lib/pos";
import { exportReceiptPdf } from "@/lib/receipt-pdf";
import { pushToast } from "@/lib/feedback";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { useAuth } from "@/lib/auth";

export function Payment({
  draft,
  onComplete,
  onPrint,
  onClose,
}: {
  draft: Order;
  onComplete: (method: Method, tendered: number) => Promise<Order | null> | Order;
  onPrint: (order: Order) => void;
  onClose?: () => void;
}) {
  const due = orderDue(draft);
  const isZeroDue = due <= 0;
  const isZeroByPoints = isZeroDue && draft.pointsUsed > 0;
  const vietQrBlocked = due > 0 && due < 10000;
  const { user } = useAuth();
  const [method, setMethod] = useState<Method>(isZeroByPoints ? "POINTS" : "CASH");
  const [tendered, setTendered, tenderedMeta] = usePersistedState<string>(
    "pos:payment:tendered",
    "",
    { userId: user?.code, enabled: Boolean(user?.code) },
  );
  const [received, setReceived] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState<Order | null>(null);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (isZeroByPoints && method !== "POINTS") {
      setMethod("POINTS");
    } else if (!isZeroByPoints && method === "POINTS") {
      setMethod("CASH");
    } else if (vietQrBlocked && method === "QR") {
      setMethod("CASH");
    }
  }, [isZeroByPoints, vietQrBlocked, method]);

  const handleAutoPrint = async (orderToPrint: Order) => {
    if (downloading) return;
    setDownloading(true);
    try {
      const filename = await exportReceiptPdf(orderToPrint);
      pushToast({
        tone: "success",
        title: "Đã xuất hóa đơn POS (PDF A5)",
        detail: `Đã lưu tự động vào Downloads: ${filename}`,
      });
      onClose?.();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Không thể xuất PDF hóa đơn",
        detail: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDownloading(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (completed) {
        if ((e.ctrlKey && (e.key === "p" || e.key === "P")) || e.key === "Enter") {
          e.preventDefault();
          handleAutoPrint(completed);
        }
        return;
      }
      if (submitting || isZeroDue) return;
      const modes: Record<string, Method> = { F1: "CASH", F2: "QR", F3: "CARD" };
      const selected = modes[e.key];
      if (selected) {
        if (selected === "QR" && vietQrBlocked) return;
        e.preventDefault();
        setMethod(selected);
        setReceived(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submitting, completed, downloading, onClose, isZeroDue, vietQrBlocked]);

  const cash = Number(tendered) || 0;

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const effectiveMethod: Method = isZeroByPoints ? "POINTS" : isZeroDue ? "CASH" : method;
      const res = await onComplete(
        effectiveMethod,
        isZeroDue ? 0 : effectiveMethod === "CASH" ? cash : due
      );
      if (res) {
        tenderedMeta.clear();
        setCompleted(res);
      }
    } catch {
      // Handled by caller toast
    } finally {
      setSubmitting(false);
    }
  };

  if (completed)
    return (
      <div className="space-y-4">
        <div role="status" className="flex items-center gap-2 rounded-md bg-success-subtle p-4 font-semibold text-success">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>
            Đã lưu &amp; thanh toán thành công (
            {completed.method === "POINTS"
              ? "Thanh toán bằng điểm thưởng"
              : completed.method === "CASH"
              ? "Tiền mặt"
              : completed.method === "QR"
              ? "VietQR chuyển khoản"
              : "Thẻ POS"}
            ) · {vnd(completed.total ?? orderDue(completed))}
          </span>
        </div>
        <Receipt order={completed} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Button
            className="w-full gap-2 h-12 text-sm font-bold bg-primary hover:bg-primary/90 shadow-sm"
            onClick={() => void handleAutoPrint(completed)}
            disabled={downloading}
          >
            {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Tải hóa đơn PDF A5 (Ctrl + P)
          </Button>
          <Button
            variant="outline"
            className="w-full gap-2 h-12 text-sm font-semibold"
            onClick={() => onPrint(completed)}
          >
            <Printer className="h-4 w-4" />
            In trực tiếp trình duyệt
          </Button>
        </div>

        <Button
          variant="ghost"
          className="w-full text-xs text-muted-foreground hover:text-foreground"
          onClick={() => onClose?.()}
        >
          Đóng cửa sổ
        </Button>
      </div>
    );

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_2fr]">
      <nav className="flex flex-wrap gap-2 md:flex-col" aria-label="Phương thức thanh toán">
        {isZeroDue ? (
          <Button variant="default" aria-pressed className="h-12 justify-start gap-2" disabled={submitting}>
            <Sparkles className="h-4 w-4" />
            {isZeroByPoints ? "Điểm thưởng (0 đ)" : "Ưu đãi 100% (0 đ)"}
          </Button>
        ) : (
          (
            [
              ["CASH", "Tiền mặt", "F1", Banknote],
              ["QR", "VietQR Napas247", "F2", QrCode],
              ["CARD", "Quẹt thẻ POS", "F3", CreditCard],
            ] as const
          ).map(([key, label, shortcut, Icon]) => {
            const qrDisabled = key === "QR" && vietQrBlocked;
            return (
              <Button
                key={key}
                variant={method === key ? "default" : "outline"}
                aria-pressed={method === key}
                className="h-12 justify-start gap-2"
                disabled={submitting || qrDisabled}
                title={qrDisabled ? "Chuyển khoản VietQR yêu cầu số tiền tối thiểu 10.000 đ" : undefined}
                onClick={() => {
                  if (qrDisabled) return;
                  setMethod(key);
                  setReceived(false);
                }}
              >
                <Icon className="h-4 w-4" />
                {label}
                <kbd className="ml-auto font-mono text-xs opacity-70">{shortcut}</kbd>
              </Button>
            );
          })
        )}
      </nav>

      <section className="min-w-0 space-y-5">
        <div>
          <p className="text-sm text-muted-foreground">Số tiền cần thanh toán</p>
          <p className="mt-2 break-words font-mono text-3xl font-bold text-accent-hover">{vnd(due)}</p>
          {vietQrBlocked && (
            <p className="mt-2 flex items-center gap-1.5 rounded-lg border border-warning/40 bg-warning-subtle px-3 py-2 text-xs font-medium text-warning">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              VietQR Napas247 áp dụng cho giao dịch từ 10.000 đ. Vui lòng thu tiền mặt hoặc điều chỉnh điểm thưởng.
            </p>
          )}
        </div>

        {isZeroDue ? (
          <div className="space-y-3 rounded-xl border border-success/40 bg-success-subtle/60 p-5 text-sm">
            <div className="flex items-center gap-2 font-bold text-success">
              <Sparkles className="h-5 w-5" />
              {isZeroByPoints
                ? "Đã khấu trừ 100% bằng điểm thưởng & ưu đãi (0 đ)"
                : "Ưu đãi đã giảm 100% giá trị hóa đơn (0 đ)"}
            </div>
            <p className="text-xs text-muted-foreground">
              Hóa đơn đã được khấu trừ toàn bộ về 0 đ (không cần thu tiền mặt hay tạo mã VietQR). Bấm xác nhận để ghi nhận đơn và xuất hóa đơn ngay.
            </p>
          </div>
        ) : method === "CASH" ? (
          <>
            <label className="block space-y-2 text-sm font-semibold">
              Tiền khách đưa
              <Input
                autoFocus
                aria-label="Tiền khách đưa"
                inputMode="numeric"
                value={tendered}
                disabled={submitting}
                onChange={(e) => setTendered(e.target.value.replace(/\D/g, ""))}
                className="h-14 font-mono text-2xl"
                placeholder="0"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              {[100000, 200000, 500000].map((n) => (
                <Button variant="outline" key={n} disabled={submitting} onClick={() => setTendered(String(n))}>
                  {n / 1000}k
                </Button>
              ))}
              <Button variant="accent" disabled={submitting} onClick={() => setTendered(String(due))}>
                Vừa đủ
              </Button>
              {[1000000, 2000000].map((n) => (
                <Button variant="outline" key={n} disabled={submitting} onClick={() => setTendered(String(n))}>
                  {n / 1000}k
                </Button>
              ))}
            </div>
            <div className="rounded-md bg-success-subtle p-4 text-success border border-success/30">
              <p className="text-xs font-semibold uppercase tracking-wider">TIỀN THỐI LẠI</p>
              <p className="mt-1 break-words font-mono text-3xl font-bold">{vnd(cashChange(due, cash))}</p>
            </div>
            {cash < due && <p className="text-sm text-destructive">Khách cần đưa thêm {vnd(due - cash)}</p>}
          </>
        ) : method === "QR" ? (
          <div className="space-y-3 text-center rounded-xl border border-border p-4 bg-surface">
            <div className="relative inline-block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`https://img.vietqr.io/image/TCB-19038917693011-compact2.png?amount=${Math.max(0, Math.round(due))}&addInfo=${encodeURIComponent(`YFS POS ${draft.id}`)}&accountName=NGUYEN%20VU%20KHANH`}
                alt="Mã VietQR thanh toán YoFaSo Shop"
                className="mx-auto h-60 w-auto max-w-full rounded-md border border-border bg-white p-2 object-contain"
              />
            </div>
            <p className="font-semibold text-base">
              Techcombank · <span className="font-mono text-accent-hover font-bold">19038917693011</span>
            </p>
            <p className="text-xs text-muted-foreground">Chủ tài khoản: NGUYEN VU KHANH</p>
            <p className="font-mono text-sm text-muted-foreground">Nội dung chuyển khoản: YFS POS {draft.id}</p>
            <label className="flex items-center justify-center gap-2 rounded-lg border border-border bg-surface-muted px-3 py-2.5 text-sm font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={received}
                disabled={submitting}
                onChange={(e) => setReceived(e.target.checked)}
                className="h-4 w-4 accent-[var(--color-success)]"
              />
              Thu ngân xác nhận đã nhận đủ tiền chuyển khoản vào tài khoản shop
            </label>
          </div>
        ) : (
          <div className="space-y-4 rounded-xl border border-border p-5 bg-surface">
            <CreditCard className="h-10 w-10 text-accent-hover" />
            <p className="text-sm">Xác nhận quẹt thẻ Chip/NFC trên máy quẹt POS ngân hàng.</p>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={received}
                disabled={submitting}
                onChange={(e) => setReceived(e.target.checked)}
                className="h-4 w-4 accent-[var(--color-primary)]"
              />
              Đã nhận biên nhận giao dịch thẻ POS
            </label>
          </div>
        )}

        <Button
          className="h-14 w-full text-base font-bold gap-2"
          disabled={submitting || (!isZeroDue && (method === "CASH" ? cash < due : !received))}
          onClick={handleConfirm}
        >
          {submitting ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              Đang ghi vào cơ sở dữ liệu…
            </>
          ) : (
            "Xác nhận thanh toán"
          )}
        </Button>
      </section>
    </div>
  );
}
