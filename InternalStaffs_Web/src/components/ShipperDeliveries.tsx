"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  Flag,
  MapPin,
  Navigation,
  Package,
  PackageCheck,
  Phone,
  Plus,
  QrCode,
  RotateCcw,
  ScanLine,
  Search,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { StaffHeader } from "@/components/staff-header";
import { PwaInstallBanner } from "@/components/pwa-install-banner";
import { CameraBarcodeScanner, extractOrderCode } from "@/components/barcode-scanner";
import { useRequireAuth, type StaffUser } from "@/lib/auth";
import { vnd } from "@/lib/pos";
import { useResource } from "@/hooks/use-resource";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { matchesAny } from "@/lib/search";
import { api, catalogImage } from "@/lib/api";
import { pushToast } from "@/lib/feedback";
import { vnLabel } from "@/lib/vietnamese-labels";
import {
  FAIL_REASONS,
  MAX_ATTEMPTS,
  completeDelivery,
  failDelivery,
  mapOrderToStop,
  mapsUrl,
  maskPhone,
  settlement,
  type FailReason,
  type ShipStatus,
  type Stop,
} from "@/lib/shipper";

type View = "route" | "scan" | "stop" | "settle";
type RouteFilter = "active" | "done" | "returned" | "all";

const STATUS_UI: Record<ShipStatus, { label: string; cls: string }> = {
  DANG_GIAO_HANG: { label: "Đang đi giao", cls: "bg-info-subtle text-info" },
  HOAN_TAT: { label: "Hoàn tất", cls: "bg-success-subtle text-success" },
  HEN_LAI: { label: "Hẹn giao lại", cls: "bg-warning-subtle text-warning" },
  HOAN_TRA: { label: "Hoàn trả kho", cls: "bg-danger-subtle text-destructive" },
};

function ShipperSearchParamsSync({ onOrder }: { onOrder: (orderId: string) => void }) {
  const sp = useSearchParams();
  const orderParam = sp.get("order");
  useEffect(() => {
    if (orderParam) onOrder(orderParam);
  }, [orderParam, onOrder]);
  return null;
}

/** Nén ảnh POD về tối đa 1280px (JPEG ~180-300KB) để upload nhanh qua 4G lên R2 Private Bucket. */
async function compressPodBlob(source: File | string): Promise<{ blob: Blob; previewUrl: string }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Không đọc được file ảnh POD."));
    if (typeof source === "string") {
      el.src = source;
    } else {
      el.src = URL.createObjectURL(source);
    }
  });
  const maxDim = 1280;
  let w = img.naturalWidth || img.width || 640;
  let h = img.naturalHeight || img.height || 480;
  if (w > maxDim || h > maxDim) {
    if (w > h) {
      h = Math.round((h * maxDim) / w);
      w = maxDim;
    } else {
      w = Math.round((w * maxDim) / h);
      h = maxDim;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx?.drawImage(img, 0, 0, w, h);
  const previewUrl = canvas.toDataURL("image/jpeg", 0.84);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Không thể nén ảnh POD."))),
      "image/jpeg",
      0.84,
    );
  });
  if (typeof source !== "string") {
    URL.revokeObjectURL(img.src);
  }
  return { blob, previewUrl };
}

const SHIPPER_ONLY = ["ROLE_STAFF_SHIPPER"] as const;

export function ShipperDeliveries() {
  const { user, ready, authorized } = useRequireAuth(SHIPPER_ONLY);
  const { data: dbOrders, reload: reloadOrders, loading } = useResource<Record<string, unknown>[]>(
    authorized ? "/staff/orders?size=100" : null,
  );
  const [route, setRoute] = useState<Stop[]>([]);
  const [view, setView] = usePersistedState<View>("shipper:view", "route", { userId: user?.code });
  const [activeId, setActiveId] = usePersistedState<string | null>("shipper:activeId", null, { userId: user?.code });
  const [deepLinkOrder, setDeepLinkOrder] = useState<string | null>(null);

  useEffect(() => {
    if (dbOrders) {
      const relevant = dbOrders.filter(
        (o) =>
          o.channel !== "TAI_QUAY_POS" &&
          (o.status === "DANG_GIAO_HANG" ||
            o.status === "TRA_HANG" ||
            o.status === "HOAN_TAT" ||
            (user && (o.shipperId === user.code || o.shipperName === user.name))),
      );
      setRoute(relevant.map(mapOrderToStop).filter((s) => Boolean(s.maDon)));
    }
  }, [dbOrders, user]);

  useEffect(() => {
    if (!deepLinkOrder || route.length === 0) return;
    const clean = extractOrderCode(deepLinkOrder);
    const found = route.find((r) => r.maDon === clean || r.maDon === deepLinkOrder);
    if (!found) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setActiveId(found.maDon);
      setView("stop");
      setDeepLinkOrder(null);
    });
    return () => {
      active = false;
    };
  }, [deepLinkOrder, route]);

  if (!ready || !user || !authorized) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-muted-foreground">
        Đang kiểm tra phiên đăng nhập…
      </div>
    );
  }

  const sum = settlement(route);
  const active = route.find((r) => r.maDon === activeId) ?? null;
  const update = (s: Stop) => {
    setRoute((rs) => rs.map((r) => (r.maDon === s.maDon ? s : r)));
    reloadOrders();
  };

  return (
    <div className="min-h-dvh bg-surface-muted">
      <Suspense fallback={null}>
        <ShipperSearchParamsSync onOrder={setDeepLinkOrder} />
      </Suspense>
      <div className="mx-auto flex min-h-dvh max-w-md flex-col bg-canvas shadow-modal">
        <StaffHeader title="GIAO VẬN">
          {loading && (
            <span className="font-mono text-[10px] text-muted-foreground animate-pulse">
              Đồng bộ dữ liệu…
            </span>
          )}
        </StaffHeader>
        <div className="px-4 pt-3">
          <PwaInstallBanner
            title="Cài đặt App Shipper & bật thông báo đơn giao"
            subtitle="Nhận thông báo kiện mới từ kho và cập nhật POD toàn màn hình"
          />
        </div>
        {(view === "route" || (view === "stop" && !active)) && (
          <RouteView
            route={route}
            sum={sum}
            user={user}
            onScan={() => setView("scan")}
            onSettle={() => setView("settle")}
            onOpen={(id) => {
              setActiveId(id);
              setView("stop");
            }}
          />
        )}
        {view === "scan" && (
          <ScanView
            route={route}
            onAdd={(s) => {
              setRoute((rs) => [s, ...rs.filter((x) => x.maDon !== s.maDon)]);
              reloadOrders();
            }}
            onBack={() => setView("route")}
          />
        )}
        {view === "stop" && active && (
          <StopView
            stop={active}
            onBack={() => setView("route")}
            onRefresh={reloadOrders}
            onSave={(s) => {
              update(s);
              setView("route");
            }}
          />
        )}
        {view === "settle" && (
          <SettleView
            route={route}
            onSettled={reloadOrders}
            onBack={() => setView("route")}
          />
        )}
      </div>
    </div>
  );
}

