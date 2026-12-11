import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ExternalLink,
  PackageCheck,
  Plus,
  RotateCcw,
  ScanBarcode,
  Search,
  Sparkles,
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
import { usePersistedState } from "@/hooks/use-persisted-state";
import { useAuth } from "@/lib/auth";
import { matchesAny, normalizeSearchText } from "@/lib/search";
import { pushToast } from "@/lib/feedback";
import { vnLabel } from "@/lib/vietnamese-labels";
import { PrintStockSlip } from "./print-slip";

interface ShipperItem {
  id: string;
  name: string;
  phone: string;
  route: string;
  serviceAreas?: string;
  activeOrdersCount?: number;
}

interface CarrierItem {
  id: string;
  name: string;
  serviceType: string;
  contactPhone?: string;
  trackingUrlTemplate?: string;
  active: boolean;
}

function isDaNangAddress(address?: string): boolean {
  const n = normalizeSearchText(address || "");
  return n.includes("da nang") || n.includes("hai chau") || n.includes("thanh khe") || n.includes("son tra") || n.includes("ngu hanh son") || n.includes("lien chieu") || n.includes("cam le") || n.includes("hoa vang");
}

function stripAdminAreaPrefix(token: string): string {
  return normalizeSearchText(token)
    .replace(/^(phuong|xa|dac khu|quan|huyen|thi xa|tp|thanh pho)\s+/i, "")
    .trim();
}

