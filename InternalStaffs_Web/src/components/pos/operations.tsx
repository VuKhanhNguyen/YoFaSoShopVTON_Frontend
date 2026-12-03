"use client";

import { useEffect, useState } from "react";
import {
  Banknote,
  CheckCircle2,
  Download,
  Loader2,
  QrCode,
  RefreshCw,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { pushToast } from "@/lib/feedback";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Receipt } from "./receipt";
import { api } from "@/lib/api";
import { countCash, DENOMINATIONS, type Order } from "@/lib/pos-workflows";
import { type BienThe, vnd } from "@/lib/pos";
import { vnLabel } from "@/lib/vietnamese-labels";
import { exportReceiptPdf } from "@/lib/receipt-pdf";

export type PosOperationsTab = "orders" | "cod" | "shift";

interface CodSettlementItem {
  id: string;
  shipperId: string;
  shipperName: string;
  shipperPhone?: string;
  orderIds: string[];
  orderCount: number;
  amount: number;
  method: "TIEN_MAT" | "CHUYEN_KHOAN" | string;
  transferRef?: string;
  note?: string;
  status: "CHO_THU_NGAN_XAC_NHAN" | "DA_QUYET_TOAN" | "TU_CHOI" | string;
  createdAt: string;
  confirmedAt?: string;
  confirmedByName?: string;
  shiftId?: string;
  vietQrUrl?: string;
  bankName?: string;
  accountNumber?: string;
  accountName?: string;
  transferContent?: string;
}

