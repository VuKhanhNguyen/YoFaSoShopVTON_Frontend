// Quy tắc giao vận chặng cuối (UC_SHIP_STATUS, UC_SHIP_COD, UC_LOG_RETURN) đồng bộ CSDL DonHang.
export type ShipStatus = "DANG_GIAO_HANG" | "HOAN_TAT" | "HEN_LAI" | "HOAN_TRA";
export type FailReason = "KHONG_NGHE_MAY" | "HEN_GIAO_LAI" | "TU_CHOI_NHAN";

export interface StopLine {
  lineId?: string;
  sku?: string;
  name: string;
  size?: string;
  colorName?: string;
  quantity: number;
  unitPrice?: number;
}

export interface Stop {
  maDon: string;
  khach: string;
  sdt: string;
  diaChi: string;
  soTienThuHo: number;
  ghiChu: string;
  soLanGiao: number;
  status: ShipStatus;
  paymentMethod?: string;
  paymentStatus?: string;
  podPhoto?: string;
  podPhotoUrl?: string | null;
  hasPodPhoto?: boolean;
  collectedViaVietQr?: boolean;
  collectedMethod?: string;
  settlementStatus?: string;
  placedAt?: string;
  updatedAt?: string;
  lines?: StopLine[];
  lyDo?: FailReason;
}

export const MAX_ATTEMPTS = 3;

export const FAIL_REASONS: Record<FailReason, string> = {
  KHONG_NGHE_MAY: "Gọi 3 cuộc không nghe máy",
  HEN_GIAO_LAI: "Khách đi vắng hẹn giao lại",
  TU_CHOI_NHAN: "Khách đổi ý từ chối nhận",
};

export const maskPhone = (p: string) =>
  !p || p.length < 7 ? p || "Chưa có SĐT" : `${p.slice(0, 4)}.***.${p.slice(-3)}`;