function shipperMatchesAddress(serviceAreas: string | undefined, address: string | undefined): boolean {
  if (!serviceAreas || !address) return false;
  const addr = normalizeSearchText(address);
  return serviceAreas
    .split(/[,;|/]+/)
    .map((s) => stripAdminAreaPrefix(s))
    .filter((s) => s.length >= 2)
    .some((area) => addr.includes(area));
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
  const { user } = useAuth();
  const { data: dbShippers, loading: loadingShippers } = useResource<ShipperItem[]>("/staff/shippers");
  const { data: dbCarriers, loading: loadingCarriers } = useResource<CarrierItem[]>("/staff/carriers");
  const shippers = dbShippers ?? [];
  const carriers = (dbCarriers ?? []).filter((c) => c.active !== false);

  const ready = orders.filter(
    (o) =>
      o.status === "CHO_SHIPPER" ||
      (o.status === "DANG_DONG_GOI" && !o.carrierId && (!o.shipperId || o.shipper === "Chưa phân công")),
  );
  const inTransit = orders.filter((o) => o.status === "DANG_GIAO_HANG");

  const [handoverMode, setHandoverMode] = usePersistedState<"internal" | "carrier">(
    "wh:handover-mode",
    "internal",
    { userId: user?.code },
  );
  const [zoneFilter, setZoneFilter] = useState<"all" | "danang" | "province">("all");
  const [readySearch, setReadySearch] = useState("");
  const [shipper, setShipper] = usePersistedState<string>("wh:handover-shipper", "", { userId: user?.code });
  const [carrierId, setCarrierId] = usePersistedState<string>("wh:handover-carrier", "", { userId: user?.code });
  const [externalTrackingCode, setExternalTrackingCode, { clear: clearTrackingCode }] = usePersistedState<string>(
    "wh:handover-tracking",
    "",
    { userId: user?.code },
  );
  const [useSharedTracking, setUseSharedTracking] = usePersistedState<boolean>(
    "wh:handover-shared-tracking",
    false,
    { userId: user?.code },
  );
  const [trackingByOrder, setTrackingByOrder, { clear: clearTrackingMap }] = usePersistedState<Record<string, string>>(
    "wh:handover-tracking-map",
    {},
    { userId: user?.code },
  );
  const [code, setCode] = useState("");
  const [scanned, setScanned, { clear: clearScanned }] = usePersistedState<string[]>(
    "wh:handover-scanned",
    [],
    { userId: user?.code },
  );
  const [error, setError] = useState("");
  const [lastBatchInfo, setLastBatchInfo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [recallingId, setRecallingId] = useState<string | null>(null);
  const [updating3plId, setUpdating3plId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const scanRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (shippers[0]?.id && !shippers.some((s) => s.id === shipper)) {
      setShipper(shippers[0].id);
    }
  }, [shippers, shipper, setShipper]);

  useEffect(() => {
    if (carriers[0]?.id && !carriers.some((c) => c.id === carrierId)) {
      setCarrierId(carriers[0].id);
    }
  }, [carriers, carrierId, setCarrierId]);

  const filteredReady = useMemo(() => {
    return ready.filter((o) => {
      if (zoneFilter === "danang" && !isDaNangAddress(o.address)) return false;
      if (zoneFilter === "province" && isDaNangAddress(o.address)) return false;
      if (readySearch.trim() && !matchesAny(readySearch, o.id, o.receiver, o.phone, o.address)) return false;
      return true;
    });
  }, [ready, zoneFilter, readySearch]);

  const daNangReadyOrders = useMemo(() => ready.filter((o) => isDaNangAddress(o.address)), [ready]);
  const daNangReadyCount = daNangReadyOrders.length;
  const provinceReadyCount = ready.length - daNangReadyCount;

  const scannedOrdersQuick = useMemo(
    () => scanned.map((id) => ready.find((o) => o.id === id)).filter((o): o is WhOrder => Boolean(o)),
    [scanned, ready],
  );

  const outOfDaNangScanned = useMemo(
    () => scannedOrdersQuick.filter((o) => !isDaNangAddress(o.address)),
    [scannedOrdersQuick],
  );

  const rankedShippers = useMemo(() => {
    return shippers
      .map((s) => {
        const scannedMatchCount = scannedOrdersQuick.filter((o) =>
          shipperMatchesAddress(s.serviceAreas, o.address),
        ).length;
        const readyMatchCount = daNangReadyOrders.filter((o) =>
          shipperMatchesAddress(s.serviceAreas, o.address),
        ).length;
        return {
          ...s,
          scannedMatchCount,
          readyMatchCount,
          effectiveMatchCount: scannedOrdersQuick.length > 0 ? scannedMatchCount : readyMatchCount,
        };
      })
      .sort((a, b) => {
        if (b.effectiveMatchCount !== a.effectiveMatchCount) {
          return b.effectiveMatchCount - a.effectiveMatchCount;
        }
        if (b.readyMatchCount !== a.readyMatchCount) {
          return b.readyMatchCount - a.readyMatchCount;
        }
        return (a.activeOrdersCount ?? 0) - (b.activeOrdersCount ?? 0);
      });
  }, [shippers, scannedOrdersQuick, daNangReadyOrders]);

  const bestMatchedShipper = useMemo(
    () => (rankedShippers[0] && rankedShippers[0].effectiveMatchCount > 0 ? rankedShippers[0] : null),
    [rankedShippers],
  );

  const selectedShipperObj = useMemo(
    () => rankedShippers.find((s) => s.id === shipper) ?? null,
    [rankedShippers, shipper],
  );

  const unScannedRouteMatchesForSelected = useMemo(() => {
    if (!selectedShipperObj?.serviceAreas) return [];
    return daNangReadyOrders.filter(
      (o) => !scanned.includes(o.id) && shipperMatchesAddress(selectedShipperObj.serviceAreas, o.address),
    );
  }, [selectedShipperObj, daNangReadyOrders, scanned]);

  const handleQuickBatchRouteMatches = () => {
    if (!selectedShipperObj || unScannedRouteMatchesForSelected.length === 0) return;
    const addIds = unScannedRouteMatchesForSelected.map((o) => o.id);
    setScanned((prev) => Array.from(new Set([...prev, ...addIds])));
    setError("");
    pushToast({
      tone: "success",
      title: `Đã gom nhanh ${addIds.length} đơn khớp tuyến ${selectedShipperObj.name}`,
    });
  };

  useEffect(() => {
    scanRef.current?.focus();
  }, []);

  const toggleCandidate = (id: string) => {
    setLastBatchInfo(null);
    setError("");
    setScanned((prev) => {
      if (prev.includes(id)) {
        setTrackingByOrder((m) => {
          if (!(id in m)) return m;
          const next = { ...m };
          delete next[id];
          return next;
        });
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  };

  const removeFromBatch = (id: string) => {
    setScanned((prev) => prev.filter((x) => x !== id));
    setTrackingByOrder((m) => {
      if (!(id in m)) return m;
      const next = { ...m };
      delete next[id];
      return next;
    });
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
  const carrierInfo = carriers.find((c) => c.id === carrierId) ?? carriers[0];
  const getTrackingForOrder = (id: string) =>
    (useSharedTracking ? externalTrackingCode : (trackingByOrder[id] ?? "")).trim();
  const allCarrierTrackingsFilled =
    scannedOrders.length > 0 && scannedOrders.every((o) => Boolean(getTrackingForOrder(o.id)));

  const confirm = async () => {
    if (scannedOrders.length === 0) return;
    if (handoverMode === "internal" && !shipper) return;
    if (handoverMode === "carrier") {
      if (!carrierId) {
        setError("Vui lòng chọn đối tác vận chuyển.");
        return;
      }
      if (useSharedTracking) {
        if (!externalTrackingCode.trim()) {
          setError("Vui lòng nhập số phiếu gửi nhà xe chung trước khi bàn giao.");
          return;
        }
      } else {
        const missing = scannedOrders.filter((o) => !(trackingByOrder[o.id] ?? "").trim());
        if (missing.length > 0) {
          setError(
            `Vui lòng nhập mã vận đơn riêng cho từng kiện: ${missing.map((m) => `#${m.id}`).join(", ")}`,
          );
          return;
        }
        const seen = new Set<string>();
        const dups = new Set<string>();
        for (const o of scannedOrders) {
          const codeVal = (trackingByOrder[o.id] ?? "").trim().toUpperCase();
          if (seen.has(codeVal)) dups.add(codeVal);
          else seen.add(codeVal);
        }
        if (dups.size > 0) {
          setError(
            `Phát hiện mã vận đơn bị trùng (${Array.from(dups).join(", ")}). Mỗi kiện 3PL cần mã riêng; nếu gửi chung 1 phiếu nhà xe, hãy bật tùy chọn gộp chung ở bước 1.`,
          );
          return;
        }
      }
    }
    setSaving(true);
    setError("");
    const failed: string[] = [];
    const succeededIds: string[] = [];
    let firstSucceededCode = "";
    let successCount = 0;
    for (const o of scannedOrders) {
      try {
        const orderTracking = getTrackingForOrder(o.id);
        const body =
          handoverMode === "carrier"
            ? { carrierId, externalTrackingCode: orderTracking }
            : { shipperId: shipper };
        await api(`/staff/orders/${o.id}/assign`, "POST", body);
        successCount++;
        succeededIds.push(o.id);
        if (!firstSucceededCode && orderTracking) firstSucceededCode = orderTracking;
      } catch (e: unknown) {
        failed.push(o.id);
        pushToast({
          tone: "error",
          title: e instanceof Error ? e.message : "Không thể bàn giao " + o.id,
        });
      }
    }
    setSaving(false);
    if (failed.length === 0) {
      clearScanned();
      if (handoverMode === "carrier") {
        clearTrackingMap();
        if (useSharedTracking) clearTrackingCode();
      }
    } else {
      setScanned(failed);
      if (handoverMode === "carrier" && succeededIds.length > 0) {
        setTrackingByOrder((prev) => {
          const next = { ...prev };
          for (const sid of succeededIds) delete next[sid];
          return next;
        });
      }
    }
    if (successCount > 0) {
      const targetName =
        handoverMode === "carrier"
          ? useSharedTracking
            ? `${carrierInfo?.name || carrierId} (Phiếu chung: ${externalTrackingCode.trim()})`
            : successCount === 1 && firstSucceededCode
              ? `${carrierInfo?.name || carrierId} (MVĐ: ${firstSucceededCode})`
              : `${carrierInfo?.name || carrierId} (${successCount} mã vận đơn riêng)`
          : shipperInfo?.name || shipper;
      const msg = `Đã bàn giao ${successCount} kiện cho ${targetName} — trạng thái chuyển sang Đang giao hàng.`;
      setLastBatchInfo(msg);
      pushToast({ tone: "success", title: msg });
    }
    onRefresh?.();
  };

  const handle3plDeliver = async (orderId: string) => {
    setUpdating3plId(orderId);
    try {
      await api(`/staff/orders/${encodeURIComponent(orderId)}/deliver`, "POST", {
        cashConfirmed: true,
        collectedMethod: "CARRIER_3PL",
      });
      pushToast({ tone: "success", title: `Đã xác nhận giao hoàn tất đơn #${orderId}` });
      onRefresh?.();
    } catch (e: unknown) {
      pushToast({ tone: "error", title: e instanceof Error ? e.message : "Không thể xác nhận hoàn tất." });
    } finally {
      setUpdating3plId(null);
    }
  };

  const handle3plFail = async (orderId: string) => {
    setUpdating3plId(orderId);
    try {
      await api(`/staff/orders/${encodeURIComponent(orderId)}/delivery-failed`, "POST", {
        reason: "TU_CHOI_NHAN",
        note: "Đối tác vận chuyển báo hoàn hàng về kho YoFaSo.",
      });
      pushToast({ tone: "warning", title: `Đã ghi nhận hoàn đơn #${orderId} về kho` });
      onRefresh?.();
    } catch (e: unknown) {
      pushToast({ tone: "error", title: e instanceof Error ? e.message : "Không thể cập nhật hoàn hàng." });
    } finally {
      setUpdating3plId(null);
    }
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
      <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            1. Chọn phương thức điều phối giao hàng
          </p>
          <div className="flex gap-1 rounded-lg border border-border bg-surface-muted p-1 text-xs">
            <button
              type="button"
              onClick={() => setHandoverMode("internal")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-bold transition-colors ${
                handoverMode === "internal"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Truck className="h-3.5 w-3.5" /> Shipper nội bộ (Đà Nẵng)
            </button>
            <button
              type="button"
              onClick={() => setHandoverMode("carrier")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-bold transition-colors ${
                handoverMode === "carrier"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Building2 className="h-3.5 w-3.5" /> Đối tác / Đội xe ({carriers.length})
            </button>
          </div>
        </div>

        {handoverMode === "internal" ? (
          loadingShippers ? (
            <p className="mt-2 text-xs text-muted-foreground">Đang tải danh sách Shipper…</p>
          ) : shippers.length === 0 ? (
            <p className="mt-2 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
              Chưa có tài khoản Shipper hoạt động trong hệ thống.
            </p>
          ) : (
            <div className="space-y-3">
              {bestMatchedShipper && scannedOrders.length > 0 && bestMatchedShipper.id !== shipper && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/40 bg-success-subtle/70 px-3 py-2 text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    <Sparkles className="h-4 w-4 shrink-0 text-success" />
                    <span>
                      <strong>Gợi ý khớp tuyến:</strong> {bestMatchedShipper.name} khớp{" "}
                      <strong>
                        {bestMatchedShipper.scannedMatchCount}/{scannedOrders.length}
                      </strong>{" "}
                      kiện đã quét (đang cầm {bestMatchedShipper.activeOrdersCount ?? 0} đơn).
                    </span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="success"
                    onClick={() => setShipper(bestMatchedShipper.id)}
                    className="h-7 px-2.5 text-xs font-bold"
                  >
                    Chọn {bestMatchedShipper.name}
                  </Button>
                </div>
              )}

              {outOfDaNangScanned.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/50 bg-warning-subtle px-3 py-2 text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
                    <span>
                      Phát hiện <strong>{outOfDaNangScanned.length} đơn ngoại tỉnh</strong> (
                      {outOfDaNangScanned.map((o) => `#${o.id}`).join(", ")}) — Shipper nội bộ chỉ giao trong Thành phố Đà Nẵng.
                    </span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setHandoverMode("carrier")}
                    className="h-7 border-warning/50 bg-surface px-2.5 text-xs font-bold"
                  >
                    Chuyển sang Đối tác 3PL
                  </Button>
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {rankedShippers.map((s, idx) => {
                  const isTopSuggested = idx === 0 && s.effectiveMatchCount > 0;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={shipper === s.id}
                      onClick={() => setShipper(s.id)}
                      className={`rounded-lg border-2 px-4 py-3 text-left transition-colors ${
                        shipper === s.id
                          ? "border-primary bg-accent-subtle"
                          : isTopSuggested
                          ? "border-success/60 bg-success-subtle/30 hover:border-success"
                          : "border-border bg-surface hover:border-accent"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold">{s.name}</p>
                        {isTopSuggested ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-success px-2 py-0.5 text-[10px] font-bold text-white">
                            <Sparkles className="h-3 w-3" /> Gợi ý khớp tuyến
                          </span>
                        ) : s.effectiveMatchCount > 0 ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-success-subtle px-2 py-0.5 text-[10px] font-bold text-success">
                            <Sparkles className="h-3 w-3" /> Khớp {s.effectiveMatchCount} đơn
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        Mã: {s.id} · Đang cầm <b>{s.activeOrdersCount ?? 0}</b> đơn
                        {scannedOrders.length > 0 && s.scannedMatchCount > 0
                          ? ` · Khớp ${s.scannedMatchCount}/${scannedOrders.length} kiện đã quét`
                          : s.readyMatchCount > 0
                          ? ` · Sẵn ${s.readyMatchCount} đơn khớp tuyến`
                          : ""}
                      </p>
                      <p className="mt-1 text-xs font-medium text-foreground">
                        Tuyến: {s.serviceAreas || s.route || "Toàn nội thành Đà Nẵng"}
                      </p>
                    </button>
                  );
                })}
              </div>

              {selectedShipperObj && unScannedRouteMatchesForSelected.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-primary/40 bg-surface-muted/50 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">
                    Có <strong className="text-foreground">{unScannedRouteMatchesForSelected.length}</strong> đơn chờ nội thành Đà Nẵng khớp khu vực phụ trách của{" "}
                    <strong className="text-foreground">{selectedShipperObj.name}</strong>.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="accent"
                    onClick={handleQuickBatchRouteMatches}
                    className="h-8 gap-1.5 text-xs font-bold"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Gom nhanh {unScannedRouteMatchesForSelected.length} đơn khớp tuyến
                  </Button>
                </div>
              )}
            </div>
          )
        ) : (
          <div className="space-y-3">
            {loadingCarriers ? (
              <p className="text-xs text-muted-foreground">Đang tải danh sách đối tác…</p>
            ) : carriers.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                Chưa có đối tác  nào đang hợp tác. Quản trị viên có thể thêm ở mục Nhân sự → Đối tác vận chuyển.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {carriers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={carrierId === c.id}
                    onClick={() => setCarrierId(c.id)}
                    className={`rounded-lg border-2 px-3.5 py-2.5 text-left transition-colors ${
                      carrierId === c.id
                        ? "border-primary bg-accent-subtle"
                        : "border-border bg-surface hover:border-accent"
                    }`}
                  >
                    <p className="text-sm font-bold text-foreground">{c.name}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {vnLabel(c.serviceType)} {c.contactPhone ? `· ${c.contactPhone}` : ""}
                    </p>
                  </button>
                ))}
              </div>
            )}
            <div className="space-y-2 rounded-lg border border-border bg-surface-muted/40 p-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
                <input
                  type="checkbox"
                  checked={useSharedTracking}
                  onChange={(e) => {
                    setUseSharedTracking(e.target.checked);
                    setError("");
                  }}
                  className="h-4 w-4 accent-[var(--color-primary)]"
                />
                Gộp chung 1 số phiếu gửi nhà xe cho cả lô
              </label>
              {useSharedTracking ? (
                <div>
                  <label className="text-xs font-semibold text-foreground" htmlFor="wh-ext-tracking">
                    Số phiếu gửi nhà xe chung cho cả lô (bắt buộc)
                  </label>
                  <input
                    id="wh-ext-tracking"
                    value={externalTrackingCode}
                    onChange={(e) => {
                      setExternalTrackingCode(e.target.value.toUpperCase());
                      setError("");
                    }}
                    placeholder="VD: XE-MT-01, PHIEU-NH-2026..."
                    className="mt-1 h-11 w-full rounded-md border border-border bg-background px-3 font-mono text-sm outline-none focus:border-primary"
                  />
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Mỗi kiện giao qua GHN / GHTK / Viettel Post có 1 mã vận đơn riêng — nhập trực tiếp ở từng kiện trong lô bên dưới. Chỉ bật gộp chung khi gửi nhiều kiện chung 1 phiếu nhà xe.
                </p>
              )}
            </div>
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

        {/* Bộ lọc Nội thành Đà Nẵng vs Ngoại tỉnh (3PL) + tìm nhanh */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1 rounded-lg border border-border bg-surface-muted p-1 text-xs">
            {(
              [
                ["all", `Tất cả (${ready.length})`],
                ["danang", `Nội thành Đà Nẵng (${daNangReadyCount})`],
                ["province", `Ngoại tỉnh (${provinceReadyCount})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setZoneFilter(k)}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  zoneFilter === k
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={readySearch}
              onChange={(e) => setReadySearch(e.target.value)}
              placeholder="Lọc nhanh mã đơn, quận/tỉnh, SĐT..."
              className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs outline-none focus:border-primary"
            />
          </div>
        </div>

        {/* Dãy chip Toggle chọn / bỏ chọn trực tiếp */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
          <span>Kiện chờ bàn giao ({filteredReady.length}) — chạm để chọn/bỏ:</span>
          {filteredReady.length === 0 && <span>Không còn kiện phù hợp bộ lọc</span>}
          {filteredReady.map((o) => {
            const picked = scanned.includes(o.id);
            const isProvince = !isDaNangAddress(o.address);
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => toggleCandidate(o.id)}
                title={o.address}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition-colors ${
                  picked
                    ? "border-success bg-success-subtle text-success"
                    : isProvince
                      ? "border-info/40 bg-info-subtle/60 text-info hover:bg-info-subtle"
                      : "border-border bg-muted text-primary hover:bg-accent-subtle"
                }`}
              >
                {picked && <Check className="h-3 w-3" />}#{o.id}
                {isProvince && <span className="font-sans text-[10px] font-semibold">· 3PL</span>}
              </button>
            );
          })}
          {scannedOrders.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setScanned([]);
                clearTrackingMap();
              }}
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
                  <div className="min-w-0 flex-1">
                    <span className="font-mono font-bold text-foreground">#{o.id}</span>
                    <span className="ml-2 font-medium text-foreground">{o.receiver}</span>
                    <p className="truncate text-xs text-muted-foreground">{o.address}</p>
                  </div>
                  {handoverMode === "carrier" && !useSharedTracking && (
                    <input
                      type="text"
                      aria-label={`Mã vận đơn riêng đơn ${o.id}`}
                      value={trackingByOrder[o.id] ?? ""}
                      onChange={(e) => {
                        const v = e.target.value.toUpperCase();
                        setTrackingByOrder((m) => ({ ...m, [o.id]: v }));
                        setError("");
                      }}
                      placeholder="Nhập MVĐ riêng (VD: GHN8849...)"
                      className="h-9 w-full sm:w-56 rounded-md border border-border bg-background px-2.5 font-mono text-xs outline-none focus:border-primary"
                    />
                  )}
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
          disabled={
            scannedOrders.length === 0 ||
            saving ||
            (handoverMode === "internal" ? !shipper : !carrierId || !allCarrierTrackingsFilled)
          }
          onClick={() => void confirm()}
          className="h-14 w-full gap-2 text-sm sm:text-base font-bold"
        >
          <PackageCheck className="h-5 w-5" />
          {saving
            ? "Đang lưu bàn giao…"
            : handoverMode === "carrier"
              ? `XÁC NHẬN BÀN GIAO ${scannedOrders.length} KIỆN CHO ${carrierInfo?.name?.toUpperCase() || "ĐỐI TÁC 3PL"}`
              : `XÁC NHẬN BÀN GIAO ${scannedOrders.length} KIỆN CHO SHIPPER`}
        </Button>
      </div>

      {/* Khu vực theo dõi kiện đang đi giao (Shipper nội bộ & Đối tác 3PL) */}
      {inTransit.length > 0 && (
        <div className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Kiện đã bàn giao đang trên đường ({inTransit.length})
            </p>
            <p className="text-[11px] text-muted-foreground">
              Đơn giao qua <b>Đối tác</b> có thể cập nhật trực tiếp <b>Hoàn tất giao</b> hoặc <b>Hoàn hàng</b> ngay tại đây khi hãng báo kết quả.
            </p>
          </div>
          <div className="divide-y divide-border rounded-lg border border-border">
            {inTransit.slice(0, 15).map((o) => {
              const is3pl = Boolean(o.carrierId);
              return (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-foreground">#{o.id}</span>
                    <span className="ml-2 text-foreground">{o.receiver}</span>
                    {is3pl ? (
                      <span className="ml-2 inline-flex flex-wrap items-center gap-1.5 text-info">
                        · 3PL: <b>{o.carrierName || o.carrierId}</b>
                        {o.externalTrackingCode && (
                          <span className="rounded bg-info-subtle px-1.5 py-0.5 font-mono text-[10px] font-bold">
                            {o.externalTrackingCode}
                          </span>
                        )}
                        {o.carrierTrackingUrl && (
                          <a
                            href={o.carrierTrackingUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 underline hover:opacity-80"
                          >
                            Tra cứu <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </span>
                    ) : (
                      <span className="ml-2 text-muted-foreground">· Shipper: <b>{o.shipper}</b></span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {is3pl && (
                      <>
                        <Button
                          type="button"
                          variant="success"
                          size="sm"
                          disabled={updating3plId === o.id}
                          onClick={() => void handle3plDeliver(o.id)}
                          className="h-8 gap-1 text-xs"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Hoàn tất giao
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={updating3plId === o.id}
                          onClick={() => void handle3plFail(o.id)}
                          className="h-8 gap-1 text-xs text-destructive hover:bg-danger-subtle"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" /> Hoàn hàng
                        </Button>
                      </>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={recallingId === o.id || updating3plId === o.id}
                      onClick={() => void handleUnassign(o.id)}
                      className="h-8 gap-1 text-xs text-warning hover:bg-warning-subtle"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      {recallingId === o.id ? "Đang thu hồi..." : "Thu hồi về kho"}
                    </Button>
                  </div>
                </div>
              );
            })}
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
  const { user } = useAuth();
  const [code, setCode] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const [orderDetail, setOrderDetail] = useState<WhOrder | null>(null);
  const [error, setError] = useState("");
  const [checks, setChecks, { clear: clearChecks }] = usePersistedState<boolean[]>(
    "wh:return-checks",
    [false, false, false],
    { userId: user?.code },
  );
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
      clearChecks();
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
            “{orderDetail.orderNote || orderDetail.cancelReason || "Chuyển hoàn về kho"}”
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