export function Operations({
  initialTab,
  orders: localOrders,
  shiftId: currentShiftId,
  shiftStatus,
  onCloseShift,
  onOrderUpdated,
}: {
  initialTab: PosOperationsTab;
  orders: Order[];
  catalog: BienThe[];
  shiftId?: string;
  shiftStatus: string;
  onCloseShift: (counts: Record<number, number>, note: string) => void;
  onPrint: (order: Order) => void;
  onOrderUpdated?: () => void;
}) {
  const [tab, setTab] = useState<PosOperationsTab>(initialTab);
  const [search, setSearch] = useState("");
  const [dbOrders, setDbOrders] = useState<Record<string, unknown>[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [returning, setReturning] = useState(false);
  const [returnConfirmId, setReturnConfirmId] = useState<string | number | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // COD settlements state
  const [settlements, setSettlements] = useState<CodSettlementItem[]>([]);
  const [loadingCod, setLoadingCod] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [qrPreview, setQrPreview] = useState<CodSettlementItem | null>(null);
  const [rejectTarget, setRejectTarget] = useState<CodSettlementItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // Shift state
  const [shiftData, setShiftData] = useState<{
    shiftId: string;
    openingCash: number;
    cashSales: number;
    vietQrSales: number;
    codCashIn: number;
    codSettlementCount: number;
    expectedCash: number;
    status: string;
  } | null>(null);
  const [loadingShift, setLoadingShift] = useState(false);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [note, setNote] = useState("");

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const fetchOrders = async () => {
    setLoadingOrders(true);
    try {
      const res = await api<Record<string, unknown>[]>("/staff/orders?limit=30");
      if (Array.isArray(res)) setDbOrders(res);
    } catch {
      // fallback
    } finally {
      setLoadingOrders(false);
    }
  };

  const fetchCodSettlements = async () => {
    setLoadingCod(true);
    try {
      const res = await api<CodSettlementItem[]>("/pos/cod-settlements");
      if (Array.isArray(res)) setSettlements(res);
    } catch {
      // ignore
    } finally {
      setLoadingCod(false);
    }
  };

  const fetchShiftDetails = async () => {
    if (!currentShiftId) return;
    setLoadingShift(true);
    try {
      const res = await api<Record<string, unknown>>(
        `/pos/shifts/${encodeURIComponent(currentShiftId)}`,
      );
      if (res && res.shiftId) {
        setShiftData({
          shiftId: String(res.shiftId),
          openingCash: Number(res.openingCash) || 0,
          cashSales: Number(res.cashSales) || 0,
          vietQrSales: Number(res.vietQrSales) || 0,
          codCashIn: Number(res.codCashIn) || 0,
          codSettlementCount: Number(res.codSettlementCount) || 0,
          expectedCash: Number(res.expectedCash) || 0,
          status: String(res.status || shiftStatus),
        });
      }
    } catch {
      // fallback
    } finally {
      setLoadingShift(false);
    }
  };

  useEffect(() => {
    void fetchCodSettlements();
    if (tab === "orders") void fetchOrders();
    if (tab === "shift") void fetchShiftDetails();
  }, [tab, currentShiftId]);

  const handleConfirmCod = async (
    item: CodSettlementItem,
    finalMethod: "TIEN_MAT" | "CHUYEN_KHOAN",
  ) => {
    if (finalMethod === "TIEN_MAT" && shiftStatus !== "DANG_MO") {
      pushToast({
        tone: "warning",
        title: "Chưa mở ca làm việc POS",
        detail: "Vui lòng mở ca thu ngân trước khi nhận tiền mặt COD bỏ vào két.",
      });
      return;
    }
    setProcessingId(item.id);
    try {
      await api(`/pos/cod-settlements/${encodeURIComponent(item.id)}/confirm`, "POST", {
        method: finalMethod,
      });
      pushToast({
        tone: "success",
        title: `Đã xác nhận thu ${vnd(Number(item.amount))} từ Shipper ${item.shipperName}`,
        detail:
          finalMethod === "TIEN_MAT"
            ? `Đã cộng ${vnd(Number(item.amount))} vào Tổng tiền mặt kỳ vọng trong két ca ${currentShiftId}.`
            : "Đã ghi nhận thu qua Chuyển khoản ngân hàng (không cộng vào két tiền mặt).",
      });
      setQrPreview(null);
      await fetchCodSettlements();
      await fetchShiftDetails();
      onOrderUpdated?.();
    } catch (err: unknown) {
      pushToast({
        tone: "error",
        title: "Không thể xác nhận phiếu COD",
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectCod = async () => {
    if (!rejectTarget) return;
    setProcessingId(rejectTarget.id);
    try {
      await api(`/pos/cod-settlements/${encodeURIComponent(rejectTarget.id)}/reject`, "POST", {
        note: rejectReason.trim() || "Số tiền thực đếm hoặc bill chuyển khoản chưa khớp.",
      });
      pushToast({
        tone: "warning",
        title: `Đã từ chối phiếu #${rejectTarget.id}`,
        detail: "Shipper đã nhận thông báo để kiểm tra và gửi lại phiếu.",
      });
      setRejectTarget(null);
      setRejectReason("");
      await fetchCodSettlements();
    } catch (err: unknown) {
      pushToast({
        tone: "error",
        title: "Không thể từ chối phiếu COD",
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setProcessingId(null);
    }
  };

  const viewOrderDetail = async (orderSummary: Record<string, unknown>) => {
    const id = String(orderSummary.orderId || orderSummary.id || "");
    setLoadingDetail(true);
    try {
      const res = await api<Record<string, unknown>>(`/staff/orders/${encodeURIComponent(id)}`);
      if (res) {
        const items = Array.isArray(res.items) ? res.items : [];
        const pm = String(res.paymentMethod || "");
        const orderObj: Order = {
          id: String(res.orderId || id),
          orderId: String(res.orderId || id),
          created: String(res.createdAt || res.created || new Date().toISOString()),
          customerName: String(res.recipientName || orderSummary.recipientName || "Khách tại quầy"),
          customerPhone: String(res.phone || orderSummary.phone || ""),
          cashierId: String(res.cashierId || orderSummary.cashierId || "Thu ngân"),
          method: pm === "DIEM_THUONG" ? "POINTS" : pm.includes("VIETQR") ? "QR" : "CASH",
          discount: Number(res.discount) || 0,
          pointsUsed: Number(res.pointsRedeemed ?? res.redeemedPoints ?? 0) || 0,
          total: Number(res.total) || Number(orderSummary.total) || 0,
          status: String(res.status || orderSummary.status || "HOAN_TAT"),
          channel: String(res.channel || "TAI_QUAY_POS"),
          tendered: Number(res.total) || Number(orderSummary.total) || 0,
          lines: items.map((it: Record<string, unknown>) => ({
            variantId: String(it.variantId || ""),
            maQuanLy: String(it.sku || it.variantId || ""),
            sku: String(it.sku || it.variantId || ""),
            ten: String(it.productName || it.name || "Sản phẩm"),
            size: String(it.size || ""),
            mau: String(it.colorName || ""),
            donGia: Number(it.unitPrice ?? it.price) || 0,
            soLuong: Number(it.quantity) || 1,
          })),
        };
        setSelectedOrder(orderObj);
      }
    } catch {
      const matchLocal = localOrders.find((o) => String(o.id) === id);
      if (matchLocal) setSelectedOrder(matchLocal);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleDownloadOrderPdf = async (order: Order) => {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const filename = await exportReceiptPdf(order);
      pushToast({
        tone: "success",
        title: "Đã tải hóa đơn POS (PDF A5)",
        detail: `Đã lưu tự động: ${filename}`,
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Không thể xuất PDF hóa đơn",
        detail: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleReturnOrder = async (orderId: string | number) => {
    setReturning(true);
    try {
      await api(`/staff/orders/${encodeURIComponent(orderId)}/receive-return`, "POST");
      pushToast({
        tone: "success",
        title: `Đã xử lý đổi trả thành công cho đơn #${orderId}`,
        detail: "Tồn kho đã được hoàn lại vào hệ thống và ghi nhận sổ cái kho",
      });
      void fetchOrders();
      if (selectedOrder && (selectedOrder.id === orderId || selectedOrder.orderId === orderId)) {
        setSelectedOrder({ ...selectedOrder, status: "TRA_HANG" });
      }
      onOrderUpdated?.();
    } catch (err: unknown) {
      pushToast({
        tone: "error",
        title: "Không thể hoàn trả đơn hàng",
        detail: err instanceof Error ? err.message : "Vui lòng thử lại sau",
      });
    } finally {
      setReturning(false);
      setReturnConfirmId(null);
    }
  };

  const totalCounted = countCash(counts);
  const expectedCash = shiftData?.expectedCash ?? 0;
  const variance = totalCounted - expectedCash;
  const pendingCodCount = settlements.filter((s) => s.status === "CHO_THU_NGAN_XAC_NHAN").length;

  const handleCloseShiftSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingCodCount > 0) {
      pushToast({
        tone: "warning",
        title: `Còn ${pendingCodCount} phiếu COD Shipper đang chờ xác nhận`,
        detail: "Vui lòng sang tab 'Nhận COD Shipper' xác nhận hoặc từ chối trước khi kết ca kiểm két.",
      });
      return;
    }
    if (variance !== 0 && !note.trim()) {
      pushToast({
        tone: "warning",
        title: "Chênh lệch két tiền mặt",
        detail: "Bắt buộc nhập ghi chú giải trình trước khi nộp báo cáo kết ca.",
      });
      return;
    }
    onCloseShift(counts, note);
  };

  const displayList: Record<string, unknown>[] =
    dbOrders.length > 0 ? dbOrders : (localOrders as unknown as Record<string, unknown>[]);
  const filteredOrders = displayList.filter((o) => {
    const code = String(o.orderId || o.id || "");
    const recipient = String(o.recipientName || o.customerName || "");
    return (
      code.toLowerCase().includes(search.toLowerCase()) ||
      recipient.toLowerCase().includes(search.toLowerCase())
    );
  });

  return (
    <div className="space-y-5">
      <nav className="flex flex-wrap gap-2 border-b border-border pb-4">
        <Button variant={tab === "orders" ? "default" : "outline"} onClick={() => setTab("orders")}>
          Đơn hàng &amp; Đổi trả
        </Button>
        <Button
          variant={tab === "cod" ? "default" : "outline"}
          onClick={() => setTab("cod")}
          className="gap-1.5"
        >
          <Banknote className="h-4 w-4" />
          Nhận COD Shipper
          {pendingCodCount > 0 && (
            <span className="rounded-full bg-destructive px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
              {pendingCodCount}
            </span>
          )}
        </Button>
        <Button variant={tab === "shift" ? "default" : "outline"} onClick={() => setTab("shift")}>
          Kết ca &amp; Kiểm két
        </Button>
      </nav>

      {/* TAB 1: ĐƠN HÀNG TẠI QUẦY & ĐỔI TRẢ */}
      {tab === "orders" && (
        <>
          <div className="flex gap-2">
            <Input
              aria-label="Tìm hóa đơn"
              placeholder="Tìm mã đơn hàng (DH...) hoặc tên khách hàng…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 flex-1"
            />
            <Button
              variant="outline"
              onClick={() => void fetchOrders()}
              disabled={loadingOrders}
              className="h-11 gap-1.5"
            >
              <RefreshCw className={`h-4 w-4 ${loadingOrders ? "animate-spin" : ""}`} />
              Làm mới
            </Button>
          </div>

          {loadingOrders ? (
            <div className="flex items-center justify-center gap-2 py-12 text-center text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              Đang tải danh sách đơn hàng…
            </div>
          ) : filteredOrders.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Chưa có hóa đơn nào phù hợp.
            </p>
          ) : (
            <div className="max-h-56 overflow-auto rounded-lg border border-border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-surface-muted text-left">
                  <tr>
                    <th className="p-3">Mã đơn</th>
                    <th className="p-3">Khách hàng</th>
                    <th className="p-3">Kênh / Phương thức</th>
                    <th className="p-3">Trạng thái</th>
                    <th className="p-3 text-right">Tổng tiền</th>
                    <th className="p-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((o) => {
                    const id = String(o.orderId || o.id || "");
                    const totalVal = Number(o.total ?? o.subtotal ?? 0);
                    const status = String(o.status || "HOAN_TAT");
                    const isReturned = status === "TRA_HANG";
                    return (
                      <tr
                        className="border-b border-border transition-colors hover:bg-muted/40"
                        key={id}
                      >
                        <td className="p-3 font-mono font-bold text-accent-hover">{id}</td>
                        <td className="p-3">
                          {String(o.recipientName || o.customerName || "Khách tại quầy")}
                        </td>
                        <td className="p-3">
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {vnLabel(String(o.channel || "TAI_QUAY_POS"))} ·{" "}
                            {vnLabel(String(o.paymentMethod || o.method || "TIEN_MAT_TAI_QUAY"))}
                          </span>
                        </td>
                        <td className="p-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isReturned
                                ? "bg-danger-subtle text-destructive"
                                : "bg-success-subtle text-success"
                            }`}
                          >
                            {isReturned ? "Đã đổi trả" : vnLabel(status)}
                          </span>
                        </td>
                        <td className="p-3 text-right font-mono font-semibold">{vnd(totalVal)}</td>
                        <td className="p-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => void viewOrderDetail(o)}
                          >
                            Chi tiết
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {loadingDetail && (
            <div className="flex items-center justify-center gap-2 py-6 text-center text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang tải chi tiết hóa đơn…
            </div>
          )}

          {selectedOrder && !loadingDetail && (
            <div className="grid gap-5 border-t border-border pt-4 md:grid-cols-2">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold">
                    Hóa đơn #{selectedOrder.orderId || selectedOrder.id}
                  </h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      selectedOrder.status === "TRA_HANG"
                        ? "bg-danger-subtle text-destructive"
                        : "bg-success-subtle text-success"
                    }`}
                  >
                    {selectedOrder.status === "TRA_HANG" ? "Đã đổi trả" : "Đã thanh toán"}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    disabled={downloadingPdf}
                    onClick={() => void handleDownloadOrderPdf(selectedOrder)}
                    className="h-9 gap-2 text-xs"
                  >
                    {downloadingPdf ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    Tải hóa đơn (PDF A5)
                  </Button>

                  {selectedOrder.status !== "TRA_HANG" && (
                    <Button
                      variant="outline"
                      disabled={returning}
                      onClick={() => setReturnConfirmId(selectedOrder.orderId || selectedOrder.id)}
                      className="h-9 gap-2 text-xs text-destructive hover:bg-danger-subtle hover:text-destructive"
                    >
                      {returning ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <RotateCcw className="h-4 w-4" />
                      )}
                      Nhận đổi trả hàng tại quầy (Hoàn kho)
                    </Button>
                  )}
                </div>

                <div className="space-y-2 rounded-lg border border-border bg-surface-muted p-3 text-xs">
                  <p className="font-semibold text-foreground">Sản phẩm trong hóa đơn:</p>
                  {(selectedOrder.lines || []).map((line, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between border-b border-border/50 py-1"
                    >
                      <div>
                        <p className="font-semibold">{line.ten}</p>
                        <p className="font-mono text-muted-foreground">
                          {line.sku} · Size: {line.size} · {line.mau}
                        </p>
                      </div>
                      <div className="text-right font-mono">
                        <p>
                          {line.soLuong} × {vnd(line.donGia)}
                        </p>
                        <p className="font-bold text-accent-hover">
                          {vnd(line.soLuong * line.donGia)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <Receipt order={selectedOrder} />
            </div>
          )}
        </>
      )}

      {/* TAB 2: NHẬN TIỀN COD SHIPPER NỘP CUỐI CA (KHÔNG LẬP HÓA ĐƠN BÁN HÀNG MỚI!) */}
      {tab === "cod" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent-subtle/40 p-3.5 text-xs">
            <div className="space-y-0.5">
              <p className="font-bold text-foreground">
                Quy tắc nghiệp vụ Quỹ Thu ngân POS (Chống ghi trùng doanh thu &amp; tồn kho)
              </p>
              <p className="text-muted-foreground">
                Tuyệt đối <b>không bấm lập bill bán hàng mới</b> khi nhận tiền từ Shipper. Nếu nhận{" "}
                <b>Tiền mặt</b>: đếm đủ tiền bỏ vào két POS rồi bấm xác nhận (hệ thống tự cộng vào{" "}
                <i>Tổng tiền mặt kỳ vọng trong két</i>). Nếu Shipper <b>Chuyển khoản</b>: kiểm tra tiền về TK Shop rồi xác nhận (không cộng vào két).
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={loadingCod}
              onClick={() => void fetchCodSettlements()}
              className="gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingCod ? "animate-spin" : ""}`} />
              Làm mới
            </Button>
          </div>

          {loadingCod && settlements.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Đang tải phiếu bàn giao COD…
            </div>
          ) : settlements.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Chưa có phiếu quyết toán COD nào từ Shipper.
            </p>
          ) : (
            <div className="max-h-96 space-y-3 overflow-y-auto pr-1">
              {settlements.map((s) => {
                const isPending = s.status === "CHO_THU_NGAN_XAC_NHAN";
                const isConfirmed = s.status === "DA_QUYET_TOAN";
                return (
                  <div
                    key={s.id}
                    className={`rounded-xl border p-4 space-y-3 ${
                      isPending ? "border-warning bg-warning-subtle/20" : "border-border bg-surface"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-bold text-foreground">#{s.id}</span>
                          <span className="text-sm font-bold text-foreground">
                            · Shipper: {s.shipperName}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              isConfirmed
                                ? "bg-success-subtle text-success"
                                : isPending
                                  ? "bg-warning-subtle text-warning"
                                  : "bg-danger-subtle text-destructive"
                            }`}
                          >
                            {vnLabel(s.status)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Đề xuất nộp: <b>{vnLabel(s.method)}</b> · {s.orderCount} đơn:{" "}
                          <span className="font-mono">
                            {(s.orderIds || []).map((id) => `#${id}`).join(", ")}
                          </span>
                          {s.transferRef ? ` · Mã GD: ${s.transferRef}` : ""}
                          {s.shiftId ? ` · Gắn ca: ${s.shiftId}` : ""}
                        </p>
                      </div>
                      <p className="font-mono text-xl font-bold text-accent-hover">
                        {vnd(Number(s.amount))}
                      </p>
                    </div>

                    {isPending && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5">
                        <Button
                          size="sm"
                          variant="success"
                          disabled={processingId === s.id}
                          onClick={() => void handleConfirmCod(s, "TIEN_MAT")}
                          className="h-9 gap-1.5 text-xs font-bold"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Đã nhận Tiền mặt (Bỏ vào két POS)
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={processingId === s.id}
                          onClick={() => void handleConfirmCod(s, "CHUYEN_KHOAN")}
                          className="h-9 gap-1.5 text-xs font-semibold"
                        >
                          <CheckCircle2 className="h-4 w-4 text-info" />
                          Đã nhận Chuyển khoản (Vào TK Shop)
                        </Button>
                        {s.vietQrUrl && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setQrPreview(s)}
                            className="h-9 gap-1.5 text-xs font-semibold"
                          >
                            <QrCode className="h-4 w-4 text-accent-hover" />
                            Hiện mã VietQR trên màn hình POS
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={processingId === s.id}
                          onClick={() => {
                            setRejectTarget(s);
                            setRejectReason("");
                          }}
                          className="ml-auto h-9 gap-1 text-xs text-destructive hover:bg-danger-subtle"
                        >
                          <XCircle className="h-4 w-4" /> Từ chối
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: KẾT CA & KIỂM KÉT (TÁCH RÕ 4 KHOẢN TIỀN) */}
      {tab === "shift" && (
        <form className="space-y-5" onSubmit={handleCloseShiftSubmit}>
          <div className="flex flex-wrap justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Kiểm két &amp; Bàn giao ca thu ngân</h2>
              <p className="text-xs text-muted-foreground">
                Mã ca làm việc:{" "}
                <b className="font-mono text-foreground">{currentShiftId || "Chưa có"}</b>
              </p>
            </div>
            <span
              className={`self-center rounded-full px-3 py-1 font-mono text-xs font-bold ${
                shiftStatus === "DANG_MO"
                  ? "bg-success-subtle text-success"
                  : "bg-warning-subtle text-warning"
              }`}
            >
              {vnLabel(shiftStatus)}
            </span>
          </div>

          <div className="grid gap-3 border-y border-border py-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border bg-surface p-3">
              <p className="text-[11px] uppercase text-muted-foreground">1. Tiền mặt đầu ca</p>
              <p className="mt-1 font-mono text-base font-bold">
                {loadingShift ? "…" : vnd(shiftData?.openingCash ?? 0)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3">
              <p className="text-[11px] uppercase text-muted-foreground">2. Bán lẻ tiền mặt POS</p>
              <p className="mt-1 font-mono text-base font-bold">
                {loadingShift ? "…" : vnd(shiftData?.cashSales ?? 0)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3">
              <p className="text-[11px] uppercase text-muted-foreground">
                3. Tiền mặt COD Shipper nộp ({shiftData?.codSettlementCount ?? 0} phiếu)
              </p>
              <p className="mt-1 font-mono text-base font-bold text-info">
                {loadingShift ? "…" : vnd(shiftData?.codCashIn ?? 0)}
              </p>
            </div>
            <div className="rounded-lg border border-accent bg-accent-subtle/40 p-3">
              <p className="text-[11px] font-bold uppercase text-foreground">
                Tổng tiền mặt kỳ vọng trong két (1+2+3)
              </p>
              <p className="mt-1 font-mono text-lg font-bold text-accent-hover">
                {loadingShift ? "…" : vnd(expectedCash)}
              </p>
            </div>
          </div>

          {(shiftData?.vietQrSales ?? 0) > 0 && (
            <p className="rounded-lg border border-border bg-surface-muted px-3 py-2 text-xs text-muted-foreground">
              Tham khảo riêng: Doanh thu <b>VietQR / Thẻ tại quầy</b> trong ca là{" "}
              <b className="font-mono text-foreground">{vnd(shiftData?.vietQrSales ?? 0)}</b> (tiền vào thẳng tài khoản ngân hàng của Shop, không nằm trong két tiền mặt).
            </p>
          )}

          <div>
            <h3 className="mb-3 text-sm font-semibold">Kiểm đếm các mệnh giá tiền mặt thực tế trong két:</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {DENOMINATIONS.map((d) => (
                <div key={d} className="space-y-1 rounded-lg border border-border bg-surface p-2.5">
                  <span className="font-mono text-xs font-bold text-muted-foreground">
                    {d.toLocaleString("vi-VN")} đ
                  </span>
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      value={counts[d] || ""}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setCounts({ ...counts, [d]: isNaN(val) ? 0 : val });
                      }}
                      placeholder="0 tờ"
                      className="h-9 font-mono text-sm"
                    />
                    <span className="text-xs text-muted-foreground">tờ</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-surface-muted p-4">
            <div className="flex items-center justify-between text-sm">
              <span>Tổng tiền thực tế kiểm đếm:</span>
              <span className="font-mono text-xl font-bold">{vnd(totalCounted)}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span>Chênh lệch két (Thực tế − Kỳ vọng):</span>
              <span
                className={`font-mono text-base font-bold ${
                  variance === 0 ? "text-success" : "text-destructive"
                }`}
              >
                {variance > 0
                  ? `+${vnd(variance)} (Thừa)`
                  : variance < 0
                    ? `-${vnd(Math.abs(variance))} (Thiếu)`
                    : "Khớp 100% két"}
              </span>
            </div>
          </div>

          <label className="block space-y-1.5 text-xs font-semibold">
            Ghi chú bàn giao / Giải trình chênh lệch{" "}
            {variance !== 0 && <span className="text-destructive">*</span>}
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ghi chú về tình hình ca làm việc, tiền mặt bàn giao…"
              rows={3}
              className="w-full rounded-md border border-border bg-surface p-3 text-sm outline-none focus:border-primary"
            />
          </label>

          <Button
            type="submit"
            disabled={shiftStatus !== "DANG_MO" || loadingShift}
            className="h-12 w-full text-base font-bold"
          >
            Xác nhận nộp báo cáo kết ca (F12)
          </Button>
        </form>
      )}

      {/* Modal hiển thị mã VietQR ngay trên màn hình POS để Shipper đứng tại quầy quét bằng 1 điện thoại */}
      {qrPreview && qrPreview.vietQrUrl && (
        <Dialog open onOpenChange={(o) => !o && setQrPreview(null)}>
          <DialogContent className="max-w-sm text-center">
            <DialogTitle>Mã VietQR thu COD Shipper #{qrPreview.id}</DialogTitle>
            <DialogDescription>
              Shipper <b>{qrPreview.shipperName}</b> dùng điện thoại mở App Ngân hàng quét trực tiếp trên màn hình POS này
            </DialogDescription>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrPreview.vietQrUrl}
              alt="VietQR thu COD trên màn hình POS"
              className="mx-auto h-64 w-auto rounded-lg border border-border bg-white p-2 object-contain"
            />
            <p className="font-mono text-xl font-bold text-accent-hover">
              {vnd(Number(qrPreview.amount))}
            </p>
            <p className="text-xs text-muted-foreground">
              {qrPreview.bankName} · <b className="font-mono">{qrPreview.accountNumber}</b> ·{" "}
              {qrPreview.accountName}
            </p>
            <p className="font-mono text-xs">Nội dung: {qrPreview.transferContent}</p>
            <Button
              variant="success"
              disabled={processingId === qrPreview.id}
              onClick={() => void handleConfirmCod(qrPreview, "CHUYEN_KHOAN")}
              className="w-full font-bold"
            >
              Xác nhận tiền đã về Tài khoản Shop
            </Button>
          </DialogContent>
        </Dialog>
      )}

      {/* Modal từ chối phiếu COD */}
      {rejectTarget && (
        <Dialog open onOpenChange={(o) => !o && setRejectTarget(null)}>
          <DialogContent className="max-w-md">
            <DialogTitle>Từ chối phiếu nộp COD #{rejectTarget.id}?</DialogTitle>
            <DialogDescription>
              Các đơn hàng trong phiếu sẽ được mở khóa để Shipper {rejectTarget.shipperName} kiểm tra và gửi lại phiếu đúng.
            </DialogDescription>
            <Input
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Nhập lý do (VD: Đếm thực tế thiếu 50.000đ / chưa thấy tiền nổi)…"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRejectTarget(null)}>
                Hủy
              </Button>
              <Button
                variant="destructive"
                disabled={processingId === rejectTarget.id}
                onClick={() => void handleRejectCod()}
              >
                Xác nhận từ chối
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <ConfirmDialog
        open={returnConfirmId !== null}
        title={`Xác nhận nhận trả hàng đơn #${returnConfirmId ?? ""}?`}
        description="Thao tác này sẽ ghi sổ hoàn tồn kho Single Pool trực tiếp vào cơ sở dữ liệu MySQL."
        confirmLabel="Xác nhận hoàn kho"
        cancelLabel="Hủy"
        tone="danger"
        loading={returning}
        onConfirm={() => {
          if (returnConfirmId !== null) void handleReturnOrder(returnConfirmId);
        }}
        onClose={() => setReturnConfirmId(null)}
      />
    </div>
  );
}