export const mapsUrl = (addr: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`;

/** Chuyển đổi dữ liệu đơn hàng từ CSDL (cả /staff/orders và /staff/shipper/pending-parcels) sang Stop. */
export function mapOrderToStop(o: Record<string, unknown>): Stop {
  const maDon = String(o.orderId || o.id || o.maDon || "").trim();
  const khach = String(o.recipientName || o.receiver || o.khach || "Khách hàng");
  const sdt = String(o.phone || o.sdt || "");
  const diaChi = String(o.address || o.diaChi || "");
  const soTienThuHo = Number(o.collectAmount ?? o.cod ?? o.soTienThuHo ?? 0);
  const paymentMethod = String(o.paymentMethod || o.payment || "");
  const isOnlinePrepaid = paymentMethod.includes("VIETQR");
  const ghiChu = String(
    o.orderNote ||
      o.ghiChu ||
      o.note ||
      (isOnlinePrepaid ? "Đã thanh toán online" : "Cho xem hàng, không cho thử"),
  );
  const soLanGiao = Number(o.deliveryAttempts ?? o.soLanGiao ?? 0);

  let status: ShipStatus = "DANG_GIAO_HANG";
  if (o.status === "HOAN_TAT") status = "HOAN_TAT";
  else if (o.status === "TRA_HANG" || o.status === "HOAN_TRA") status = "HOAN_TRA";
  else if (o.status === "DANG_GIAO_HANG") {
    // SoLanGiao = 1 là lần xuất kho đầu tiên; > 1 hoặc ghi chú hẹn lại là đơn hẹn giao lại
    if (ghiChu.includes("Hẹn") || ghiChu.includes("không nghe máy") || soLanGiao > 1) {
      status = "HEN_LAI";
    } else {
      status = "DANG_GIAO_HANG";
    }
  }

  const rawLines = Array.isArray(o.lines) ? o.lines : Array.isArray(o.items) ? o.items : [];
  const lines: StopLine[] = rawLines.map((raw: Record<string, unknown>) => ({
    lineId: raw.lineId ? String(raw.lineId) : undefined,
    sku: raw.sku ? String(raw.sku) : undefined,
    name: String(raw.name || raw.ten || raw.productName || "Sản phẩm"),
    size: raw.size ? String(raw.size) : undefined,
    colorName: String(raw.colorName || raw.mau || ""),
    quantity: Number(raw.quantity ?? raw.qty ?? 1),
    unitPrice: raw.unitPrice !== undefined ? Number(raw.unitPrice) : undefined,
  }));

  return {
    maDon,
    khach,
    sdt,
    diaChi,
    soTienThuHo,
    ghiChu,
    soLanGiao,
    status,
    paymentMethod,
    paymentStatus: o.paymentStatus ? String(o.paymentStatus) : undefined,
    podPhotoUrl: o.podPhotoUrl ? String(o.podPhotoUrl) : null,
    hasPodPhoto: Boolean(o.hasPodPhoto || o.podPhotoUrl),
    collectedViaVietQr: Boolean(o.collectedViaVietQr),
    collectedMethod: o.collectedMethod ? String(o.collectedMethod) : undefined,
    settlementStatus: o.settlementStatus ? String(o.settlementStatus) : undefined,
    placedAt: o.placedAt ? String(o.placedAt) : o.createdAt ? String(o.createdAt) : undefined,
    updatedAt: o.updatedAt ? String(o.updatedAt) : undefined,
    lines,
  };
}

export type ScanOutcome =
  | { kind: "added"; stop: Stop }
  | { kind: "duplicate" }
  | { kind: "unknown" };

export function scanParcel(route: Stop[], pending: Stop[], code: string): ScanOutcome {
  const c = code.trim().toUpperCase();
  if (route.some((r) => r.maDon === c)) return { kind: "duplicate" };
  const p = pending.find((x) => x.maDon === c);
  return p ? { kind: "added", stop: { ...p } } : { kind: "unknown" };
}

/** Giao thành công: bắt buộc xác nhận thu đủ COD (nếu có) và ảnh POD. */
export function completeDelivery(
  stop: Stop,
  cashConfirmed: boolean,
  podPhoto: string | undefined,
): Stop {
  if (stop.soTienThuHo > 0 && !cashConfirmed) throw new Error("Chưa xác nhận thu đủ COD");
  if (!podPhoto) throw new Error("Thiếu ảnh bằng chứng giao hàng");
  return { ...stop, status: "HOAN_TAT", soLanGiao: stop.soLanGiao + 1, podPhoto };
}

/** Giao thất bại: khớp backend — đủ 3 lần hoặc khách từ chối → hoàn trả ngay; ngược lại tăng SoLanGiao và hẹn giao lại. */
export function failDelivery(stop: Stop, lyDo: FailReason): Stop {
  const shouldReturn = stop.soLanGiao >= MAX_ATTEMPTS || lyDo === "TU_CHOI_NHAN";
  const soLanGiao = shouldReturn ? stop.soLanGiao : stop.soLanGiao + 1;
  const status: ShipStatus = shouldReturn ? "HOAN_TRA" : "HEN_LAI";
  return { ...stop, soLanGiao, status, lyDo };
}

export function settlement(route: Stop[]) {
  const active = route.filter((r) => r.status === "DANG_GIAO_HANG" || r.status === "HEN_LAI");
  const done = route.filter((r) => r.status === "HOAN_TAT");
  return {
    total: route.length,
    activeCount: active.length,
    delivered: done.length,
    codRemaining: active.reduce((t, r) => t + r.soTienThuHo, 0),
    codCollected: done
      .filter((r) => !r.collectedViaVietQr)
      .reduce((t, r) => t + r.soTienThuHo, 0),
    codExpected: route.reduce((t, r) => t + r.soTienThuHo, 0),
    returns: route.filter((r) => r.status === "HOAN_TRA").length,
    rescheduled: route.filter((r) => r.status === "HEN_LAI").length,
    pending: route.filter((r) => r.status === "DANG_GIAO_HANG").length,
  };
}
