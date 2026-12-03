import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  PackageCheck,
  Plus,
  RotateCcw,
  ScanBarcode,
  Trash2,
  Truck,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CameraBarcodeScanner, extractOrderCode, extractScannedCode } from "@/components/barcode-scanner";
import { type WhOrder } from "@/lib/warehouse";
import { vnd } from "@/lib/pos";
import { api } from "@/lib/api";
import { useResource } from "@/hooks/use-resource";
import { pushToast } from "@/lib/feedback";
import { vnLabel } from "@/lib/vietnamese-labels";
import { PrintStockSlip } from "./print-slip";

interface ShipperItem {
  id: string;
  name: string;
  phone: string;
  route: string;
}

interface DamagedInventoryItem {
  id: string;
  orderId: string;
  variantId: string;
  sku: string;
  productName: string;
  colorName: string;
  size: string;
  quantity: number;
  disposition: string;
  recordedByName?: string;
  recordedAt: string;
  resolutionNote?: string;
}

const CHECKLIST = [
  "Hộp niêm phong còn nguyên vẹn?",
  "Quần áo còn nguyên tem thẻ bài và túi zip?",
  "Vải không dơ bẩn, không có mùi lạ?",
] as const;

/** UC_LOG_HANDOVER + UC_LOG_RETURN — Bàn giao kiện hàng cho shipper (có xóa/thu hồi) & tiếp nhận hàng hoàn về kho. */
export function HandoverReturn({
  orders,
  initialSubTab = "handover",
  onRefresh,
}: {
  orders: WhOrder[];
  initialSubTab?: "handover" | "return";
  onRefresh?: () => void;
}) {
  const [tab, setTab] = useState<"handover" | "return">(initialSubTab);

  useEffect(() => {
    setTab(initialSubTab);
  }, [initialSubTab]);

  const pendingReturnsCount = orders.filter((o) => Boolean(o.returnPending)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button
          variant={tab === "handover" ? "default" : "outline"}
          aria-pressed={tab === "handover"}
          onClick={() => setTab("handover")}
          className="h-11 flex-1 rounded-full px-4 sm:flex-none"
        >
          <Truck className="h-4 w-4" /> Bàn giao cho Shipper
        </Button>
        <Button
          variant={tab === "return" ? "default" : "outline"}
          aria-pressed={tab === "return"}
          onClick={() => setTab("return")}
          className="h-11 flex-1 rounded-full px-4 sm:flex-none"
        >
          <RotateCcw className="h-4 w-4" /> Tiếp nhận hàng hoàn
          {pendingReturnsCount > 0 && (
            <span className="rounded-full bg-destructive px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
              {pendingReturnsCount}
            </span>
          )}
        </Button>
      </div>
      {tab === "handover" ? (
        <Handover orders={orders} onRefresh={onRefresh} />
      ) : (
        <ReturnIntake orders={orders} onRefresh={onRefresh} />
      )}
    </div>
  );
}