/* ---------- Route dashboard ---------- */
function RouteView({
  route,
  sum,
  user,
  onScan,
  onOpen,
  onSettle,
}: {
  route: Stop[];
  sum: ReturnType<typeof settlement>;
  user: StaffUser;
  onScan: () => void;
  onOpen: (id: string) => void;
  onSettle: () => void;
}) {
  const [filter, setFilter] = usePersistedState<RouteFilter>("shipper:filter", "active", { userId: user.code });
  const [routeSearch, setRouteSearch] = useState("");

  const filtered = route.filter((s) => {
    if (filter === "active" && !(s.status === "DANG_GIAO_HANG" || s.status === "HEN_LAI")) return false;
    if (filter === "done" && s.status !== "HOAN_TAT") return false;
    if (filter === "returned" && s.status !== "HOAN_TRA") return false;
    if (routeSearch.trim() && !matchesAny(routeSearch, s.maDon, s.khach, s.sdt, s.diaChi)) return false;
    return true;
  });

  return (
    <main className="flex-1 space-y-4 p-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight">LỘ TRÌNH GIAO HÀNG</h1>
        <p className="text-sm text-muted-foreground">
          Shipper: <b className="text-foreground">{user.name}</b> (
          <span className="font-mono">{user.code}</span>)
        </p>
      </div>

      {/* 2 thẻ KPI đúng bản chất vận hành: chỉ đếm kiện CÒN PHẢI GIAO và COD CÒN PHẢI THU */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="font-mono text-3xl font-bold text-foreground">{sum.activeCount}</p>
          <p className="text-xs font-semibold text-muted-foreground">Kiện còn phải giao</p>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
            Đã hoàn tất: {sum.delivered}
          </p>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
            Hoàn kho: {sum.returns}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="font-mono text-xl font-bold text-foreground">{vnd(sum.codRemaining)}</p>
          <p className="text-xs font-semibold text-muted-foreground">COD còn phải thu</p>
          <p className="mt-1 font-mono text-[11px] text-success">
            Đã thu COD: {vnd(sum.codCollected)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Button className="h-14 text-sm font-bold" onClick={onScan}>
          <Plus className="h-5 w-5" /> Nhận thêm kiện
        </Button>
        <Button variant="outline" className="h-14 text-sm font-bold" onClick={onSettle}>
          <Banknote className="h-5 w-5" /> Quyết toán ca
        </Button>
      </div>

      {/* Bộ lọc tách bạch đơn Cần giao vs Đã hoàn tất vs Hoàn kho */}
      <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-border bg-surface-muted p-1">
        {(
          [
            ["active", `Cần giao (${sum.activeCount})`],
            ["done", `Hoàn tất (${sum.delivered})`],
            ["returned", `Hoàn kho (${sum.returns})`],
            ["all", `Tất cả (${sum.total})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`min-h-10 rounded-lg px-1.5 py-1.5 text-[11px] font-bold transition-colors ${
              filter === k
                ? "bg-primary text-primary-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tìm nhanh realtime theo mã đơn, tên khách, SĐT hoặc địa chỉ */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={routeSearch}
          onChange={(e) => setRouteSearch(e.target.value)}
          placeholder="Tìm mã đơn, tên khách, SĐT hoặc địa chỉ giao..."
          aria-label="Tìm nhanh đơn giao hàng"
          className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-9 text-sm outline-none focus:border-primary"
        />
        {routeSearch && (
          <button
            type="button"
            aria-label="Xóa từ khóa tìm kiếm"
            onClick={() => setRouteSearch("")}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface p-7 text-center text-sm text-muted-foreground">
          {filter === "active" ? (
            <>
              Bạn đã xử lý hết các điểm cần giao! Bấm <b>Nhận thêm kiện</b> để quét nhận đơn từ kho hoặc chuyển sang tab <b>Hoàn tất</b> để xem lại lịch sử &amp; ảnh POD.
            </>
          ) : (
            "Không có đơn hàng nào trong mục lọc này."
          )}
        </div>
      ) : (
        <ol className="space-y-3">
          {filtered.map((s, i) => {
            const st = STATUS_UI[s.status];
            const open = s.status === "DANG_GIAO_HANG" || s.status === "HEN_LAI";
            const isOnlinePaid = Boolean(s.paymentMethod && s.paymentMethod.includes("VIETQR"));

            return (
              <li
                key={s.maDon || `stop-${i}`}
                className="rounded-xl border border-border bg-surface p-4 transition-colors hover:border-accent"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpen(s.maDon)}
                  onKeyDown={(e) => e.key === "Enter" && onOpen(s.maDon)}
                  className="cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary font-mono text-sm font-bold text-primary-foreground">
                        {i + 1}
                      </span>
                      <div>
                        <p className="text-base font-bold text-foreground">{s.khach}</p>
                        <p className="font-mono text-xs text-muted-foreground">
                          #{s.maDon} · {maskPhone(s.sdt)}
                        </p>
                      </div>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${st.cls}`}>
                      {st.label}
                    </span>
                  </div>

                  <p className="mt-2.5 flex gap-1.5 text-sm text-foreground">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                    <span>{s.diaChi}</span>
                  </p>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="text-xs text-muted-foreground">{s.ghiChu}</span>
                    {s.status === "HOAN_TAT" ? (
                      s.soTienThuHo > 0 ? (
                        <span className="rounded-md bg-success-subtle px-2 py-0.5 font-mono text-xs font-bold text-success">
                          {s.collectedViaVietQr
                            ? `COD VietQR khi nhận: ${vnd(s.soTienThuHo)}`
                            : `Đã thu COD: ${vnd(s.soTienThuHo)}`}
                        </span>
                      ) : (
                        <span className="font-mono text-xs font-semibold text-muted-foreground">
                          0 đ · Đã thanh toán online
                        </span>
                      )
                    ) : s.status === "HOAN_TRA" ? (
                      <span className="font-mono text-xs font-semibold text-destructive">
                        0 đ · Chuyển hoàn kho
                      </span>
                    ) : (
                      <span className="font-mono text-lg font-bold text-foreground">
                        {s.soTienThuHo > 0
                          ? vnd(s.soTienThuHo)
                          : isOnlinePaid
                            ? "0 đ (Đã TT)"
                            : "0 đ"}
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      Lượt giao: <b className="font-mono">{Math.max(1, s.soLanGiao)}/{MAX_ATTEMPTS}</b>
                      {s.settlementStatus ? ` · ${vnLabel(s.settlementStatus)}` : ""}
                    </span>
                    {!open && (
                      <span className="inline-flex items-center gap-1 font-semibold text-accent-hover">
                        <Eye className="h-3.5 w-3.5" />
                        {s.hasPodPhoto ? "Xem chi tiết & Ảnh POD" : "Xem lại chi tiết đơn"}
                      </span>
                    )}
                  </div>
                </div>

                {open && (
                  <div className="mt-3 grid grid-cols-[56px_56px_1fr] gap-2">
                    <a
                      href={`tel:${s.sdt}`}
                      aria-label={`Gọi ${s.khach}`}
                      className="flex h-14 items-center justify-center rounded-full bg-success text-success-foreground"
                    >
                      <Phone className="h-6 w-6" />
                    </a>
                    <a
                      href={mapsUrl(s.diaChi)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Mở Google Maps"
                      className="flex h-14 items-center justify-center rounded-full bg-info text-primary-foreground"
                    >
                      <Navigation className="h-6 w-6" />
                    </a>
                    <Button className="h-14 text-sm font-bold" onClick={() => onOpen(s.maDon)}>
                      CẬP NHẬT KẾT QUẢ GIAO
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </main>
  );
}

/* ---------- Camera helper cho chụp ảnh POD trực tiếp ---------- */
function useCamera() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [on, setOn] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const start = async () => {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = st;
      if (videoRef.current) {
        videoRef.current.srcObject = st;
        await videoRef.current.play();
      }
      setOn(true);
      setErr(null);
    } catch {
      setErr("Không mở được camera trực tiếp — vui lòng dùng nút Chọn / Chụp ảnh POD từ thiết bị.");
    }
  };

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setOn(false);
  };

  const snap = (): string | null => {
    const v = videoRef.current;
    if (!v || !on) return null;
    const c = document.createElement("canvas");
    c.width = v.videoWidth || 640;
    c.height = v.videoHeight || 480;
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  };

  useEffect(() => () => stop(), []);
  return { videoRef, on, err, start, stop, snap };
}

/* ---------- Scan intake (Quét QR / Code 128 thật trên Tem A6) ---------- */
function ScanView({
  route,
  onAdd,
  onBack,
}: {
  route: Stop[];
  onAdd: (s: Stop) => void;
  onBack: () => void;
}) {
  const [scannerOpen, setScannerOpen] = useState(false);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { data: pendingParcels, reload: reloadPending } = useResource<Record<string, unknown>[]>(
    "/staff/shipper/pending-parcels",
  );

  const submit = async (raw: string) => {
    const c = extractOrderCode(raw);
    if (!c) return;
    if (route.some((r) => r.maDon === c && r.status !== "HOAN_TRA")) {
      const text = `Kiện #${c} đã có sẵn trong lộ trình của bạn.`;
      setMsg({ ok: false, text });
      pushToast({ tone: "warning", title: text });
      setCode("");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api<Record<string, unknown>>(
        `/staff/orders/${encodeURIComponent(c)}/pickup`,
        "POST",
      );
      const newStop = mapOrderToStop(res);
      onAdd(newStop);
      setMsg({ ok: true, text: `Đã tiếp nhận đơn #${newStop.maDon} — ${newStop.khach}` });
      pushToast({ tone: "success", title: `Đã nhận kiện #${newStop.maDon} vào lộ trình` });
      reloadPending();
    } catch (e: unknown) {
      const text =
        e instanceof Error
          ? e.message
          : "Mã vận đơn không tìm thấy hoặc chưa đóng gói sẵn sàng tại kho.";
      setMsg({ ok: false, text });
      pushToast({ tone: "error", title: text });
    } finally {
      setSubmitting(false);
      setCode("");
    }
  };

  const pool: Stop[] = (pendingParcels ?? []).map(mapOrderToStop).filter((p) => Boolean(p.maDon));
  const remaining = pool.filter((p) => !route.some((r) => r.maDon === p.maDon));

  return (
    <main className="flex-1 space-y-4 p-4">
      <BackBar title="Tiếp nhận kiện hàng xuất kho" onBack={onBack} />

      {!scannerOpen ? (
        <Button
          variant="outline"
          className="h-14 w-full gap-2 border-2 border-primary text-base font-bold"
          onClick={() => setScannerOpen(true)}
        >
          <ScanLine className="h-5 w-5 text-accent-hover" />
          Bật Camera quét QR / Barcode Tem A6
        </Button>
      ) : (
        <CameraBarcodeScanner
          open={scannerOpen}
          continuous
          title="Quét mã vận đơn trên Tem A6"
          hint="Đưa mã QR hoặc vạch Code 128 (YFSDH...) trên thùng hàng vào khung ngắm"
          onScan={(decoded) => void submit(decoded)}
          onClose={() => setScannerOpen(false)}
        />
      )}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim() && !submitting) void submit(code);
        }}
      >
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Nhập / quét mã vận đơn (VD: YFSDH00000026, DH00000026)"
          className="h-14 flex-1 rounded-lg border border-input bg-surface px-3 font-mono text-sm"
        />
        <Button type="submit" className="h-14 px-5 font-bold" disabled={submitting || !code.trim()}>
          {submitting ? "..." : "Nhận"}
        </Button>
      </form>

      {msg && (
        <p
          className={`rounded-lg p-3 text-sm font-semibold ${
            msg.ok ? "bg-success-subtle text-success" : "bg-danger-subtle text-destructive"
          }`}
        >
          {msg.text}
        </p>
      )}

      <div className="rounded-xl border border-border bg-surface p-3.5">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
          Kiện đã đóng gói chờ Shipper nhận tại kho ({remaining.length})
        </p>
        {remaining.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Hiện không có kiện nào đang chờ nhận tại kho.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {remaining.map((p, idx) => (
              <button
                key={p.maDon || `pending-${idx}`}
                type="button"
                onClick={() => void submit(p.maDon)}
                disabled={submitting}
                className="flex min-h-14 w-full items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-left transition-colors hover:border-accent hover:bg-accent-subtle/40 disabled:opacity-50"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-foreground">#{p.maDon}</span>
                    <span className="truncate text-sm font-medium text-foreground">{p.khach}</span>
                  </div>
                  {p.diaChi && (
                    <p className="truncate text-xs text-muted-foreground">{p.diaChi}</p>
                  )}
                </div>
                <span className="shrink-0 font-mono text-xs font-bold text-accent-hover">
                  {p.soTienThuHo > 0 ? vnd(p.soTienThuHo) : "Đã TT"}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <Button className="h-14 w-full text-base font-bold" onClick={onBack}>
        Quay về lộ trình giao hàng
      </Button>
    </main>
  );
}

/* ---------- Stop Detail (Read-Only cho đơn xong + Thao tác giao cho đơn đang mở) ---------- */
function StopView({
  stop,
  onBack,
  onSave,
  onRefresh,
}: {
  stop: Stop;
  onBack: () => void;
  onSave: (s: Stop) => void;
  onRefresh: () => void;
}) {
  const isFinished = stop.status === "HOAN_TAT" || stop.status === "HOAN_TRA";
  const [stopDraft, setStopDraft, { clear: clearStopDraft }] = usePersistedState<{
    mode: "choose" | "ok" | "fail";
    collectedMethod: "TIEN_MAT" | "VIETQR_SHOP_TAI_CUA";
    transferRef: string;
    cash: boolean;
    reason: FailReason | null;
  }>(
    `shipper:stop:${stop.maDon}`,
    { mode: "choose", collectedMethod: "TIEN_MAT", transferRef: "", cash: false, reason: null },
    { enabled: !isFinished },
  );
  const mode = stopDraft.mode;
  const collectedMethod = stopDraft.collectedMethod;
  const transferRef = stopDraft.transferRef;
  const cash = stopDraft.cash;
  const reason = stopDraft.reason;
  const setMode = (next: "choose" | "ok" | "fail") => setStopDraft((p) => ({ ...p, mode: next }));
  const setCollectedMethod = (next: "TIEN_MAT" | "VIETQR_SHOP_TAI_CUA") =>
    setStopDraft((p) => ({ ...p, collectedMethod: next }));
  const setTransferRef = (next: string) => setStopDraft((p) => ({ ...p, transferRef: next }));
  const setCash = (next: boolean) => setStopDraft((p) => ({ ...p, cash: next }));
  const setReason = (next: FailReason | null) => setStopDraft((p) => ({ ...p, reason: next }));
  const [photoPreview, setPhotoPreview] = useState<string | undefined>(stop.podPhoto);
  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  const [zoomPod, setZoomPod] = useState(false);
  const [confirmDeliverOpen, setConfirmDeliverOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Báo bấm nhầm Hoàn tất
  const [mistakeOpen, setMistakeOpen] = useState(false);
  const [mistakeReason, setMistakeReason] = useState("");
  const [reportingMistake, setReportingMistake] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cam = useCamera();
  const needCollect = stop.soTienThuHo > 0;
  const k = needCollect ? `THU ${Math.round(stop.soTienThuHo / 1000)}K` : "ĐÃ TRẢ ONLINE";

  const doorVietQrUrl = `https://img.vietqr.io/image/TCB-19038917693011-compact2.png?amount=${Math.max(
    0,
    Math.round(stop.soTienThuHo),
  )}&addInfo=${encodeURIComponent(`YFS ${stop.maDon}`)}&accountName=NGUYEN%20VU%20KHANH`;

  const handlePodFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      pushToast({ tone: "error", title: "Vui lòng chọn file ảnh hợp lệ (JPG/PNG)." });
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      pushToast({ tone: "error", title: "Dung lượng ảnh POD tối đa 15 MB." });
      return;
    }
    try {
      const { blob, previewUrl } = await compressPodBlob(file);
      setPhotoBlob(blob);
      setPhotoPreview(previewUrl);
      cam.stop();
      pushToast({ tone: "success", title: "Đã chuẩn hóa ảnh bằng chứng giao hàng (POD)" });
    } catch (err) {
      pushToast({
        tone: "error",
        title: err instanceof Error ? err.message : "Không xử lý được ảnh POD.",
      });
    }
  };

  const handleSnapCamera = async () => {
    const dataUrl = cam.snap();
    if (!dataUrl) return;
    try {
      const { blob, previewUrl } = await compressPodBlob(dataUrl);
      setPhotoBlob(blob);
      setPhotoPreview(previewUrl);
      cam.stop();
    } catch {
      setPhotoPreview(dataUrl);
      cam.stop();
    }
  };

  const executeDeliverSuccess = async () => {
    if (needCollect && !cash) {
      pushToast({ tone: "warning", title: "Vui lòng xác nhận khách đã thanh toán đủ số tiền đơn hàng." });
      return;
    }
    if (!photoPreview) {
      pushToast({ tone: "warning", title: "Bắt buộc chụp hoặc tải ảnh bằng chứng giao hàng (POD)." });
      return;
    }
    try {
      setSubmitting(true);
      let res: Record<string, unknown>;
      if (photoBlob) {
        const fd = new FormData();
        fd.append("file", photoBlob, `pod-${stop.maDon}.jpg`);
        fd.append("collectedMethod", needCollect ? collectedMethod : "ONLINE_PREPAID");
        if (transferRef.trim()) fd.append("transferRef", transferRef.trim());
        res = await api<Record<string, unknown>>(
          `/staff/orders/${encodeURIComponent(stop.maDon)}/deliver`,
          "POST",
          fd,
        );
      } else {
        res = await api<Record<string, unknown>>(
          `/staff/orders/${encodeURIComponent(stop.maDon)}/deliver`,
          "POST",
          {
            cashConfirmed: cash,
            podPhoto: photoPreview,
            collectedMethod: needCollect ? collectedMethod : "ONLINE_PREPAID",
            transferRef: transferRef.trim() || undefined,
          },
        );
      }
      setConfirmDeliverOpen(false);
      clearStopDraft();
      pushToast({
        tone: "success",
        title: `Đã hoàn tất giao đơn #${stop.maDon}`,
        detail: "Ảnh bằng chứng giao hàng (POD) đã được lưu bảo mật lên hệ thống.",
      });
      const mapped = mapOrderToStop(res);
      onSave({
        ...completeDelivery(stop, true, photoPreview),
        ...mapped,
        maDon: stop.maDon,
        status: "HOAN_TAT",
      });
    } catch (e: unknown) {
      pushToast({
        tone: "error",
        title: e instanceof Error ? e.message : "Lưu kết quả giao hàng thất bại",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeliverFailed = async () => {
    if (!reason) return;
    try {
      setSubmitting(true);
      const res = await api<Record<string, unknown>>(
        `/staff/orders/${encodeURIComponent(stop.maDon)}/delivery-failed`,
        "POST",
        {
          reason,
          note: FAIL_REASONS[reason],
        },
      );
      pushToast({ tone: "info", title: `Đã cập nhật trạng thái đơn #${stop.maDon}` });
      clearStopDraft();
      const mapped = res && typeof res === "object" ? mapOrderToStop(res) : null;
      onSave(
        mapped
          ? { ...failDelivery(stop, reason), ...mapped, maDon: stop.maDon, lyDo: reason }
          : failDelivery(stop, reason),
      );
    } catch (e: unknown) {
      pushToast({
        tone: "error",
        title: e instanceof Error ? e.message : "Cập nhật giao thất bại không thành công",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReportMistake = async () => {
    setReportingMistake(true);
    try {
      await api(`/staff/orders/${encodeURIComponent(stop.maDon)}/report-mistake`, "POST", {
        reason: mistakeReason.trim() || "Shipper báo lỡ bấm nhầm trạng thái Hoàn tất, nhờ Admin mở lại.",
      });
      pushToast({
        tone: "success",
        title: "Đã gửi yêu cầu mở lại đơn tới Chủ shop",
        detail: "Chủ shop sẽ kiểm tra và mở lại trạng thái Đang giao hàng cho bạn.",
      });
      setMistakeOpen(false);
      setMistakeReason("");
      onRefresh();
    } catch (e: unknown) {
      pushToast({
        tone: "error",
        title: e instanceof Error ? e.message : "Không gửi được báo cáo nhầm lẫn.",
      });
    } finally {
      setReportingMistake(false);
    }
  };

  const resolvedPodSrc = stop.podPhotoUrl ? catalogImage(stop.podPhotoUrl) : stop.podPhoto;

  return (
    <main className="flex flex-1 flex-col gap-4 p-4">
      <BackBar title={`Chi tiết đơn #${stop.maDon}`} onBack={onBack} />

      <div className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-lg font-bold text-foreground">{stop.khach}</p>
            <p className="font-mono text-xs text-muted-foreground">{stop.sdt}</p>
          </div>
          <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_UI[stop.status].cls}`}>
            {STATUS_UI[stop.status].label}
          </span>
        </div>

        <p className="text-sm text-muted-foreground">{stop.diaChi}</p>

        <div className="flex items-center justify-between rounded-lg bg-surface-muted px-3 py-2.5">
          <span className="text-xs font-semibold text-muted-foreground">
            {stop.status === "HOAN_TAT"
              ? stop.collectedViaVietQr
                ? "Đã thu qua VietQR Shop"
                : stop.soTienThuHo > 0
                  ? "Đã thu tiền mặt COD"
                  : "Thanh toán Online"
              : "Số tiền thu hộ COD"}
          </span>
          <span className="font-mono text-xl font-bold text-foreground">
            {stop.soTienThuHo > 0 ? vnd(stop.soTienThuHo) : "0 đ (Đã TT online)"}
          </span>
        </div>

        {/* Chi tiết sản phẩm trong kiện để đối chiếu khi cho khách xem hàng */}
        {stop.lines && stop.lines.length > 0 && (
          <div className="border-t border-border pt-2.5">
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground">
              <Package className="h-3.5 w-3.5" /> Sản phẩm trong kiện ({stop.lines.length} dòng)
            </p>
            <ul className="space-y-1 text-xs">
              {stop.lines.map((l, idx) => (
                <li key={l.lineId || `${l.sku}-${idx}`} className="flex justify-between gap-2">
                  <span>
                    {l.name}{" "}
                    <span className="text-muted-foreground">
                      ({l.colorName ? `${l.colorName} · ` : ""}Size {l.size || "Free"})
                    </span>
                  </span>
                  <span className="font-mono font-bold">×{l.quantity}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* CHẾ ĐỘ XEM LẠI ĐƠN ĐÃ HOÀN TẤT / HOÀN KHO */}
      {isFinished ? (
        <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Trạng thái quyết toán COD:</span>
            <span className="font-semibold text-foreground">
              {stop.soTienThuHo <= 0 || stop.collectedViaVietQr
                ? "Không phải nộp tiền mặt"
                : stop.settlementStatus
                  ? vnLabel(stop.settlementStatus)
                  : "Chưa nộp quyết toán cho Thu ngân"}
            </span>
          </div>

          {stop.status === "HOAN_TAT" && (
            <div className="space-y-2 pt-1">
              <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                Ảnh bằng chứng giao hàng (POD)
              </p>
              {resolvedPodSrc ? (
                <button
                  type="button"
                  onClick={() => setZoomPod(true)}
                  className="group relative block w-full overflow-hidden rounded-lg border border-border bg-surface-muted"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={resolvedPodSrc}
                    alt={`Ảnh bằng chứng giao hàng đơn ${stop.maDon}`}
                    className="max-h-72 w-full object-cover transition-transform group-hover:scale-[1.01]"
                  />
                  <span className="absolute bottom-2 right-2 rounded-md bg-primary/80 px-2.5 py-1 text-[11px] font-semibold text-primary-foreground">
                    Chạm để phóng to
                  </span>
                </button>
              ) : (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  Đơn hàng này được hoàn tất trước khi bật lưu trữ POD (không có ảnh đính kèm).
                </p>
              )}
            </div>
          )}

          {stop.sdt && (
            <a
              href={`tel:${stop.sdt}`}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface-muted text-sm font-semibold text-foreground"
            >
              <Phone className="h-4 w-4 text-success" /> Gọi lại người nhận ({maskPhone(stop.sdt)})
            </a>
          )}

          {stop.status === "HOAN_TAT" && !stop.settlementStatus && (
            <div className="border-t border-border pt-3">
              {!mistakeOpen ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setMistakeOpen(true)}
                  className="min-h-12 w-full gap-2 border-warning/50 text-xs font-semibold text-warning hover:bg-warning-subtle"
                >
                  <Flag className="h-4 w-4" />
                  Báo cáo bấm nhầm Hoàn tất / Nhờ Chủ shop mở lại
                </Button>
              ) : (
                <div className="space-y-2 rounded-lg border border-warning/40 bg-warning-subtle/50 p-3">
                  <p className="text-xs font-bold text-foreground">
                    Vì lý do chống gian lận COD &amp; điểm thành viên, chỉ Chủ shop mới có quyền mở lại đơn đã Hoàn tất.
                  </p>
                  <textarea
                    rows={2}
                    value={mistakeReason}
                    onChange={(e) => setMistakeReason(e.target.value)}
                    placeholder="Nhập lý do bấm nhầm (VD: Khách hẹn chiều nhận nhưng chạm nhầm nút)..."
                    className="w-full rounded-md border border-border bg-surface p-2 text-xs"
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={reportingMistake}
                      onClick={() => void handleReportMistake()}
                      className="flex-1 text-xs"
                    >
                      {reportingMistake ? "Đang gửi..." : "Gửi thông báo tới Chủ shop"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setMistakeOpen(false)}
                      className="text-xs"
                    >
                      Hủy
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {mode === "choose" && (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode("ok")}
                className="flex h-48 flex-col items-center justify-center gap-2 rounded-xl bg-success p-3 text-center text-base font-extrabold text-success-foreground shadow-sm"
              >
                <CheckCircle2 className="h-10 w-10" />
                GIAO THÀNH CÔNG ({k})
              </button>
              <button
                type="button"
                onClick={() => setMode("fail")}
                className="flex h-48 flex-col items-center justify-center gap-2 rounded-xl bg-warning p-3 text-center text-base font-extrabold text-primary-foreground shadow-sm"
              >
                <RotateCcw className="h-10 w-10" />
                GIAO THẤT BẠI / HẸN LẠI
              </button>
            </div>
          )}

          {mode === "ok" && (
            <div className="space-y-3.5 rounded-xl border-2 border-success bg-surface p-4">
              {needCollect && (
                <div className="space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                    1. Hình thức khách thanh toán {vnd(stop.soTienThuHo)}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCollectedMethod("TIEN_MAT");
                        setCash(false);
                      }}
                      className={`min-h-12 rounded-lg border-2 px-2.5 py-2 text-xs font-bold ${
                        collectedMethod === "TIEN_MAT"
                          ? "border-primary bg-accent-subtle text-foreground"
                          : "border-border bg-surface text-muted-foreground"
                      }`}
                    >
                      Khách trả Tiền mặt
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCollectedMethod("VIETQR_SHOP_TAI_CUA");
                        setCash(false);
                      }}
                      className={`min-h-12 rounded-lg border-2 px-2.5 py-2 text-xs font-bold ${
                        collectedMethod === "VIETQR_SHOP_TAI_CUA"
                          ? "border-primary bg-accent-subtle text-foreground"
                          : "border-border bg-surface text-muted-foreground"
                      }`}
                    >
                      Quét VietQR Shop tại cửa
                    </button>
                  </div>

                  {collectedMethod === "VIETQR_SHOP_TAI_CUA" && (
                    <div className="rounded-xl border border-border bg-surface-muted p-3 text-center space-y-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={doorVietQrUrl}
                        alt="VietQR thanh toán đơn hàng YoFaSo"
                        className="mx-auto h-48 w-auto rounded-md border border-border bg-white p-1.5 object-contain"
                      />
                      <p className="text-xs font-semibold">
                        Techcombank · <span className="font-mono font-bold">19038917693011</span> · NGUYEN VU KHANH
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        Số tiền: <b>{vnd(stop.soTienThuHo)}</b> · Nội dung: <b>YFS {stop.maDon}</b>
                      </p>
                      <input
                        value={transferRef}
                        onChange={(e) => setTransferRef(e.target.value)}
                        placeholder="Mã giao dịch ngân hàng (tùy chọn, VD: FT26...)"
                        className="h-10 w-full rounded-md border border-border bg-surface px-2.5 font-mono text-xs"
                      />
                    </div>
                  )}

                  <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg bg-success-subtle p-3 text-sm font-semibold text-foreground">
                    <input
                      type="checkbox"
                      checked={cash}
                      onChange={(e) => setCash(e.target.checked)}
                      className="h-6 w-6 accent-[var(--color-success)]"
                    />
                    <span>
                      {collectedMethod === "TIEN_MAT"
                        ? `Đã đếm và thu đủ ${vnd(stop.soTienThuHo)} tiền mặt từ khách`
                        : `Khách đã chuyển khoản thành công ${vnd(stop.soTienThuHo)} vào TK Shop`}
                    </span>
                  </label>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {needCollect ? "2." : "1."} Ảnh bằng chứng giao hàng (POD — lưu bảo mật R2)
                </p>
                <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-primary">
                  {photoPreview ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={photoPreview} alt="Ảnh POD" className="h-full w-full object-cover" />
                  ) : (
                    <>
                      <video
                        ref={cam.videoRef}
                        playsInline
                        muted
                        className={`h-full w-full object-cover ${cam.on ? "" : "hidden"}`}
                      />
                      {!cam.on && (
                        <div className="flex h-full flex-col items-center justify-center gap-1.5 text-primary-foreground">
                          <Camera className="h-10 w-10 text-accent" />
                          <span className="text-xs opacity-80">Chụp kiện hàng tại địa chỉ người nhận</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
                {cam.err && <p className="text-xs text-warning">{cam.err}</p>}

                <div className="grid grid-cols-2 gap-2">
                  {!photoPreview && !cam.on && (
                    <Button variant="outline" className="h-14 gap-1.5" onClick={() => void cam.start()}>
                      <Camera className="h-5 w-5" /> Mở camera
                    </Button>
                  )}
                  {!photoPreview && cam.on && (
                    <Button variant="outline" className="h-14 gap-1.5" onClick={() => void handleSnapCamera()}>
                      <Camera className="h-5 w-5" /> Chụp ảnh
                    </Button>
                  )}
                  {!photoPreview && (
                    <>
                      <Button
                        variant="outline"
                        className="h-14 gap-1.5"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload className="h-5 w-5" /> Chọn / Chụp file
                      </Button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => void handlePodFileChange(e)}
                      />
                    </>
                  )}
                  {photoPreview && (
                    <Button
                      variant="outline"
                      className="col-span-2 h-12"
                      onClick={() => {
                        setPhotoPreview(undefined);
                        setPhotoBlob(null);
                      }}
                    >
                      Chụp / Chọn lại ảnh POD khác
                    </Button>
                  )}
                </div>
              </div>

              <Button
                variant="success"
                className="h-14 w-full gap-2 text-base font-bold"
                disabled={(needCollect && !cash) || !photoPreview || submitting}
                onClick={() => setConfirmDeliverOpen(true)}
              >
                <PackageCheck className="h-5 w-5" />
                {submitting ? "ĐANG TẢI ẢNH POD & LƯU..." : "XÁC NHẬN HOÀN TẤT ĐƠN HÀNG"}
              </Button>
              <Button variant="ghost" className="h-12 w-full" onClick={() => setMode("choose")}>
                Quay lại
              </Button>
            </div>
          )}

          {mode === "fail" && (
            <div className="space-y-3 rounded-xl border-2 border-warning bg-surface p-4">
              <p className="text-sm font-bold">Chọn lý do chưa giao được</p>
              {(Object.keys(FAIL_REASONS) as FailReason[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={`flex min-h-14 w-full items-center rounded-lg border-2 px-3 text-left text-sm font-semibold ${
                    reason === r ? "border-warning bg-warning-subtle" : "border-border"
                  }`}
                >
                  {FAIL_REASONS[r]}
                </button>
              ))}
              <p className="text-xs text-muted-foreground">
                Lượt giao hiện tại: <b className="font-mono">{Math.min(MAX_ATTEMPTS, Math.max(1, stop.soLanGiao))}/{MAX_ATTEMPTS}</b>
                {reason && (stop.soLanGiao >= MAX_ATTEMPTS || reason === "TU_CHOI_NHAN") && (
                  <span className="ml-1 font-bold text-destructive">
                    → Đơn sẽ chuyển sang Hoàn trả về kho (Thủ kho sẽ nhận thông báo)
                  </span>
                )}
              </p>
              <Button
                className="h-14 w-full bg-warning text-sm font-bold text-primary-foreground hover:bg-warning/90"
                disabled={!reason || submitting}
                onClick={() => void handleDeliverFailed()}
              >
                {submitting ? "ĐANG LƯU..." : "LƯU TRẠNG THÁI & VỀ LỘ TRÌNH"}
              </Button>
              <Button variant="ghost" className="h-12 w-full" onClick={() => setMode("choose")}>
                Quay lại
              </Button>
            </div>
          )}
        </>
      )}

      {/* Hộp thoại xác nhận 2 lớp chống bấm nhầm Hoàn tất */}
      <ConfirmDialog
        open={confirmDeliverOpen}
        title={`Xác nhận đã giao thành công đơn #${stop.maDon}?`}
        description={
          <span>
            Người nhận: <strong>{stop.khach}</strong>.{" "}
            {needCollect
              ? collectedMethod === "TIEN_MAT"
                ? `Bạn xác nhận đang giữ ${vnd(stop.soTienThuHo)} tiền mặt để cuối ca nộp cho Thu ngân.`
                : `Khách đã quét VietQR ${vnd(stop.soTienThuHo)} vào thẳng tài khoản Shop.`
              : "Đơn đã thanh toán trước."}{" "}
            Sau khi chốt Hoàn tất, chỉ Chủ shop mới có quyền mở lại đơn.
          </span>
        }
        confirmLabel="Chốt Hoàn tất & Lưu POD"
        cancelLabel="Kiểm tra lại"
        tone="success"
        loading={submitting}
        onConfirm={() => void executeDeliverSuccess()}
        onClose={() => setConfirmDeliverOpen(false)}
      />

      {/* Xem phóng to ảnh POD */}
      {zoomPod && resolvedPodSrc && (
        <Dialog open onOpenChange={setZoomPod}>
          <DialogContent className="max-w-lg">
            <DialogTitle>Ảnh bằng chứng giao hàng (POD) — #{stop.maDon}</DialogTitle>
            <DialogDescription>
              Người nhận: {stop.khach} · Ảnh lưu bảo mật trên Cloudflare R2 Private
            </DialogDescription>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resolvedPodSrc}
              alt={`POD ${stop.maDon}`}
              className="max-h-[70vh] w-full rounded-lg border border-border object-contain bg-surface-muted"
            />
          </DialogContent>
        </Dialog>
      )}
    </main>
  );
}

/* ---------- End-of-shift Settlement (Tách rõ Nộp COD Thu ngân & Trả kiện hoàn về Kho) ---------- */
interface SettlementSummaryDto {
  shipperId: string;
  unsettledOrders: Array<{
    orderId: string;
    recipientName: string;
    collectAmount: number;
    deliveredAt?: string;
  }>;
  unsettledAmount: number;
  doorVietQrOrders: Array<{
    orderId: string;
    recipientName: string;
    collectAmount: number;
  }>;
  doorVietQrAmount: number;
  settlements: Array<{
    id: string;
    amount: number;
    orderCount: number;
    orderIds: string[];
    method: string;
    status: string;
    transferRef?: string;
    rejectReason?: string;
    createdAt: string;
    confirmedAt?: string;
    vietQrUrl?: string;
  }>;
  returnParcels: Array<{
    orderId: string;
    recipientName: string;
    reason?: string;
    returnPending: boolean | number;
  }>;
  bankInfo: {
    bankName: string;
    accountNumber: string;
    accountName: string;
    transferContent: string;
    vietQrUrl: string;
  };
}

function SettleView({
  onSettled,
  onBack,
}: {
  route: Stop[];
  onSettled: () => void;
  onBack: () => void;
}) {
  const { data, loading, reload } = useResource<SettlementSummaryDto>("/staff/shipper/settlement");
  const [settleDraft, setSettleDraft, { clear: clearSettleDraft }] = usePersistedState<{
    method: "TIEN_MAT" | "CHUYEN_KHOAN";
    transferRef: string;
    note: string;
  }>("shipper:settle", { method: "TIEN_MAT", transferRef: "", note: "" });
  const method = settleDraft.method;
  const transferRef = settleDraft.transferRef;
  const note = settleDraft.note;
  const setMethod = (next: "TIEN_MAT" | "CHUYEN_KHOAN") => setSettleDraft((p) => ({ ...p, method: next }));
  const setTransferRef = (next: string) => setSettleDraft((p) => ({ ...p, transferRef: next }));
  const setNote = (next: string) => setSettleDraft((p) => ({ ...p, note: next }));
  const [submitting, setSubmitting] = useState(false);
  const [downloadingQr, setDownloadingQr] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const unsettledOrders = data?.unsettledOrders ?? [];
  const unsettledAmount = Number(data?.unsettledAmount ?? 0);
  const doorQrOrders = data?.doorVietQrOrders ?? [];
  const doorQrAmount = Number(data?.doorVietQrAmount ?? 0);
  const history = data?.settlements ?? [];
  const returnParcels = data?.returnParcels ?? [];
  const pendingReturnsCount = returnParcels.filter((p) => Boolean(p.returnPending)).length;

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      pushToast({ tone: "success", title: `Đã sao chép ${label}` });
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      pushToast({ tone: "warning", title: "Trình duyệt không cho sao chép tự động." });
    }
  };

  /** Tải ảnh mã VietQR về thư viện máy để Shipper dùng 1 điện thoại mở App Ngân hàng quét ảnh từ thư viện. */
  const handleDownloadVietQr = async (qrUrl: string, filename: string) => {
    if (downloadingQr) return;
    setDownloadingQr(true);
    try {
      const resp = await fetch(qrUrl);
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      pushToast({
        tone: "success",
        title: "Đã lưu ảnh mã VietQR về điện thoại",
        detail: "Mở App Ngân hàng → Quét QR → Chọn ảnh từ thư viện để chuyển khoản nhanh.",
      });
    } catch {
      window.open(qrUrl, "_blank", "noopener,noreferrer");
    } finally {
      setDownloadingQr(false);
    }
  };

  const handleCreateSettlement = async () => {
    if (unsettledOrders.length === 0) return;
    setSubmitting(true);
    try {
      await api("/staff/shipper/settle", "POST", {
        method,
        transferRef: transferRef.trim() || undefined,
        note: note.trim() || undefined,
        orderIds: unsettledOrders.map((o) => o.orderId),
      });
      pushToast({
        tone: "success",
        title: "Đã tạo phiếu bàn giao COD gửi Thu ngân POS & Chủ shop",
        detail:
          method === "TIEN_MAT"
            ? "Hãy đưa tiền mặt trực tiếp cho Thu ngân kiểm đếm vào két POS."
            : "Thu ngân hoặc Chủ shop sẽ đối chiếu khoản chuyển khoản và bấm xác nhận.",
      });
      clearSettleDraft();
      reload();
      onSettled();
    } catch (e: unknown) {
      pushToast({
        tone: "error",
        title: e instanceof Error ? e.message : "Không thể tạo phiếu quyết toán COD",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex-1 space-y-4 p-4">
      <BackBar title="Quyết toán & Bàn giao cuối ca" onBack={onBack} />

      {loading && !data ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Đang tính toán dữ liệu quyết toán từ máy chủ…</p>
      ) : (
        <>
          {/* KHỐI A: BÀN GIAO TIỀN COD CHO THU NGÂN POS / CHỦ SHOP */}
          <section className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <div className="rounded-xl bg-primary p-4 text-primary-foreground">
              <p className="text-[11px] font-bold uppercase tracking-wider text-accent">
                Khối 1 · Tiền mặt COD đang giữ cần nộp Thu ngân
              </p>
              <p className="mt-1 font-mono text-3xl font-bold">{vnd(unsettledAmount)}</p>
              <p className="mt-1 text-xs opacity-85">
                Từ <b className="font-mono">{unsettledOrders.length}</b> đơn COD hoàn tất chưa lập phiếu bàn giao
              </p>
            </div>

            {doorQrOrders.length > 0 && (
              <div className="rounded-lg border border-info/30 bg-info-subtle px-3 py-2 text-xs text-info">
                Có <b className="font-mono">{doorQrOrders.length}</b> đơn ({vnd(doorQrAmount)}) khách đã quét{" "}
                <b>VietQR thẳng vào TK Shop</b> tại cửa — bạn không cần nộp lại tiền mặt các đơn này.
              </div>
            )}

            {unsettledOrders.length > 0 ? (
              <>
                <div className="rounded-lg border border-border divide-y divide-border">
                  <p className="bg-surface-muted px-3 py-2 text-[11px] font-bold uppercase text-muted-foreground">
                    Chi tiết đơn COD chờ nộp ({unsettledOrders.length} đơn)
                  </p>
                  {unsettledOrders.map((o) => (
                    <div key={o.orderId} className="flex items-center justify-between px-3 py-2 text-xs">
                      <div>
                        <span className="font-mono font-bold text-foreground">#{o.orderId}</span>
                        <span className="ml-2 text-muted-foreground">{o.recipientName}</span>
                      </div>
                      <span className="font-mono font-bold text-foreground">
                        {vnd(Number(o.collectAmount))}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 pt-1">
                  <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                    Chọn hình thức bàn giao tiền COD
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMethod("TIEN_MAT")}
                      className={`min-h-12 rounded-lg border-2 px-3 py-2 text-xs font-bold ${
                        method === "TIEN_MAT"
                          ? "border-primary bg-accent-subtle text-foreground"
                          : "border-border bg-surface text-muted-foreground"
                      }`}
                    >
                      Đưa tiền mặt cho Thu ngân POS
                    </button>
                    <button
                      type="button"
                      onClick={() => setMethod("CHUYEN_KHOAN")}
                      className={`min-h-12 rounded-lg border-2 px-3 py-2 text-xs font-bold ${
                        method === "CHUYEN_KHOAN"
                          ? "border-primary bg-accent-subtle text-foreground"
                          : "border-border bg-surface text-muted-foreground"
                      }`}
                    >
                      Chuyển khoản về TK Shop
                    </button>
                  </div>
                </div>

                {/* KỊCH BẢN 3: Shipper dùng 1 điện thoại chuyển khoản nộp tổng COD */}
                {method === "CHUYEN_KHOAN" && data?.bankInfo && (
                  <div className="space-y-2.5 rounded-xl border border-accent bg-surface-muted p-3.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                      <QrCode className="h-4 w-4 text-accent-hover" />
                      <span>Mã VietQR nộp COD về Tài khoản Shop</span>
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={data.bankInfo.vietQrUrl}
                      alt="Mã VietQR nộp tiền COD về Shop"
                      className="mx-auto h-52 w-auto rounded-lg border border-border bg-white p-2 object-contain"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={downloadingQr}
                      onClick={() =>
                        void handleDownloadVietQr(
                          data.bankInfo.vietQrUrl,
                          `VietQR-QuyetToan-COD-${unsettledAmount}.png`,
                        )
                      }
                      className="h-11 w-full gap-2 text-xs font-bold"
                    >
                      <Download className="h-4 w-4" />
                      {downloadingQr
                        ? "Đang lưu ảnh QR..."
                        : "Tải ảnh mã QR về máy (mở App Ngân hàng chọn từ Thư viện)"}
                    </Button>

                    <div className="space-y-1.5 rounded-lg border border-border bg-surface p-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Ngân hàng:</span>
                        <b>{data.bankInfo.bankName}</b>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Số tài khoản:</span>
                        <button
                          type="button"
                          onClick={() => void copyText("Số tài khoản", data.bankInfo.accountNumber)}
                          className="inline-flex items-center gap-1 font-mono font-bold text-accent-hover"
                        >
                          {data.bankInfo.accountNumber}
                          {copiedField === "Số tài khoản" ? (
                            <Check className="h-3.5 w-3.5 text-success" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Nội dung CK:</span>
                        <button
                          type="button"
                          onClick={() => void copyText("Nội dung CK", data.bankInfo.transferContent)}
                          className="inline-flex items-center gap-1 font-mono font-bold text-foreground"
                        >
                          {data.bankInfo.transferContent}
                          {copiedField === "Nội dung CK" ? (
                            <Check className="h-3.5 w-3.5 text-success" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <p className="text-[11px] text-muted-foreground">
                      Mẹo tại quầy: sau khi bấm gửi phiếu bên dưới, Thu ngân trên máy POS cũng có nút{" "}
                      <b>Hiện mã VietQR trên màn hình POS</b> để bạn giơ điện thoại quét trực tiếp.
                    </p>

                    <input
                      value={transferRef}
                      onChange={(e) => setTransferRef(e.target.value)}
                      placeholder="Nhập mã giao dịch CK (tùy chọn, VD: FT26...)"
                      className="h-11 w-full rounded-lg border border-border bg-surface px-3 font-mono text-xs"
                    />
                  </div>
                )}

                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ghi chú bàn giao ca (tùy chọn)…"
                  className="h-11 w-full rounded-lg border border-border bg-surface px-3 text-xs"
                />

                <Button
                  variant="success"
                  className="h-14 w-full gap-2 text-sm font-bold"
                  disabled={submitting}
                  onClick={() => void handleCreateSettlement()}
                >
                  <Undo2 className="h-5 w-5" />
                  {submitting
                    ? "ĐANG TẠO PHIẾU QUYẾT TOÁN..."
                    : `GỬI PHIẾU NỘP ${vnd(unsettledAmount)} (${vnLabel(method).toUpperCase()})`}
                </Button>
              </>
            ) : (
              <p className="flex items-center gap-2 rounded-lg bg-success-subtle px-3 py-3 text-xs font-semibold text-success">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                Không còn khoản tiền mặt COD nào tồn đọng chưa lập phiếu bàn giao.
              </p>
            )}

            {/* Lịch sử phiếu quyết toán COD bền vững (không mất khi F5) */}
            {history.length > 0 && (
              <div className="space-y-2 border-t border-border pt-3">
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Trạng thái các phiếu bàn giao COD đã gửi
                </p>
                {history.slice(0, 8).map((s) => {
                  const isConfirmed = s.status === "DA_QUYET_TOAN";
                  const isRejected = s.status === "TU_CHOI";
                  return (
                    <div key={s.id} className="rounded-lg border border-border bg-surface-muted p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-foreground">
                          #{s.id} · {vnd(Number(s.amount))}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isConfirmed
                              ? "bg-success-subtle text-success"
                              : isRejected
                                ? "bg-danger-subtle text-destructive"
                                : "bg-warning-subtle text-warning"
                          }`}
                        >
                          {vnLabel(s.status)}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Hình thức: <b>{vnLabel(s.method)}</b> · {s.orderCount} đơn ({(s.orderIds || []).map((id) => `#${id}`).join(", ")})
                      </p>
                      {isRejected && s.rejectReason && (
                        <p className="text-[11px] font-semibold text-destructive">
                          Lý do từ chối: {s.rejectReason}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* KHỐI B: BÀN GIAO KIỆN HÀNG HOÀN VẬT LÝ VỀ THỦ KHO (TÁCH BIỆT KHỎI THU NGÂN) */}
          <section className="space-y-2.5 rounded-xl border border-border bg-surface p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-foreground">
                  Khối 2 · Trả kiện hàng hoàn vật lý cho Thủ kho
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Kiện giao thất bại phải mang về quầy Điều phối Kho (không giao cho Thu ngân)
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-bold ${
                  pendingReturnsCount > 0
                    ? "bg-danger-subtle text-destructive"
                    : "bg-success-subtle text-success"
                }`}
              >
                {pendingReturnsCount} chờ trả kho
              </span>
            </div>

            {returnParcels.length === 0 ? (
              <p className="text-xs text-muted-foreground">Không có kiện hàng hoàn nào phát sinh.</p>
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {returnParcels.map((r) => {
                  const waitingWarehouse = Boolean(r.returnPending);
                  return (
                    <div key={r.orderId} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-foreground">
                          #{r.orderId} · <span className="font-sans font-medium">{r.recipientName}</span>
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {r.reason || "Quá số lần giao / Khách từ chối nhận"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          waitingWarehouse
                            ? "bg-warning-subtle text-warning"
                            : "bg-success-subtle text-success"
                        }`}
                      >
                        {waitingWarehouse ? "Chờ kho kiểm nhận" : "Kho đã tiếp nhận"}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
            {pendingReturnsCount > 0 && (
              <p className="flex items-start gap-1.5 rounded-lg bg-warning-subtle p-2.5 text-[11px] font-medium text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Vui lòng mang {pendingReturnsCount} kiện hoàn trên về bàn giao cho Thủ kho quét mã kiểm định tại tab{" "}
                  <b>Tiếp nhận hàng hoàn</b>.
                </span>
              </p>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function BackBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="flex items-center gap-2.5">
      <Button variant="outline" className="h-12 w-12 shrink-0" onClick={onBack} aria-label="Quay lại">
        <ArrowRight className="h-5 w-5 rotate-180" />
      </Button>
      <h1 className="text-base font-extrabold tracking-tight">{title}</h1>
    </div>
  );
}