function Handover({
  orders,
  onRefresh,
}: {
  orders: WhOrder[];
  onRefresh?: () => void;
}) {
  const { data: dbShippers, loading: loadingShippers } = useResource<ShipperItem[]>("/staff/shippers");
  const shippers = dbShippers ?? [];

  const ready = orders.filter(
    (o) =>
      o.status === "CHO_SHIPPER" ||
      (o.status === "DANG_DONG_GOI" && (!o.shipperId || o.shipper === "Chưa phân công")),
  );
  const inTransit = orders.filter((o) => o.status === "DANG_GIAO_HANG");

  const [shipper, setShipper] = useState<string>("");
  const [code, setCode] = useState("");
  const [scanned, setScanned] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [lastBatchInfo, setLastBatchInfo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [recallingId, setRecallingId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (shippers[0]?.id && !shippers.some((s) => s.id === shipper)) {
      setShipper(shippers[0].id);
    }
  }, [shippers, shipper]);

  useEffect(() => {
    scanRef.current?.focus();
  }, []);

  const toggleCandidate = (id: string) => {
    setLastBatchInfo(null);
    setError("");
    setScanned((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const removeFromBatch = (id: string) => {
    setScanned((prev) => prev.filter((x) => x !== id));
  };

  const scan = async (explicitRaw?: string) => {
    const raw = (explicitRaw ?? code).trim();
    if (!raw) return;
    setLastBatchInfo(null);
    const orderCode = extractOrderCode(raw);
    const cleanSku = extractScannedCode(raw);

    let matched = ready.filter((o) => {
      const matchId =
        o.id.toUpperCase() === orderCode ||
        o.id.toUpperCase().endsWith(cleanSku);
      const matchSku = o.lines?.some(
        (l) =>
          l.sku?.toUpperCase() === cleanSku ||
          l.barcode?.toUpperCase() === cleanSku ||
          l.sku?.toUpperCase().includes(cleanSku) ||
          l.barcode?.toUpperCase().includes(cleanSku),
      );
      return matchId || matchSku;
    });

    if (matched.length === 0) {
      try {
        const remoteOrder = await api<WhOrder>(`/staff/orders/${encodeURIComponent(orderCode || cleanSku)}`);
        if (remoteOrder && remoteOrder.id) {
          const inReady = ready.find((o) => o.id === remoteOrder.id);
          if (inReady) {
            matched = [inReady];
          } else {
            setError(
              `Đơn hàng #${remoteOrder.id} đang ở trạng thái "${vnLabel(remoteOrder.status)}", không thuộc danh sách sẵn sàng bàn giao Shipper.`,
            );
            setCode("");
            scanRef.current?.focus();
            return;
          }
        }
      } catch {
        // ignore
      }
    }

    if (matched.length === 0) {
      setError(`Không tìm thấy kiện hàng nào khớp với "${raw}" trong danh sách chờ bàn giao.`);
    } else {
      const unScanned = matched.filter((o) => !scanned.includes(o.id));
      if (unScanned.length === 0) {
        setError(
          `Kiện ${matched.map((m) => `#${m.id}`).join(", ")} đã nằm trong lô bàn giao rồi.`,
        );
      } else {
        const newlyAdded = unScanned.map((o) => o.id);
        setScanned((ds) => [...ds, ...newlyAdded]);
        setError("");
        pushToast({
          tone: "success",
          title: `Đã thêm ${newlyAdded.length} kiện (#${newlyAdded.join(", #")}) vào lô bàn giao`,
        });
      }
    }
    setCode("");
    scanRef.current?.focus();
  };

  const scannedOrders = ready.filter((o) => scanned.includes(o.id));
  const shipperInfo = shippers.find((s) => s.id === shipper) ?? shippers[0];

  const confirm = async () => {
    if (scannedOrders.length === 0 || !shipper) return;
    setSaving(true);
    const failed: string[] = [];
    let successCount = 0;
    for (const o of scannedOrders) {
      try {
        await api(`/staff/orders/${o.id}/assign`, "POST", { shipperId: shipper });
        successCount++;
      } catch (e: unknown) {
        failed.push(o.id);
        pushToast({
          tone: "error",
          title: e instanceof Error ? e.message : "Không thể bàn giao " + o.id,
        });
      }
    }
    setSaving(false);
    setScanned(failed);
    if (successCount > 0) {
      const msg = `Đã bàn giao ${successCount} kiện cho ${shipperInfo?.name || shipper} — trạng thái chuyển sang Đang giao hàng.`;
      setLastBatchInfo(msg);
      pushToast({ tone: "success", title: msg });
    }
    onRefresh?.();
  };

  const handleUnassign = async (orderId: string) => {
    setRecallingId(orderId);
    try {
      await api(`/staff/orders/${encodeURIComponent(orderId)}/unassign`, "POST");
      pushToast({
        tone: "success",
        title: `Đã thu hồi kiện #${orderId} về lại Kho`,
        detail: "Bạn có thể chọn lại Shipper khác để bàn giao.",
      });
      onRefresh?.();
    } catch (e: unknown) {
      pushToast({
        tone: "error",
        title: e instanceof Error ? e.message : "Không thể thu hồi kiện hàng.",
      });
    } finally {
      setRecallingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          1. Chọn nhân viên Shipper tiếp nhận kiện
        </p>
        {loadingShippers ? (
          <p className="mt-2 text-xs text-muted-foreground">Đang tải danh sách Shipper…</p>
        ) : shippers.length === 0 ? (
          <p className="mt-2 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
            Chưa có tài khoản Shipper hoạt động trong hệ thống.
          </p>
        ) : (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {shippers.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={shipper === s.id}
                onClick={() => setShipper(s.id)}
                className={`rounded-lg border-2 px-4 py-3 text-left transition-colors ${
                  shipper === s.id
                    ? "border-primary bg-accent-subtle"
                    : "border-border bg-surface hover:border-accent"
                }`}
              >
                <p className="text-sm font-bold">{s.name}</p>
                <p className="font-mono text-[11px] text-muted-foreground">
                  Mã: {s.id} · {s.route}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            2. Quét Tem A6 / Nhập mã đơn hàng cần bàn giao
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCameraOpen((v) => !v)}
            className="h-9 gap-1.5 text-xs font-semibold"
          >
            <Camera className="h-3.5 w-3.5" />
            {cameraOpen ? "Đóng Camera" : "Camera quét Tem A6"}
          </Button>
        </div>

        <CameraBarcodeScanner
          open={cameraOpen}
          continuous
          title="Quét Tem vận đơn A6 để nạp vào lô bàn giao"
          hint="Quét liên tục từng thùng hàng để thêm nhanh vào danh sách bàn giao"
          onScan={(decoded) => void scan(decoded)}
          onClose={() => setCameraOpen(false)}
        />

        <div className="flex gap-2">
          <div className="relative flex-1">
            <ScanBarcode className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-primary" />
            <input
              ref={scanRef}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void scan()}
              placeholder="Quét mã vạch Tem A6 hoặc nhập mã đơn / SKU… (VD: YFSDH00000027, 27)"
              className="h-12 w-full rounded-md border-2 border-primary bg-muted pl-11 pr-3 font-mono text-sm outline-none focus:bg-surface"
            />
          </div>
          <Button
            type="button"
            disabled={!code.trim()}
            onClick={() => void scan()}
            className="h-12 shrink-0 px-5 font-bold"
          >
            Thêm kiện
          </Button>
        </div>

        {error && (
          <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-xs font-semibold text-destructive">
            {error}
          </p>
        )}

        {/* Dãy chip Toggle chọn / bỏ chọn trực tiếp */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <span>Kiện chờ bàn giao ({ready.length}) — chạm để chọn/bỏ:</span>
          {ready.length === 0 && <span>Không còn kiện chờ bàn giao</span>}
          {ready.map((o) => {
            const picked = scanned.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => toggleCandidate(o.id)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition-colors ${
                  picked
                    ? "border-success bg-success-subtle text-success"
                    : "border-border bg-muted text-primary hover:bg-accent-subtle"
                }`}
              >
                {picked && <Check className="h-3 w-3" />}#{o.id}
              </button>
            );
          })}
          {scannedOrders.length > 0 && (
            <button
              type="button"
              onClick={() => setScanned([])}
              className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 font-sans text-xs font-semibold text-destructive hover:bg-danger-subtle"
            >
              <Trash2 className="h-3.5 w-3.5" /> Xóa danh sách chọn
            </button>
          )}
        </div>

        {/* Danh sách kiện trong lô có nút Gỡ từng dòng */}
        {scannedOrders.length > 0 && (
          <div className="overflow-hidden rounded-lg border border-border">
            <div className="divide-y divide-border">
              {scannedOrders.map((o) => (
                <div
                  key={o.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm hover:bg-surface-muted/60"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-foreground">#{o.id}</span>
                    <span className="ml-2 font-medium text-foreground">{o.receiver}</span>
                    <p className="truncate text-xs text-muted-foreground">{o.address}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-semibold">
                      {o.cod > 0 ? vnd(o.cod) : "0 đ"}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeFromBatch(o.id)}
                      aria-label={`Gỡ đơn ${o.id} khỏi lô bàn giao`}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-destructive/30 bg-danger-subtle px-2.5 text-xs font-semibold text-destructive hover:opacity-85"
                    >
                      <X className="h-3.5 w-3.5" /> Gỡ
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {lastBatchInfo && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-success-subtle px-3 py-3 text-xs font-bold text-success">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {lastBatchInfo}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setLastBatchInfo(null);
                scanRef.current?.focus();
              }}
              className="h-8 gap-1 text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Lập lô mới
            </Button>
          </div>
        )}

        <Button
          variant="success"
          disabled={!shipper || scannedOrders.length === 0 || saving}
          onClick={() => void confirm()}
          className="h-14 w-full gap-2 text-sm sm:text-base font-bold"
        >
          <PackageCheck className="h-5 w-5" />
          {saving
            ? "Đang lưu bàn giao…"
            : `XÁC NHẬN BÀN GIAO ${scannedOrders.length} KIỆN CHO SHIPPER`}
        </Button>
      </div>

      {/* Khu vực thu hồi nhanh nếu lỡ bấm bàn giao nhầm Shipper */}
      {inTransit.length > 0 && (
        <div className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Kiện đã bàn giao đang trên đường ({inTransit.length})
            </p>
            <p className="text-[11px] text-muted-foreground">
              Nếu vừa bàn giao nhầm Shipper (và Shipper chưa giao xong), bấm <b>Thu hồi về kho</b> để điều phối lại.
            </p>
          </div>
          <div className="divide-y divide-border rounded-lg border border-border">
            {inTransit.slice(0, 10).map((o) => (
              <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                <div>
                  <span className="font-mono font-bold text-foreground">#{o.id}</span>
                  <span className="ml-2 text-foreground">{o.receiver}</span>
                  <span className="ml-2 text-muted-foreground">· Giao cho: <b>{o.shipper}</b></span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={recallingId === o.id}
                  onClick={() => void handleUnassign(o.id)}
                  className="h-8 gap-1 text-xs text-warning hover:bg-warning-subtle"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  {recallingId === o.id ? "Đang thu hồi..." : "Thu hồi về kho"}
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ReturnIntake({
  orders,
  onRefresh,
}: {
  orders: WhOrder[];
  onRefresh?: () => void;
}) {
  const [code, setCode] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const [orderDetail, setOrderDetail] = useState<WhOrder | null>(null);
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<boolean[]>([false, false, false]);
  const [decision, setDecision] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);

  const { data: damagedList, reload: reloadDamaged } = useResource<DamagedInventoryItem[]>(
    "/staff/inventory/damaged",
  );

  // CHỈ liệt kê đúng các đơn thực sự đang chờ hoàn kho (returnPending === true), TUYỆT ĐỐI KHÔNG lấy đơn HOAN_TAT!
  const returnableOrders = orders.filter((o) => Boolean(o.returnPending));

  const scan = async (explicitCode?: string) => {
    const raw = (explicitCode ?? code).trim();
    if (!raw) return;
    const orderCode = extractOrderCode(raw);
    const cleanSku = extractScannedCode(raw);

    setError("");
    setDecision(null);
    setChecks([false, false, false]);
    setLoading(true);

    const localMatch = returnableOrders.find((o) => {
      const matchId =
        o.id.toUpperCase() === orderCode ||
        o.id.toUpperCase().endsWith(cleanSku);
      const matchSku = o.lines?.some(
        (l) =>
          l.sku?.toUpperCase() === cleanSku ||
          l.barcode?.toUpperCase() === cleanSku ||
          l.sku?.toUpperCase().includes(cleanSku) ||
          l.barcode?.toUpperCase().includes(cleanSku),
      );
      return matchId || matchSku;
    });

    const lookupTarget = localMatch ? localMatch.id : orderCode || cleanSku;

    try {
      const ord = await api<WhOrder>(`/staff/orders/${encodeURIComponent(lookupTarget)}`);
      if (!ord.returnPending) {
        setFound(null);
        setOrderDetail(null);
        if (ord.status === "HOAN_TAT") {
          setError(
            `Đơn #${ord.id} đã giao Hoàn tất cho khách. Thủ kho không tự ý chuyển hoàn đơn đã giao thành công (khách đổi trả sau mua cần qua Thu ngân quầy POS hoặc Chủ shop phê duyệt).`,
          );
        } else {
          setError(
            `Đơn #${ord.id} hiện ở trạng thái "${vnLabel(ord.status)}" (không nằm trong diện chờ kho kiểm nhận hàng hoàn).`,
          );
        }
        return;
      }
      const resolvedId = ord.id || ord.orderId || lookupTarget;
      setFound(resolvedId);
      setOrderDetail({
        ...ord,
        id: resolvedId,
      });
      pushToast({
        tone: "info",
        title: `Đã mở phiếu kiểm định hoàn đơn #${resolvedId} (${ord.receiver || "Khách hàng"})`,
      });
    } catch (e: unknown) {
      setFound(null);
      setOrderDetail(null);
      setError(
        `Không tìm thấy kiện hoàn khớp với "${raw}": ${e instanceof Error ? e.message : ""}`,
      );
    } finally {
      setLoading(false);
      setCode("");
      scanRef.current?.focus();
    }
  };

  const allChecked = checks.every(Boolean);

  const decide = async (restock: boolean) => {
    if (!found) return;
    try {
      await api(`/staff/orders/${found}/receive-return?restock=${restock}`, "POST");
      setDecision(
        restock
          ? `Đã ghi sổ biến động kho (${vnLabel("NHAP_KHO_HANG_HOAN")}) và phục hồi tồn khả dụng thành công!`
          : `Đã chuyển kiện sang Kho hàng lỗi / Chờ Chủ shop duyệt thanh lý hoặc sửa chữa!`,
      );
      pushToast({
        tone: "success",
        title: restock
          ? "Đã nhập lại kho và hoàn tồn thành công!"
          : "Đã ghi nhận vào danh sách Kho hàng lỗi / Chờ thanh lý!",
      });
      reloadDamaged();
      onRefresh?.();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Không thể thực hiện nhận hoàn.";
      setError(msg);
      pushToast({ tone: "error", title: msg });
    }
  };

  const damagedItems = damagedList ?? [];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Quét Tem A6 hoặc nhập mã đơn hàng hoàn từ Shipper mang về
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCameraOpen((v) => !v)}
            className="h-9 gap-1.5 text-xs font-semibold"
          >
            <Camera className="h-3.5 w-3.5" />
            {cameraOpen ? "Đóng Camera" : "Camera quét kiện hoàn"}
          </Button>
        </div>

        <CameraBarcodeScanner
          open={cameraOpen}
          title="Quét Tem vận đơn A6 của kiện hàng hoàn"
          onScan={(decoded) => void scan(decoded)}
          onClose={() => setCameraOpen(false)}
        />

        <div className="flex gap-2">
          <div className="relative flex-1">
            <ScanBarcode className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-primary" />
            <input
              ref={scanRef}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void scan()}
              placeholder="Quét Tem A6 hoặc nhập mã đơn hoàn (VD: DH00000027)…"
              className="h-12 w-full rounded-md border-2 border-primary bg-muted pl-11 pr-3 font-mono text-sm outline-none focus:bg-surface"
            />
          </div>
          <Button
            type="button"
            disabled={loading || !code.trim()}
            onClick={() => void scan()}
            className="h-12 shrink-0 px-5 font-bold"
          >
            {loading ? "Đang tìm…" : "Tra cứu"}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <span>Kiện đang chờ hoàn kho ({returnableOrders.length}):</span>
          {returnableOrders.length === 0 && (
            <span>Hiện không có kiện giao thất bại nào đang chờ nhận hoàn</span>
          )}
          {returnableOrders.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => void scan(o.id)}
              className="rounded-md border border-warning/40 bg-warning-subtle px-2 py-1 font-bold text-warning hover:underline"
            >
              #{o.id} ({o.receiver})
            </button>
          ))}
        </div>

        {error && (
          <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-xs font-semibold text-destructive">
            {error}
          </p>
        )}
      </div>

      {orderDetail && found && (
        <div className="rounded-xl border border-border bg-surface p-4">
          <h3 className="text-sm font-bold">
            Kiểm định kiện hoàn <span className="font-mono">#{found}</span> — Khách: {orderDetail.receiver}
          </h3>
          <p className="mt-1 rounded-md bg-warning-subtle px-3 py-2 text-xs font-medium text-warning">
            Trạng thái hiện tại: <b>{vnLabel(orderDetail.status)}</b> · Ghi chú:{" "}
            “{orderDetail.cancelReason || "Shipper chuyển hoàn về kho"}”
          </p>
          {orderDetail.lines && orderDetail.lines.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              Sản phẩm trong kiện:{" "}
              {orderDetail.lines.map((l) => `${l.ten} (${l.size} · ${l.mau}) ×${l.qty}`).join("; ")}
            </p>
          )}

          <p className="mt-4 text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Checklist kiểm định 3 tiêu chí chất lượng
          </p>
          <ul className="mt-2 space-y-2">
            {CHECKLIST.map((c, i) => (
              <li key={c}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-sm font-medium hover:bg-muted">
                  <input
                    type="checkbox"
                    checked={checks[i]}
                    onChange={(e) =>
                      setChecks((cs) => cs.map((v, j) => (j === i ? e.target.checked : v)))
                    }
                    className="h-6 w-6 accent-[var(--color-success)]"
                  />
                  {c}
                </label>
              </li>
            ))}
          </ul>

          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <Button
              variant="success"
              disabled={!allChecked || decision !== null}
              onClick={() => void decide(true)}
              className="h-14 gap-2 text-xs sm:text-sm font-bold"
            >
              <CheckCircle2 className="h-5 w-5" />
              NHẬP LẠI KHO BÁN HÀNG (+ Phục hồi tồn)
            </Button>
            <Button
              variant="destructive"
              disabled={decision !== null}
              onClick={() => void decide(false)}
              className="h-14 gap-2 text-xs sm:text-sm font-bold"
            >
              CHUYỂN KHO HÀNG LỖI / CHỜ THANH LÝ
            </Button>
          </div>

          {!allChecked && !decision && (
            <p className="mt-2 text-xs text-muted-foreground">
              Tick đủ 3 mục kiểm định nếu hàng nguyên vẹn để mở nút Nhập lại kho bán chính.
            </p>
          )}
          {decision && (
            <p className="mt-3 flex items-center gap-2 rounded-md bg-success-subtle px-3 py-2.5 text-xs font-semibold text-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {decision}
            </p>
          )}
          {decision && (
            <PrintStockSlip
              title="Phiếu nhận hàng hoàn"
              lines={[
                "Đơn " + orderDetail.id,
                ...orderDetail.lines.map(
                  (line) => `${line.sku} · ${line.ten} · ${line.size} × ${line.qty}`,
                ),
                decision,
              ]}
            />
          )}
        </div>
      )}

      {/* Danh sách theo dõi Kho hàng lỗi / Chờ thanh lý (liên thông với Chủ shop Admin) */}
      <div className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
              Khu vực cách ly: Kho hàng lỗi &amp; Chờ Chủ shop xử lý ({damagedItems.length})
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Các kiện phân loại hàng lỗi được lưu vết tại đây chờ Chủ shop duyệt: Sửa chữa nhập lại kho bán, Thanh lý hoặc Xuất hủy.
            </p>
          </div>
        </div>

        {damagedItems.length === 0 ? (
          <p className="py-3 text-xs text-muted-foreground">
            Hiện không có món hàng nào trong khu vực hàng lỗi / chờ thanh lý.
          </p>
        ) : (
          <div className="divide-y divide-border rounded-lg border border-border">
            {damagedItems.slice(0, 15).map((item) => {
              const isPending = item.disposition === "CHO_XU_LY_LOI";
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground">
                      {item.productName}{" "}
                      <span className="text-muted-foreground">
                        ({item.colorName} · Size {item.size}) ×{item.quantity}
                      </span>
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      SKU: {item.sku || item.variantId}
                      {item.orderId ? ` · Đơn gốc #${item.orderId}` : ""}
                      {item.resolutionNote ? ` · Xử lý: ${item.resolutionNote}` : ""}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      isPending
                        ? "bg-warning-subtle text-warning"
                        : item.disposition === "PHUC_HOI_TON_KHO"
                          ? "bg-success-subtle text-success"
                          : item.disposition === "DA_THANH_LY"
                            ? "bg-info-subtle text-info"
                            : "bg-danger-subtle text-destructive"
                    }`}
                  >
                    {vnLabel(item.disposition)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
