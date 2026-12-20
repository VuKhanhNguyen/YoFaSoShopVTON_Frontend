"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Truck,
  Undo2,
  Unlock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  STAFF_ROLE_LABELS,
  type AdminStaff,
  type AuditEntry,
  type StaffRole,
} from "@/lib/admin";
import { vnd } from "@/lib/pos";
import { InventoryAuditReview } from "./inventory-audit-review";
import { DaNangAreaPicker } from "./danang-area-picker";
import { PrintStockSlip } from "@/components/warehouse/print-slip";
import { api, ApiError } from "@/lib/api";
import { pushToast } from "@/lib/feedback";
import { vnLabel } from "@/lib/vietnamese-labels";
import { matchesAny } from "@/lib/search";
import { Badge, Field, PageHeading, SubTabs, TablePagination, inputClass } from "./shared";

type View = "shift" | "stock" | "staff" | "logs";

export interface RealShift {
  shiftId: string;
  cashierId: string;
  cashierName: string;
  openedAt: string;
  closedAt?: string;
  openingCash: number;
  cashSales?: number;
  vietQrSales?: number;
  codCashIn?: number;
  codSettlementCount?: number;
  otherCashIn?: number;
  cashRefunds?: number;
  otherCashOut?: number;
  cashMovements?: Array<{
    id: string;
    type: string;
    category: string;
    amount: number;
    orderId?: string | null;
    reason: string;
    createdAt?: string;
  }>;
  editedPaymentOrders?: Array<{
    orderId: string;
    recipientName?: string;
    paymentMethod?: string;
    orderNote?: string;
    total?: number;
  }>;
  expectedCash?: number;
  countedCash?: number;
  status: string;
  note?: string;
}

export interface AdminCodSettlement {
  id: string;
  shipperId: string;
  shipperName: string;
  method: string;
  amount: number;
  orderCount?: number;
  transferRef?: string;
  orderIds: string[];
  status: string;
  note?: string;
  rejectReason?: string;
  shiftId?: string;
  createdAt?: string;
  confirmedAt?: string;
}

export interface DamagedInventoryItem {
  id: string;
  movementId?: string;
  orderId?: string;
  variantId: string;
  sku?: string;
  productName: string;
  colorName?: string;
  size?: string;
  quantity: number;
  disposition: string;
  note?: string;
  resolutionNote?: string;
  recoveredAmount?: number;
  recordedAt?: string;
  resolvedAt?: string;
}

export interface RealMovement {
  movementId: string;
  variantId: string;
  productName: string;
  size: string;
  color: string;
  type: string;
  delta: number;
  quantity?: number;
  beforeStock: number;
  afterStock: number;
  referenceId?: string;
  reason?: string;
  performerId?: string;
  performerName?: string;
  createdAt: string;
}

export interface RealStaffUser {
  userId: string;
  username: string;
  fullName: string;
  phone: string;
  email: string;
  gender: string;
  status: "HOAT_DONG" | "KHOA_TAM_THOI" | string;
  roles: Array<{ roleId: string; name: string; label: string }>;
  address?: string;
  serviceAreas?: string;
}

export interface CarrierPartner {
  id: string;
  name: string;
  serviceType: "NOI_TINH" | "LIEN_TINH" | "TOAN_QUOC" | string;
  contactPhone?: string;
  trackingUrlTemplate?: string;
  active: boolean;
  totalOrders?: number;
  activeOrders?: number;
}

const ROLE_OPTIONS = [
  { id: "VT003", role: "ROLE_STAFF_CASHIER", label: "Thu ngân bán lẻ POS" },
  { id: "VT004", role: "ROLE_STAFF_WAREHOUSE", label: "Nhân viên kho / điều phối" },
  { id: "VT005", role: "ROLE_STAFF_SHIPPER", label: "Nhân viên giao vận" },
  { id: "VT001", role: "ROLE_SHOP_ADMIN", label: "Chủ shop / Quản trị viên" },
];

export function Governance({
  logs,
  log,
  initialView,
}: {
  staff?: AdminStaff[];
  setStaff?: (staff: AdminStaff[]) => void;
  logs: AuditEntry[];
  log: (action: string, reason: string) => void;
  initialView?: View;
}) {
  const [view, setView] = useState<View>(initialView || "shift");
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!initialView) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setView(initialView);
    });
    return () => {
      active = false;
    };
  }, [initialView]);

  // Real MySQL Staff state + Sub-tab Đối tác vận chuyển 3PL
  const [staffSubTab, setStaffSubTab] = useState<"internal" | "carriers">("internal");
  const [staffList, setStaffList] = useState<RealStaffUser[]>([]);
  const [carriers, setCarriers] = useState<CarrierPartner[]>([]);
  const [loadingCarriers, setLoadingCarriers] = useState(false);
  const [carrierModalOpen, setCarrierModalOpen] = useState(false);
  const [editingCarrier, setEditingCarrier] = useState<CarrierPartner | null>(null);
  const [carrierName, setCarrierName] = useState("");
  const [carrierServiceType, setCarrierServiceType] = useState<"NOI_TINH" | "LIEN_TINH" | "TOAN_QUOC">("TOAN_QUOC");
  const [carrierPhone, setCarrierPhone] = useState("");
  const [carrierTrackingTpl, setCarrierTrackingTpl] = useState("");
  const [savingCarrier, setSavingCarrier] = useState(false);
  const [deleteCarrierTarget, setDeleteCarrierTarget] = useState<CarrierPartner | null>(null);
  const [carrierSearch, setCarrierSearch] = useState("");
  const [carrierStatusFilter, setCarrierStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [carrierPage, setCarrierPage] = useState(1);
  const CARRIER_PAGE_SIZE = 10;
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [staffSearch, setStaffSearch] = useState("");
  const [staffPage, setStaffPage] = useState(1);
  const STAFF_PAGE_SIZE = 10;
  const [staffDetailModal, setStaffDetailModal] = useState<RealStaffUser | null>(null);

  // Real MySQL Shifts state
  const [shifts, setShifts] = useState<RealShift[]>([]);
  const [loadingShifts, setLoadingShifts] = useState(false);
  const [shiftPage, setShiftPage] = useState(1);
  const SHIFT_PAGE_SIZE = 10;
  const [shiftFilter, setShiftFilter] = useState("ALL");
  const [shiftCashierFilter, setShiftCashierFilter] = useState("ALL");
  const [shiftDetailModal, setShiftDetailModal] = useState<RealShift | null>(null);
  const [approvingShift, setApprovingShift] = useState(false);
  const [rejectingShift, setRejectingShift] = useState(false);

  // Real MySQL Inventory Movements state
  const [movements, setMovements] = useState<RealMovement[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(false);
  const [movementPage, setMovementPage] = useState(1);
  const MOVEMENT_PAGE_SIZE = 10;
  const [movementSearch, setMovementSearch] = useState("");
  const [movementTypeFilter, setMovementTypeFilter] = useState("ALL");
  const [movementDetailModal, setMovementDetailModal] = useState<RealMovement | null>(null);

  // COD Settlements (Shipper -> POS / Admin)
  const [codSettlements, setCodSettlements] = useState<AdminCodSettlement[]>([]);
  const [loadingCodSettlements, setLoadingCodSettlements] = useState(false);
  const [processingSettlementId, setProcessingSettlementId] = useState<string | null>(null);
  const [codPage, setCodPage] = useState(1);
  const COD_PAGE_SIZE = 8;

  // Damaged / Liquidation Inventory state
  const [damagedItems, setDamagedItems] = useState<DamagedInventoryItem[]>([]);
  const [loadingDamaged, setLoadingDamaged] = useState(false);
  const [damagedPage, setDamagedPage] = useState(1);
  const DAMAGED_PAGE_SIZE = 8;
  const [damagedModalItem, setDamagedModalItem] = useState<DamagedInventoryItem | null>(null);
  const [damagedAction, setDamagedAction] = useState<"PHUC_HOI_TON_KHO" | "DA_THANH_LY" | "DA_XUAT_HUY">("PHUC_HOI_TON_KHO");
  const [damagedRecoveredAmount, setDamagedRecoveredAmount] = useState("");
  const [damagedNote, setDamagedNote] = useState("");
  const [resolvingDamaged, setResolvingDamaged] = useState(false);

  // Audit Logs state
  const [realLogs, setRealLogs] = useState<AuditEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logPage, setLogPage] = useState(1);
  const LOG_PAGE_SIZE = 10;
  const [logDetailModal, setLogDetailModal] = useState<AuditEntry | null>(null);

  // CRUD Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<RealStaffUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RealStaffUser | null>(null);
  const [statusTarget, setStatusTarget] = useState<RealStaffUser | null>(null);
  const [otpResetTarget, setOtpResetTarget] = useState<RealStaffUser | null>(null);

  // Form states for Add Staff
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newFullName, setNewFullName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newRoleId, setNewRoleId] = useState("VT003");
  const [newServiceAreas, setNewServiceAreas] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Form states for Edit Staff
  const [editFullName, setEditFullName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editGender, setEditGender] = useState("NAM");
  const [editRoleId, setEditRoleId] = useState("VT003");
  const [editServiceAreas, setEditServiceAreas] = useState("");

  // OTP Reset Password states for Staff
  const [otpRequestId, setOtpRequestId] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [staffNewPassword, setStaffNewPassword] = useState("");
  const [showStaffNewPassword, setShowStaffNewPassword] = useState(false);
  const [staffConfirmPassword, setStaffConfirmPassword] = useState("");
  const [showStaffConfirmPassword, setShowStaffConfirmPassword] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpResetError, setOtpResetError] = useState("");
  const [resettingPassword, startResetTransition] = useTransition();

  // Load Real Staff from MySQL
  const loadStaff = async () => {
    setLoadingStaff(true);
    try {
      const data = await api<RealStaffUser[]>("/admin/users?role=STAFF");
      if (Array.isArray(data)) {
        setStaffList(data);
      }
    } catch (err) {
      console.warn("Could not load staff list:", err);
    } finally {
      setLoadingStaff(false);
    }
  };

  // Load Real Shifts from MySQL
  const loadShifts = async () => {
    setLoadingShifts(true);
    try {
      const data = await api<RealShift[]>("/admin/shifts");
      if (Array.isArray(data)) setShifts(data);
    } catch (err) {
      console.warn("Could not load real shifts:", err);
    } finally {
      setLoadingShifts(false);
    }
  };

  // Load Real Inventory Movements from MySQL
  const loadMovements = async () => {
    setLoadingMovements(true);
    try {
      const data = await api<RealMovement[]>("/admin/inventory/movements");
      if (Array.isArray(data)) setMovements(data);
    } catch (err) {
      console.warn("Could not load real inventory movements:", err);
    } finally {
      setLoadingMovements(false);
    }
  };

  const loadCodSettlements = async () => {
    setLoadingCodSettlements(true);
    try {
      const data = await api<AdminCodSettlement[]>("/pos/cod-settlements");
      if (Array.isArray(data)) setCodSettlements(data);
    } catch (err) {
      console.warn("Could not load COD settlements:", err);
    } finally {
      setLoadingCodSettlements(false);
    }
  };

  const loadDamagedItems = async () => {
    setLoadingDamaged(true);
    try {
      const data = await api<DamagedInventoryItem[]>("/staff/inventory/damaged");
      if (Array.isArray(data)) setDamagedItems(data);
    } catch (err) {
      console.warn("Could not load damaged inventory:", err);
    } finally {
      setLoadingDamaged(false);
    }
  };

  const handleConfirmCodSettlement = async (s: AdminCodSettlement) => {
    setProcessingSettlementId(s.id);
    try {
      await api(`/pos/cod-settlements/${encodeURIComponent(s.id)}/confirm`, "POST", {
        method: s.method === "CHUYEN_KHOAN" ? "CHUYEN_KHOAN" : "TIEN_MAT",
        note: "Chủ shop xác nhận đối soát tiền COD từ Shipper",
      });
      pushToast({
        tone: "success",
        title: `Đã xác nhận thu ${vnd(Number(s.amount || 0))} từ ${s.shipperName}`,
      });
      log(`Xác nhận phiếu COD ${s.id}`, `${s.shipperName} · ${vnLabel(s.method)}`);
      await Promise.all([loadCodSettlements(), loadShifts()]);
    } catch (err) {
      pushToast({
        tone: "error",
        title: err instanceof Error ? err.message : "Không thể xác nhận phiếu COD",
      });
    } finally {
      setProcessingSettlementId(null);
    }
  };

  const handleRejectCodSettlement = async (s: AdminCodSettlement) => {
    setProcessingSettlementId(s.id);
    try {
      await api(`/pos/cod-settlements/${encodeURIComponent(s.id)}/reject`, "POST", {
        note: "Chủ shop yêu cầu Shipper kiểm tra lại số tiền / chứng từ bàn giao",
      });
      pushToast({
        tone: "warning",
        title: `Đã từ chối phiếu COD ${s.id}`,
        detail: "Các đơn trong phiếu đã được mở khóa để Shipper lập lại phiếu quyết toán.",
      });
      log(`Từ chối phiếu COD ${s.id}`, s.shipperName);
      await loadCodSettlements();
    } catch (err) {
      pushToast({
        tone: "error",
        title: err instanceof Error ? err.message : "Không thể từ chối phiếu COD",
      });
    } finally {
      setProcessingSettlementId(null);
    }
  };

  const handleResolveDamaged = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!damagedModalItem) return;
    if (damagedAction === "DA_XUAT_HUY" && !damagedNote.trim()) {
      pushToast({ tone: "error", title: "Vui lòng nhập lý do xuất hủy hàng lỗi." });
      return;
    }
    const resolvedNote =
      damagedNote.trim() ||
      (damagedAction === "PHUC_HOI_TON_KHO"
        ? "Đã giặt ủi / gắn tem đạt chuẩn, phục hồi tồn kho bán"
        : "Đã xác nhận thanh lý hàng lỗi");
    setResolvingDamaged(true);
    try {
      await api(`/admin/inventory/damaged/${encodeURIComponent(damagedModalItem.id)}/resolve`, "POST", {
        action: damagedAction,
        recoveredAmount:
          damagedAction === "DA_THANH_LY" ? Number(damagedRecoveredAmount || 0) : 0,
        note: resolvedNote,
      });
      pushToast({
        tone: "success",
        title: `Đã xử lý hàng lỗi: ${vnLabel(damagedAction)}`,
        detail: `${damagedModalItem.productName} (×${damagedModalItem.quantity})`,
      });
      log(
        `Xử lý kho hàng lỗi ${damagedModalItem.id}`,
        `${vnLabel(damagedAction)} · ${damagedModalItem.productName}`
      );
      setDamagedModalItem(null);
      setDamagedRecoveredAmount("");
      setDamagedNote("");
      await Promise.all([loadDamagedItems(), loadMovements()]);
    } catch (err) {
      pushToast({
        tone: "error",
        title: err instanceof Error ? err.message : "Không thể xử lý hồ sơ hàng lỗi.",
      });
    } finally {
      setResolvingDamaged(false);
    }
  };

  // Load Real Audit Logs from MySQL
  const loadAuditLogs = async () => {
    setLoadingLogs(true);
    try {
      const data = await api<AuditEntry[]>("/admin/audit-logs");
      if (Array.isArray(data)) setRealLogs(data);
    } catch (err) {
      console.warn("Could not load real audit logs:", err);
    } finally {
      setLoadingLogs(false);
    }
  };

  // Approve Shift
  const handleApproveShift = async (s: RealShift) => {
    setApprovingShift(true);
    try {
      await api(`/admin/shifts/${s.shiftId}/approve`, "POST", {});
      pushToast({
        tone: "success",
        title: `Đã duyệt đóng ca ${s.shiftId} của thu ngân ${s.cashierName}!`,
        detail: `Tiền mặt nộp két: ${vnd(s.countedCash ?? s.openingCash)}`,
      });
      log(`Duyệt kết ca ${s.shiftId}`, `Thu ngân: ${s.cashierName}`);
      await loadShifts();
      if (shiftDetailModal?.shiftId === s.shiftId) {
        setShiftDetailModal(null);
      }
    } catch (err: unknown) {
      pushToast({
        tone: "error",
        title: "Phê duyệt kết ca thất bại",
        detail: err instanceof Error ? err.message : "Có lỗi xảy ra khi duyệt ca",
      });
    } finally {
      setApprovingShift(false);
    }
  };

  // Reject / Request Recount Shift
  const handleRejectShift = async (s: RealShift) => {
    setRejectingShift(true);
    try {
      await api(`/admin/shifts/${s.shiftId}/reject`, "POST", {});
      pushToast({
        tone: "warning",
        title: `Đã yêu cầu đếm lại ca ${s.shiftId}!`,
        detail: "Ca làm việc đã được mở lại để thu ngân kiểm đếm lại sổ tiền mặt.",
      });
      log(`Yêu cầu đếm lại ca ${s.shiftId}`, `Thu ngân: ${s.cashierName}`);
      await loadShifts();
      if (shiftDetailModal?.shiftId === s.shiftId) {
        setShiftDetailModal(null);
      }
    } catch (err: unknown) {
      pushToast({
        tone: "error",
        title: "Yêu cầu đếm lại thất bại",
        detail: err instanceof Error ? err.message : "Có lỗi xảy ra",
      });
    } finally {
      setRejectingShift(false);
    }
  };

  useEffect(() => {
    let active = true;
    api<RealStaffUser[]>("/admin/users?role=STAFF")
      .then((data) => {
        if (active && Array.isArray(data)) setStaffList(data);
      })
      .catch((err) => {
        console.warn("Could not load real staff:", err);
      });

    api<RealShift[]>("/admin/shifts")
      .then((data) => {
        if (active && Array.isArray(data)) setShifts(data);
      })
      .catch((err) => {
        console.warn("Could not load real shifts:", err);
      });

    api<RealMovement[]>("/admin/inventory/movements")
      .then((data) => {
        if (active && Array.isArray(data)) setMovements(data);
      })
      .catch((err) => {
        console.warn("Could not load real inventory movements:", err);
      });

    api<AuditEntry[]>("/admin/audit-logs")
      .then((data) => {
        if (active && Array.isArray(data)) setRealLogs(data);
      })
      .catch((err) => {
        console.warn("Could not load real audit logs:", err);
      });

    api<AdminCodSettlement[]>("/pos/cod-settlements")
      .then((data) => {
        if (active && Array.isArray(data)) setCodSettlements(data);
      })
      .catch(() => {});

    api<DamagedInventoryItem[]>("/staff/inventory/damaged")
      .then((data) => {
        if (active && Array.isArray(data)) setDamagedItems(data);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  // OTP Cooldown
  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setInterval(() => setOtpCooldown((c) => c - 1), 1000);
    return () => clearInterval(t);
  }, [otpCooldown]);

  // Create Staff
  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (newPassword.length < 10) {
      setFormError("Mật khẩu khởi tạo phải có tối thiểu 10 ký tự.");
      return;
    }
    setSubmitting(true);
    try {
      await api("/admin/users", "POST", {
        account: {
          username: newUsername.trim(),
          password: newPassword,
          fullName: newFullName.trim(),
          phone: newPhone.trim(),
          email: newEmail.trim(),
        },
        roleIds: [newRoleId],
        serviceAreas: newRoleId === "VT005" ? newServiceAreas.trim() || undefined : undefined,
      });
      log(`Thêm nhân sự mới @${newUsername}`, `Vai trò ${newRoleId}`);
      pushToast({ tone: "success", title: `Đã tạo tài khoản nhân sự @${newUsername}` });
      setAddModalOpen(false);
      // Reset form
      setNewUsername("");
      setNewPassword("");
      setShowNewPassword(false);
      setNewFullName("");
      setNewPhone("");
      setNewEmail("");
      setNewServiceAreas("");
      await loadStaff();
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : "Thêm nhân viên thất bại.";
      setFormError(msg);
      pushToast({ tone: "error", title: msg });
    } finally {
      setSubmitting(false);
    }
  };

  // Edit Staff Profile & Roles
  const handleEditStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setFormError("");
    setSubmitting(true);
    try {
      // 1. Update personal info & shipper service areas
      await api(`/admin/users/${editTarget.userId}`, "PATCH", {
        fullName: editFullName.trim(),
        email: editEmail.trim(),
        phone: editPhone.trim(),
        gender: editGender,
        serviceAreas: editRoleId === "VT005" ? editServiceAreas.trim() : "",
      });

      // 2. Update role only when changed (avoids 409 SELF_CHANGE_FORBIDDEN on admin self-edit)
      const currentRoleId = editTarget.roles?.[0]?.roleId || "";
      if (editRoleId && editRoleId !== currentRoleId) {
        await api(`/admin/users/${editTarget.userId}/roles`, "PUT", {
          roleIds: [editRoleId],
        });
      }

      log(`Cập nhật hồ sơ nhân sự @${editTarget.username}`, `Cập nhật thông tin & vai trò`);
      pushToast({ tone: "success", title: `Đã cập nhật nhân sự @${editTarget.username}` });
      setEditTarget(null);
      await loadStaff();
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : "Cập nhật nhân viên thất bại.";
      setFormError(msg);
      pushToast({ tone: "error", title: msg });
    } finally {
      setSubmitting(false);
    }
  };

  // Toggle Staff Lock/Unlock Status
  const handleToggleStatus = async () => {
    if (!statusTarget) return;
    setSubmitting(true);
    const nextStatus = statusTarget.status === "HOAT_DONG" ? "KHOA_TAM_THOI" : "HOAT_DONG";
    try {
      await api(`/admin/users/${statusTarget.userId}/status`, "PATCH", {
        status: nextStatus,
      });
      log(
        `${nextStatus === "KHOA_TAM_THOI" ? "Khóa" : "Mở khóa"} tài khoản nhân sự @${statusTarget.username}`,
        `Cập nhật trạng thái người dùng ${statusTarget.userId}`
      );
      pushToast({
        tone: "success",
        title: nextStatus === "KHOA_TAM_THOI" ? `Đã khóa tài khoản @${statusTarget.username}` : `Đã mở khóa tài khoản @${statusTarget.username}`,
      });
      setStatusTarget(null);
      await loadStaff();
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Không cập nhật được trạng thái nhân sự",
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Delete Staff
  const handleDeleteStaff = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      const res = await api<{ deleted: boolean; message?: string }>(
        `/admin/users/${deleteTarget.userId}`,
        "DELETE"
      );
      log(`Xóa nhân sự @${deleteTarget.username}`, res.message || "Xóa tài khoản khỏi hệ thống");
      pushToast({
        tone: "success",
        title: res.deleted ? `Đã xóa nhân sự @${deleteTarget.username}` : `Đã khóa bảo toàn nhân sự @${deleteTarget.username}`,
        detail: res.message,
      });
      setDeleteTarget(null);
      await loadStaff();
    } catch (err: unknown) {
      pushToast({
        tone: "error",
        title: "Không thể xóa nhân sự",
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  // Step 1: Send OTP for staff password reset
  const handleSendStaffOtp = async () => {
    if (!otpResetTarget) return;
    setOtpResetError("");
    try {
      const res = await api<{ requestId: string }>("/auth/forgot-password", "POST", {
        email: otpResetTarget.email,
      });
      setOtpRequestId(res.requestId);
      setOtpSent(true);
      setOtpCooldown(60);
      pushToast({ tone: "success", title: `Đã gửi mã OTP tới ${otpResetTarget.email}` });
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : "Không thể gửi OTP về email nhân viên.";
      setOtpResetError(msg);
      pushToast({ tone: "error", title: msg });
    }
  };

  // Step 2: Admin enters OTP and sets new password for staff
  const handleConfirmStaffPasswordReset = () => {
    if (!otpResetTarget) return;
    setOtpResetError("");
    if (!otpCode.trim() || otpCode.trim().length !== 6) {
      setOtpResetError("Vui lòng nhập đúng mã OTP 6 chữ số.");
      return;
    }
    if (staffNewPassword.length < 10) {
      setOtpResetError("Mật khẩu mới phải có tối thiểu 10 ký tự.");
      return;
    }
    if (staffNewPassword !== staffConfirmPassword) {
      setOtpResetError("Mật khẩu xác nhận không khớp.");
      return;
    }

    startResetTransition(async () => {
      try {
        await api("/auth/reset-password", "POST", {
          requestId: otpRequestId,
          email: otpResetTarget.email,
          otp: otpCode.trim(),
          newPassword: staffNewPassword,
        });
        log(
          `Đổi mật khẩu thành công cho nhân sự @${otpResetTarget.username}`,
          "Đổi mật khẩu qua xác thực OTP email"
        );
        pushToast({
          tone: "success",
          title: `Đã đổi mật khẩu cho nhân sự ${otpResetTarget.fullName}!`,
          detail: "Nhân viên có thể dùng mật khẩu mới để đăng nhập ngay.",
        });
        setOtpResetTarget(null);
        setOtpSent(false);
        setOtpCode("");
        setStaffNewPassword("");
        setStaffConfirmPassword("");
      } catch (err: unknown) {
        setOtpResetError(err instanceof ApiError ? err.message : "Mã OTP không chính xác hoặc đã hết hạn.");
      }
    });
  };

  const loadCarriers = async () => {
    setLoadingCarriers(true);
    try {
      const res = await api<CarrierPartner[]>("/staff/carriers?includeInactive=true");
      if (Array.isArray(res)) setCarriers(res);
    } catch {
      // ignore
    } finally {
      setLoadingCarriers(false);
    }
  };

  useEffect(() => {
    if (view === "staff" && staffSubTab === "carriers") {
      void loadCarriers();
    }
  }, [view, staffSubTab]);

  const handleSaveCarrier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!carrierName.trim()) return;
    setSavingCarrier(true);
    try {
      const payload = {
        name: carrierName.trim(),
        serviceType: carrierServiceType,
        contactPhone: carrierPhone.trim() || undefined,
        trackingUrlTemplate: carrierTrackingTpl.trim() || undefined,
        active: editingCarrier ? editingCarrier.active : true,
      };
      if (editingCarrier) {
        await api(`/admin/carriers/${encodeURIComponent(editingCarrier.id)}`, "PUT", payload);
        pushToast({ tone: "success", title: `Đã cập nhật đối tác ${carrierName.trim()}` });
        log(`Cập nhật đối tác ${carrierName.trim()}`, `Mã ${editingCarrier.id}`);
      } else {
        await api("/admin/carriers", "POST", payload);
        pushToast({ tone: "success", title: `Đã thêm đối tác vận chuyển ${carrierName.trim()}` });
        log(`Thêm đối tác ${carrierName.trim()}`, `Phạm vi ${carrierServiceType}`);
      }
      setCarrierModalOpen(false);
      setEditingCarrier(null);
      await loadCarriers();
    } catch (err: unknown) {
      pushToast({
        tone: "error",
        title: "Không thể lưu đơn vị vận chuyển",
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingCarrier(false);
    }
  };

  const [updatingCarrierId, setUpdatingCarrierId] = useState<string | null>(null);

  const handleChangeCarrierStatus = async (c: CarrierPartner, nextActive: boolean) => {
    if (c.active === nextActive) return;
    setUpdatingCarrierId(c.id);
    try {
      await api(`/admin/carriers/${encodeURIComponent(c.id)}/status`, "PATCH", { active: nextActive });
      pushToast({
        tone: "success",
        title: nextActive ? `Đã kích hoạt lại ${c.name}` : `Đã tạm ngừng hợp tác ${c.name}`,
      });
      await loadCarriers();
    } catch (err: unknown) {
      pushToast({ tone: "error", title: "Lỗi cập nhật trạng thái đối tác", detail: err instanceof Error ? err.message : undefined });
    } finally {
      setUpdatingCarrierId(null);
    }
  };

  const handleDeleteCarrier = async () => {
    if (!deleteCarrierTarget) return;
    setSavingCarrier(true);
    try {
      const res = await api<{ deleted: boolean; message?: string }>(
        `/admin/carriers/${encodeURIComponent(deleteCarrierTarget.id)}`,
        "DELETE",
      );
      pushToast({
        tone: "success",
        title: res.deleted
          ? `Đã xóa đối tác ${deleteCarrierTarget.name}`
          : `Đã ngừng hợp tác ${deleteCarrierTarget.name}`,
        detail: res.message,
      });
      setDeleteCarrierTarget(null);
      await loadCarriers();
    } catch (err: unknown) {
      pushToast({ tone: "error", title: "Không thể xóa đối tác", detail: err instanceof Error ? err.message : undefined });
    } finally {
      setSavingCarrier(false);
    }
  };

  const filteredStaff = staffList.filter((s) =>
    matchesAny(staffSearch, s.username, s.fullName, s.phone, s.email, s.serviceAreas)
  );
  const totalStaffPages = Math.max(1, Math.ceil(filteredStaff.length / STAFF_PAGE_SIZE));
  const safeStaffPage = Math.min(staffPage, totalStaffPages);
  const paginatedStaff = filteredStaff.slice(
    (safeStaffPage - 1) * STAFF_PAGE_SIZE,
    safeStaffPage * STAFF_PAGE_SIZE
  );

  const filteredCarriers = carriers.filter((c) => {
    const matchStatus =
      carrierStatusFilter === "ALL" ||
      (carrierStatusFilter === "ACTIVE" ? c.active : !c.active);
    const matchSearch = matchesAny(
      carrierSearch,
      c.id,
      c.name,
      c.contactPhone,
      c.trackingUrlTemplate,
      vnLabel(c.serviceType),
    );
    return matchStatus && matchSearch;
  });
  const totalCarrierPages = Math.max(1, Math.ceil(filteredCarriers.length / CARRIER_PAGE_SIZE));
  const safeCarrierPage = Math.min(carrierPage, totalCarrierPages);
  const paginatedCarriers = filteredCarriers.slice(
    (safeCarrierPage - 1) * CARRIER_PAGE_SIZE,
    safeCarrierPage * CARRIER_PAGE_SIZE
  );

  const totalCodPages = Math.max(1, Math.ceil(codSettlements.length / COD_PAGE_SIZE));
  const safeCodPage = Math.min(codPage, totalCodPages);
  const paginatedCodSettlements = codSettlements.slice(
    (safeCodPage - 1) * COD_PAGE_SIZE,
    safeCodPage * COD_PAGE_SIZE
  );

  const totalDamagedPages = Math.max(1, Math.ceil(damagedItems.length / DAMAGED_PAGE_SIZE));
  const safeDamagedPage = Math.min(damagedPage, totalDamagedPages);
  const paginatedDamagedItems = damagedItems.slice(
    (safeDamagedPage - 1) * DAMAGED_PAGE_SIZE,
    safeDamagedPage * DAMAGED_PAGE_SIZE
  );

  const cashierOptions = useMemo(() => {
    const names = new Set<string>();
    shifts.forEach((s) => {
      if (s.cashierName) names.add(s.cashierName);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b, "vi"));
  }, [shifts]);

  const filteredShifts = useMemo(() => {
    return shifts.filter((s) => {
      const matchStatus =
        shiftFilter === "ALL" ||
        s.status === shiftFilter ||
        (shiftFilter === "DA_PHE_DUYET_BAN_GIAO" &&
          (s.status === "DA_PHE_DUYET_BAN_GIAO" || s.status === "DA_DUYET")) ||
        (shiftFilter === "DA_DUYET" &&
          (s.status === "DA_PHE_DUYET_BAN_GIAO" || s.status === "DA_DUYET"));
      const matchCashier =
        shiftCashierFilter === "ALL" || s.cashierName === shiftCashierFilter;
      return matchStatus && matchCashier;
    });
  }, [shifts, shiftFilter, shiftCashierFilter]);

  const totalShiftPages = Math.max(1, Math.ceil(filteredShifts.length / SHIFT_PAGE_SIZE));
  const safeShiftPage = Math.min(shiftPage, totalShiftPages);
  const paginatedShifts = filteredShifts.slice(
    (safeShiftPage - 1) * SHIFT_PAGE_SIZE,
    safeShiftPage * SHIFT_PAGE_SIZE
  );

  const filteredMovements = movements.filter((m) => {
    const matchType = movementTypeFilter === "ALL" || m.type === movementTypeFilter;
    const matchSearch = matchesAny(
      movementSearch,
      m.productName,
      m.color,
      m.size,
      m.reason,
      m.referenceId,
      m.performerName,
      m.variantId,
    );
    return matchType && matchSearch;
  });
  const totalMovementPages = Math.max(1, Math.ceil(filteredMovements.length / MOVEMENT_PAGE_SIZE));
  const safeMovementPage = Math.min(movementPage, totalMovementPages);
  const paginatedMovements = filteredMovements.slice(
    (safeMovementPage - 1) * MOVEMENT_PAGE_SIZE,
    safeMovementPage * MOVEMENT_PAGE_SIZE
  );

  const allLogs = useMemo(() => {
    const seen = new Set(realLogs.map((l) => l.id));
    return [...logs.filter((l) => !seen.has(l.id)), ...realLogs];
  }, [realLogs, logs]);
  const filteredLogs = useMemo(() => {
    return allLogs.filter((l) =>
      matchesAny(search, l.actor, l.action, l.reason, l.id)
    );
  }, [allLogs, search]);

  const totalLogPages = Math.max(1, Math.ceil(filteredLogs.length / LOG_PAGE_SIZE));
  const safeLogPage = Math.min(logPage, totalLogPages);
  const paginatedLogs = filteredLogs.slice(
    (safeLogPage - 1) * LOG_PAGE_SIZE,
    safeLogPage * LOG_PAGE_SIZE
  );

  return (
    <>
      <PageHeading
        eyebrow="Quản trị · Phê duyệt & Kiểm toán"
        title="Phê duyệt vận hành & phân quyền hệ thống"
        detail="Đối soát kết ca POS, kiểm kê kho, quản trị sổ nhân sự và nhật ký kiểm toán"
      />

      <SubTabs
        tabs={[
          { key: "shift", label: "Duyệt kết ca POS" },
          { key: "stock", label: "Duyệt kiểm kê kho" },
          { key: "staff", label: "Nhân sự" },
          { key: "logs", label: "Nhật ký kiểm toán" },
        ]}
        active={view}
        setActive={setView}
      />

      {/* VIEW 1: SHIFT */}
      {view === "shift" && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Duyệt kết ca POS & Đối soát dòng tiền</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Quản lý các ca làm việc của thu ngân tại quầy, kiểm tra số tiền đếm thực tế so với sổ cái.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={loadShifts} disabled={loadingShifts}>
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingShifts ? "animate-spin" : ""}`} />
                Làm mới dữ liệu
              </Button>
            </div>
          </div>

          <div className="mb-4 flex items-center gap-3">
            <select
              aria-label="Lọc theo trạng thái ca"
              className={`${inputClass} !w-56 shrink-0`}
              value={shiftFilter}
              onChange={(e) => {
                setShiftFilter(e.target.value);
                setShiftPage(1);
              }}
            >
              <option value="ALL">Tất cả trạng thái ca</option>
              <option value="DA_DONG_CHO_DUYET">Chờ phê duyệt kết ca</option>
              <option value="DA_PHE_DUYET_BAN_GIAO">Đã phê duyệt bàn giao</option>
              <option value="DANG_MO">Đang mở (đang phục vụ)</option>
            </select>

            <select
              aria-label="Lọc theo tên thu ngân"
              className={`${inputClass} !w-56 shrink-0`}
              value={shiftCashierFilter}
              onChange={(e) => {
                setShiftCashierFilter(e.target.value);
                setShiftPage(1);
              }}
            >
              <option value="ALL">Tất cả thu ngân ({cashierOptions.length})</option>
              {cashierOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto rounded-md border border-border bg-surface">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Mã ca</th>
                  <th>Thu ngân</th>
                  <th>Thời gian mở ca</th>
                  <th>Thời gian đóng ca</th>
                  <th>Tiền mặt đầu ca</th>
                  <th>Tiền mặt cuối ca</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {paginatedShifts.map((s) => {
                  const isPending = s.status === "DA_DONG_CHO_DUYET";
                  const isApproved = s.status === "DA_PHE_DUYET_BAN_GIAO" || s.status === "DA_DUYET";
                  return (
                    <tr
                      key={s.shiftId}
                      className="cursor-pointer transition-colors hover:bg-muted/30"
                      onClick={() => setShiftDetailModal(s)}
                    >
                      <td className="font-mono text-xs font-bold text-accent-hover">
                        {s.shiftId}
                      </td>
                      <td>
                        <p className="font-semibold">{s.cashierName}</p>
                        <p className="mt-0.5 font-mono text-xs text-muted-foreground">{s.cashierId}</p>
                      </td>
                      <td className="font-mono text-xs">
                        {s.openedAt ? s.openedAt.replace("T", " ") : "—"}
                      </td>
                      <td className="font-mono text-xs">
                        {s.closedAt ? s.closedAt.replace("T", " ") : "Chưa đóng ca"}
                      </td>
                      <td className="font-mono">{vnd(s.openingCash)}</td>
                      <td className="font-mono">
                        {s.countedCash != null ? vnd(s.countedCash) : "—"}
                      </td>
                      <td>
                        <Badge
                          tone={
                            isApproved
                              ? "success"
                              : isPending
                              ? "warning"
                              : "neutral"
                          }
                        >
                          {vnLabel(s.status)}
                        </Badge>
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 hover:text-blue-700 dark:bg-blue-950/40 dark:text-blue-400"
                            title="Xem chi tiết đối soát kết ca"
                            onClick={() => setShiftDetailModal(s)}
                          >
                            <Info className="h-4 w-4" />
                          </Button>
                          {isPending && (
                            <div className="flex flex-col gap-2">
                              <Button
                                variant="success"
                                size="sm"
                                className="h-8 text-xs"
                                disabled={approvingShift}
                                onClick={() => handleApproveShift(s)}
                              >
                                <ShieldCheck className="mr-1 h-3.5 w-3.5" />
                                Duyệt ca
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 text-xs"
                                disabled={rejectingShift}
                                onClick={() => handleRejectShift(s)}
                              >
                                <Undo2 className="mr-1 h-3.5 w-3.5" />
                                Đếm lại
                              </Button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredShifts.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-muted-foreground">
                      {loadingShifts ? "Đang tải dữ liệu ca làm việc..." : "Không có ca làm việc nào phù hợp."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <TablePagination
            page={safeShiftPage}
            totalPages={totalShiftPages}
            totalItems={filteredShifts.length}
            pageSize={SHIFT_PAGE_SIZE}
            onPageChange={setShiftPage}
            unit="ca làm việc"
          />
          <p className="mt-3 text-xs text-muted-foreground">
            Hiển thị {filteredShifts.length} ca làm việc.
          </p>

          <div className="mt-6 rounded-md border border-border bg-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Phiếu bàn giao tiền COD từ Shipper
                </h3>
                <p className="text-xs text-muted-foreground">
                  Chủ shop có thể trực tiếp xác nhận thu tiền mặt / đối soát chuyển khoản COD khi Thu ngân đã đóng ca.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={loadCodSettlements}
                disabled={loadingCodSettlements}
              >
                <RefreshCw
                  className={`mr-1.5 h-3.5 w-3.5 ${loadingCodSettlements ? "animate-spin" : ""}`}
                />
                Làm mới phiếu COD
              </Button>
            </div>

            <div className="overflow-x-auto">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Mã phiếu / Thời gian</th>
                    <th>Shipper</th>
                    <th>Hình thức nộp</th>
                    <th>Số đơn</th>
                    <th>Số tiền bàn giao</th>
                    <th>Trạng thái</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedCodSettlements.map((cs) => (
                    <tr key={cs.id}>
                      <td>
                        <p className="font-mono text-xs font-bold text-foreground">
                          {cs.id}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {cs.createdAt ? cs.createdAt.replace("T", " ") : "—"}
                        </p>
                      </td>
                      <td className="text-xs font-semibold">{cs.shipperName}</td>
                      <td>
                        <Badge tone={cs.method === "CHUYEN_KHOAN" ? "info" : "neutral"}>
                          {vnLabel(cs.method)}
                        </Badge>
                        {cs.transferRef && (
                          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                            GD: {cs.transferRef}
                          </p>
                        )}
                      </td>
                      <td className="font-mono text-xs">{cs.orderCount ?? cs.orderIds?.length ?? 0} đơn</td>
                      <td className="font-mono font-bold text-foreground">
                        {vnd(Number(cs.amount || 0))}
                      </td>
                      <td>
                        <Badge
                          tone={
                            cs.status === "DA_QUYET_TOAN"
                              ? "success"
                              : cs.status === "TU_CHOI"
                              ? "danger"
                              : "warning"
                          }
                        >
                          {vnLabel(cs.status)}
                        </Badge>
                      </td>
                      <td>
                        {cs.status === "CHO_THU_NGAN_XAC_NHAN" ? (
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              variant="success"
                              size="sm"
                              className="h-8 text-xs"
                              disabled={processingSettlementId === cs.id}
                              onClick={() => handleConfirmCodSettlement(cs)}
                            >
                              Xác nhận thu
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 text-xs"
                              disabled={processingSettlementId === cs.id}
                              onClick={() => handleRejectCodSettlement(cs)}
                            >
                              Từ chối
                            </Button>
                          </div>
                        ) : cs.status === "TU_CHOI" ? (
                          <span className="text-xs text-rose-700">
                            {cs.rejectReason ? `Từ chối: ${cs.rejectReason}` : "Đã từ chối"}
                          </span>
                        ) : (
                          <span className="font-mono text-xs text-muted-foreground">
                            {cs.shiftId ? `Ca ${cs.shiftId}` : "Đã đối soát"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {codSettlements.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-xs text-muted-foreground">
                        Chưa có phiếu bàn giao tiền COD nào từ Shipper.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={safeCodPage}
              totalPages={totalCodPages}
              totalItems={codSettlements.length}
              pageSize={COD_PAGE_SIZE}
              onPageChange={setCodPage}
              unit="phiếu COD"
            />
          </div>
        </>
      )}

      {/* VIEW 2: STOCK MOVEMENTS & AUDIT */}
      {view === "stock" && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Duyệt kiểm kê kho & Lịch sử biến động tồn</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Theo dõi toàn bộ lịch sử xuất - nhập - kiểm kê - hao hụt tồn kho sản phẩm và xử lý kho hàng lỗi.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void loadMovements();
                  void loadDamagedItems();
                }}
                disabled={loadingMovements || loadingDamaged}
              >
                <RefreshCw
                  className={`mr-1.5 h-3.5 w-3.5 ${
                    loadingMovements || loadingDamaged ? "animate-spin" : ""
                  }`}
                />
                Làm mới dữ liệu
              </Button>
            </div>
          </div>

          <InventoryAuditReview onApproved={loadMovements} />

          <div className="mb-6 rounded-md border border-border bg-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Kho hàng lỗi &amp; Chờ thanh lý ({damagedItems.filter((d) => d.disposition === "CHO_XU_LY_LOI").length} lô chờ xử lý)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Sản phẩm hoàn về không đạt chuẩn bán mới (rách tem, bẩn, lỗi đường may) được cách ly tại đây để Chủ shop quyết định phục hồi tồn kho, thanh lý hoặc xuất hủy.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Đơn / Thời gian</th>
                    <th>Sản phẩm / SKU</th>
                    <th>Số lượng</th>
                    <th>Tình trạng xử lý</th>
                    <th>Ghi chú / Thu hồi</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedDamagedItems.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <p className="font-mono text-xs font-bold text-foreground">
                          {item.orderId ? `#${item.orderId}` : item.id}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {item.recordedAt ? item.recordedAt.replace("T", " ") : "—"}
                        </p>
                      </td>
                      <td>
                        <p className="font-semibold text-foreground">{item.productName}</p>
                        <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                          {item.sku || item.variantId}
                          {item.colorName ? ` · Màu ${item.colorName}` : ""}
                          {item.size ? ` · Size ${item.size}` : ""}
                        </p>
                      </td>
                      <td className="font-mono font-bold">{item.quantity}</td>
                      <td>
                        <Badge
                          tone={
                            item.disposition === "PHUC_HOI_TON_KHO"
                              ? "success"
                              : item.disposition === "DA_THANH_LY"
                              ? "info"
                              : item.disposition === "DA_XUAT_HUY"
                              ? "danger"
                              : "warning"
                          }
                        >
                          {vnLabel(item.disposition)}
                        </Badge>
                      </td>
                      <td className="max-w-[220px] text-xs text-muted-foreground">
                        {item.disposition === "DA_THANH_LY" && Number(item.recoveredAmount || 0) > 0 && (
                          <span className="block font-mono font-semibold text-foreground">
                            Thu hồi: {vnd(Number(item.recoveredAmount))}
                          </span>
                        )}
                        <span>{item.resolutionNote || item.note || "—"}</span>
                      </td>
                      <td>
                        {item.disposition === "CHO_XU_LY_LOI" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs"
                            onClick={() => {
                              setDamagedModalItem(item);
                              setDamagedAction("PHUC_HOI_TON_KHO");
                              setDamagedRecoveredAmount("");
                              setDamagedNote("");
                            }}
                          >
                            Xử lý hàng lỗi
                          </Button>
                        ) : (
                          <span className="font-mono text-xs text-muted-foreground">
                            {item.resolvedAt ? item.resolvedAt.slice(0, 10) : "Đã chốt"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {damagedItems.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
                        Hiện không có sản phẩm nào trong kho cách ly hàng lỗi / chờ thanh lý.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={safeDamagedPage}
              totalPages={totalDamagedPages}
              totalItems={damagedItems.length}
              pageSize={DAMAGED_PAGE_SIZE}
              onPageChange={setDamagedPage}
              unit="lô hàng lỗi"
            />
          </div>
          <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px]">
            <div className="relative">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <input
                aria-label="Tìm kiếm biến động"
                className={`${inputClass} pl-9`}
                placeholder="Tìm theo tên SP, màu, size, lý do, người thực hiện..."
                value={movementSearch}
                onChange={(e) => {
                  setMovementSearch(e.target.value);
                  setMovementPage(1);
                }}
              />
            </div>
            <select
              aria-label="Lọc loại biến động"
              className={inputClass}
              value={movementTypeFilter}
              onChange={(e) => {
                setMovementTypeFilter(e.target.value);
                setMovementPage(1);
              }}
            >
              <option value="ALL">Tất cả loại biến động</option>
              <option value="KIEM_KE_CAN_KHO">{vnLabel("KIEM_KE_CAN_KHO")}</option>
              <option value="NHAP_KHO_BO_SUNG">{vnLabel("NHAP_KHO_BO_SUNG")}</option>
              <option value="NHAP_KHO_HANG_HOAN">{vnLabel("NHAP_KHO_HANG_HOAN")}</option>
              <option value="BAN_TAI_QUAY">{vnLabel("BAN_TAI_QUAY")}</option>
              <option value="GIU_HANG_ONLINE">{vnLabel("GIU_HANG_ONLINE")}</option>
              <option value="XUAT_KHO_GIAO_HANG">{vnLabel("XUAT_KHO_GIAO_HANG")}</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-md border border-border bg-surface">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Mã / Sản phẩm</th>
                  <th>Phân loại</th>
                  <th>Loại biến động</th>
                  <th>Số lượng</th>
                  <th>Tồn trước → sau</th>
                  <th>Người thực hiện</th>
                  <th>Lý do / Tham chiếu</th>
                  <th>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {paginatedMovements.map((m) => (
                  <tr
                    key={m.movementId}
                    className="cursor-pointer transition-colors hover:bg-muted/30"
                    onClick={() => setMovementDetailModal(m)}
                  >
                    <td className="font-mono text-xs text-muted-foreground">
                      {m.createdAt ? m.createdAt.replace("T", " ") : "—"}
                    </td>
                    <td>
                      <p className="font-semibold text-foreground">{m.productName}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{m.movementId}</p>
                    </td>
                    <td>
                      <Badge tone="neutral">
                        {m.color} · Size {m.size}
                      </Badge>
                    </td>
                    <td>
                      <Badge
                        tone={
                          m.type === "KIEM_KE_CAN_KHO" || m.type === "KIEM_KE"
                            ? "info"
                            : m.type === "NHAP_KHO_BO_SUNG" ||
                              m.type === "NHAP_KHO_HANG_HOAN" ||
                              m.type === "NHAP_HANG" ||
                              m.type === "TRA_HANG"
                            ? "success"
                            : "warning"
                        }
                      >
                        {vnLabel(m.type)}
                      </Badge>
                    </td>
                    <td className="font-mono font-bold">
                      <span className={m.delta > 0 ? "text-success" : m.delta < 0 ? "text-destructive" : ""}>
                        {m.delta > 0 ? `+${m.delta}` : m.delta}
                      </span>
                    </td>
                    <td className="font-mono text-xs">
                      {m.beforeStock} → <strong className="text-foreground">{m.afterStock}</strong>
                    </td>
                    <td className="text-xs">{m.performerName || m.performerId || "Hệ thống"}</td>
                    <td className="max-w-[200px] truncate text-xs text-muted-foreground" title={m.reason || m.referenceId}>
                      {m.reason || m.referenceId || "—"}
                    </td>
                    <td>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 hover:text-blue-700 dark:bg-blue-950/40 dark:text-blue-400"
                        title="Xem chi tiết biến động"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMovementDetailModal(m);
                        }}
                      >
                        <Info className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
                {filteredMovements.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-muted-foreground">
                      {loadingMovements ? "Đang tải dữ liệu biến động kho..." : "Không có lịch sử biến động phù hợp."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <TablePagination
            page={safeMovementPage}
            totalPages={totalMovementPages}
            totalItems={filteredMovements.length}
            pageSize={MOVEMENT_PAGE_SIZE}
            onPageChange={setMovementPage}
            unit="bản ghi"
          />
          <p className="mt-3 text-xs text-muted-foreground">
            Hiển thị {filteredMovements.length} bản ghi biến động.
          </p>
        </>
      )}

      {/* VIEW 3: STAFF & RBAC + 3PL CARRIERS */}
      {view === "staff" && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-border pb-3">
            <button
              type="button"
              onClick={() => setStaffSubTab("internal")}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                staffSubTab === "internal"
                  ? "bg-accent text-accent-foreground"
                  : "border border-border bg-surface text-muted-foreground hover:text-foreground"
              }`}
            >
              Tài khoản nhân sự nội bộ ({staffList.length})
            </button>
            <button
              type="button"
              onClick={() => setStaffSubTab("carriers")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                staffSubTab === "carriers"
                  ? "bg-accent text-accent-foreground"
                  : "border border-border bg-surface text-muted-foreground hover:text-foreground"
              }`}
            >
              <Truck className="h-3.5 w-3.5" />
              Đối tác vận chuyển ({carriers.length})
            </button>
          </div>

          {staffSubTab === "internal" ? (
          <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Quản lý nhân sự & Phân quyền</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Quản trị viên có toàn quyền Thêm, Sửa thông tin cá nhân, gán tuyến giao Shipper, Khóa/Mở, Xóa nhân viên và Đổi mật khẩu dùm qua mã xác thực OTP.
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={loadStaff} disabled={loadingStaff}>
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingStaff ? "animate-spin" : ""}`} />
                Làm mới
              </Button>
              <Button
                onClick={() => {
                  setFormError("");
                  setShowNewPassword(false);
                  setNewServiceAreas("");
                  setAddModalOpen(true);
                }}
              >
                <Plus />
                Thêm tài khoản nhân viên
              </Button>
            </div>
          </div>

          <div className="mb-4 max-w-md">
            <div className="relative">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <input
                aria-label="Tìm nhân viên"
                className={`${inputClass} pl-9`}
                placeholder="Tìm nhân viên theo tên, email, SĐT, username, khu vực..."
                value={staffSearch}
                onChange={(e) => {
                  setStaffSearch(e.target.value);
                  setStaffPage(1);
                }}
              />
            </div>
          </div>

          <div className="overflow-x-auto rounded-md border border-border bg-surface">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Tên đăng nhập / Mã</th>
                  <th>Họ tên & Email</th>
                  <th>Số điện thoại</th>
                  <th>Vai trò (RBAC) / Tuyến giao</th>
                  <th>Địa chỉ liên hệ</th>
                  <th>Trạng thái</th>
                  <th>Thao tác quản trị</th>
                </tr>
              </thead>
              <tbody>
                {paginatedStaff.map((s) => {
                  const isLocked = s.status === "KHOA_TAM_THOI";
                  const primaryRole = s.roles?.[0]?.name || "ROLE_STAFF_CASHIER";
                  const roleLabel = s.roles?.[0]?.label || STAFF_ROLE_LABELS[primaryRole as StaffRole] || primaryRole;

                  return (
                    <tr
                      key={s.userId}
                      className="cursor-pointer transition-colors hover:bg-muted/30"
                      onClick={() => setStaffDetailModal(s)}
                    >
                      <td>
                        <strong className="font-mono text-xs text-accent-hover">@{s.username}</strong>
                        <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{s.userId}</p>
                      </td>
                      <td>
                        <p className="font-semibold text-foreground">{s.fullName}</p>
                        <p className="mt-0.5 font-mono text-xs text-muted-foreground">{s.email}</p>
                      </td>
                      <td className="font-mono text-xs">{s.phone || "—"}</td>
                      <td>
                        <div className="w-44 space-y-1">
                          <Badge tone="info">{roleLabel}</Badge>
                          {s.serviceAreas && (
                            <p className="text-[11px] text-muted-foreground">
                              Tuyến: <span className="font-medium text-foreground">{s.serviceAreas}</span>
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[180px] truncate text-xs" title={s.address}>
                        {s.address || "Chưa có địa chỉ"}
                      </td>
                      <td>
                        <Badge tone={isLocked ? "danger" : "success"}>
                          {vnLabel(isLocked ? "KHOA_TAM_THOI" : "HOAT_DONG")}
                        </Badge>
                      </td>
                      <td>
                        <div className="flex flex-col gap-1.5 items-start" onClick={(e) => e.stopPropagation()}>
                          {/* Hàng 1: Icon Cây bút - Ổ khóa - Thùng rác */}
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-foreground hover:bg-muted"
                              title="Chỉnh sửa thông tin nhân viên"
                              onClick={() => {
                                setFormError("");
                                setEditTarget(s);
                                setEditFullName(s.fullName);
                                setEditPhone(s.phone || "");
                                setEditEmail(s.email || "");
                                setEditGender(s.gender || "NAM");
                                setEditRoleId(s.roles?.[0]?.roleId || "VT003");
                                setEditServiceAreas(s.serviceAreas || "");
                              }}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>

                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label={isLocked ? "Mở khóa nhân viên" : "Khóa tài khoản nhân viên"}
                              title={isLocked ? "Mở khóa tài khoản" : "Khóa tài khoản"}
                              onClick={() => setStatusTarget(s)}
                            >
                              {isLocked ? (
                                <Unlock className="h-4 w-4 text-success" />
                              ) : (
                                <LockKeyhole className="h-4 w-4 text-warning" />
                              )}
                            </Button>

                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-destructive hover:bg-danger-subtle"
                              aria-label={`Xóa nhân viên ${s.fullName}`}
                              title="Xóa tài khoản nhân viên"
                              onClick={() => setDeleteTarget(s)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>

                          {/* Hàng 2: Button "Đổi mật khẩu" có icon chìa khóa nằm dưới */}
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs gap-1 border-accent/40 text-accent-hover hover:bg-accent-subtle"
                            title="Đổi mật khẩu dùm nhân viên (xác thực qua OTP)"
                            onClick={() => {
                              setOtpResetError("");
                              setOtpSent(false);
                              setOtpCode("");
                              setStaffNewPassword("");
                              setStaffConfirmPassword("");
                              setShowStaffNewPassword(false);
                              setShowStaffConfirmPassword(false);
                              setOtpResetTarget(s);
                            }}
                          >
                            <KeyRound className="h-3 w-3" />
                            Đổi mật khẩu
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredStaff.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-muted-foreground">
                      {loadingStaff ? "Đang tải dữ liệu từ máy chủ..." : "Không có nhân viên phù hợp."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={safeStaffPage}
            totalPages={totalStaffPages}
            totalItems={filteredStaff.length}
            pageSize={STAFF_PAGE_SIZE}
            onPageChange={setStaffPage}
            unit="nhân viên"
          />
          <p className="mt-3 text-xs text-muted-foreground">
            Hiển thị {filteredStaff.length} tài khoản nhân viên · Mật khẩu được mã hóa một chiều bằng BCrypt và tuyệt đối không bao giờ hiển thị trực quan trong bất kỳ bảng nào.
          </p>
          </>
          ) : (
          <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Đối tác vận chuyển &amp; Đội xe giao hàng ngoài</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Quản lý hãng vận chuyển (GHN, GHTK, Viettel Post, đội xe gom hàng liên tỉnh) để Kho bàn giao đơn ngoại tỉnh kèm mã vận đơn mà không cần tạo tài khoản shipper lẻ.
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={loadCarriers} disabled={loadingCarriers}>
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingCarriers ? "animate-spin" : ""}`} />
                Làm mới
              </Button>
              <Button
                onClick={() => {
                  setEditingCarrier(null);
                  setCarrierName("");
                  setCarrierServiceType("TOAN_QUOC");
                  setCarrierPhone("");
                  setCarrierTrackingTpl("");
                  setCarrierModalOpen(true);
                }}
              >
                <Plus />
                Thêm đối tác
              </Button>
            </div>
          </div>

          <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
            <div className="relative">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <input
                aria-label="Tìm đối tác vận chuyển"
                className={`${inputClass} pl-9`}
                placeholder="Tìm theo mã, tên đối tác, hotline, phạm vi phục vụ..."
                value={carrierSearch}
                onChange={(e) => {
                  setCarrierSearch(e.target.value);
                  setCarrierPage(1);
                }}
              />
            </div>
            <select
              aria-label="Lọc trạng thái hợp tác đối tác"
              className={inputClass}
              value={carrierStatusFilter}
              onChange={(e) => {
                setCarrierStatusFilter(e.target.value as "ALL" | "ACTIVE" | "INACTIVE");
                setCarrierPage(1);
              }}
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="ACTIVE">Đang hợp tác</option>
              <option value="INACTIVE">Ngừng hợp tác</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-md border border-border bg-surface">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Mã / Tên đối tác</th>
                  <th>Phạm vi phục vụ</th>
                  <th>Hotline liên hệ</th>
                  <th>Mẫu link tra cứu vận đơn</th>
                  <th>Đơn giao (Đang đi / Tổng)</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {paginatedCarriers.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <p className="font-semibold text-foreground">{c.name}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{c.id}</p>
                    </td>
                    <td>
                      <Badge tone="info">{vnLabel(c.serviceType)}</Badge>
                    </td>
                    <td className="font-mono text-xs">{c.contactPhone || "—"}</td>
                    <td className="max-w-[220px] truncate font-mono text-[11px] text-muted-foreground" title={c.trackingUrlTemplate}>
                      {c.trackingUrlTemplate || "Chưa thiết lập"}
                    </td>
                    <td className="font-mono text-xs">
                      <strong>{c.activeOrders ?? 0}</strong> / {c.totalOrders ?? 0}
                    </td>
                    <td>
                      <select
                        aria-label={`Trạng thái hợp tác ${c.name}`}
                        disabled={updatingCarrierId === c.id}
                        value={c.active ? "ACTIVE" : "INACTIVE"}
                        onChange={(e) => void handleChangeCarrierStatus(c, e.target.value === "ACTIVE")}
                        className={`h-8 rounded-md border px-2 text-xs font-semibold outline-none transition-colors disabled:opacity-60 ${
                          c.active
                            ? "border-success/40 bg-success-subtle text-success"
                            : "border-destructive/40 bg-danger-subtle text-destructive"
                        }`}
                      >
                        <option value="ACTIVE">Đang hợp tác</option>
                        <option value="INACTIVE">Ngừng hợp tác</option>
                      </select>
                    </td>
                    <td>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-foreground hover:bg-muted"
                          title="Chỉnh sửa đối tác"
                          onClick={() => {
                            setEditingCarrier(c);
                            setCarrierName(c.name);
                            setCarrierServiceType((c.serviceType as "NOI_TINH" | "LIEN_TINH" | "TOAN_QUOC") || "TOAN_QUOC");
                            setCarrierPhone(c.contactPhone || "");
                            setCarrierTrackingTpl(c.trackingUrlTemplate || "");
                            setCarrierModalOpen(true);
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive hover:bg-danger-subtle"
                          title="Xóa đối tác vận chuyển"
                          onClick={() => setDeleteCarrierTarget(c)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredCarriers.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-muted-foreground">
                      {loadingCarriers
                        ? "Đang tải danh sách đối tác vận chuyển..."
                        : carriers.length === 0
                        ? "Chưa có đối tác vận chuyển nào."
                        : "Không tìm thấy đối tác vận chuyển phù hợp bộ lọc."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={safeCarrierPage}
            totalPages={totalCarrierPages}
            totalItems={filteredCarriers.length}
            pageSize={CARRIER_PAGE_SIZE}
            onPageChange={setCarrierPage}
            unit="đối tác"
          />
          </>
          )}
        </>
      )}

      {/* VIEW 4: AUDIT LOGS */}
      {view === "logs" && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold">Nhật ký kiểm toán & Giám sát hệ thống (Audit Logs)</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Truy vết hành vi trọng yếu: sổ cái biến động kho hàng, quản lý ca và nộp két Web POS, cập nhật đơn hàng.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={loadAuditLogs} disabled={loadingLogs}>
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingLogs ? "animate-spin" : ""}`} />
                Làm mới dữ liệu
              </Button>
            </div>
          </div>

          <div className="relative mb-4 max-w-md">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <input
              aria-label="Tìm nhật ký"
              className={`${inputClass} pl-9`}
              placeholder="Tìm theo nhân viên, hành động, mã đơn, SKU…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLogPage(1);
              }}
            />
          </div>
          <div className="overflow-x-auto rounded-md border border-border bg-surface">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Nhân viên</th>
                  <th>Hành động trọng yếu</th>
                  <th>Lý do / Chi tiết</th>
                  <th>Xem</th>
                </tr>
              </thead>
              <tbody>
                {paginatedLogs.map((l) => (
                  <tr
                    key={l.id}
                    className="cursor-pointer transition-colors hover:bg-muted/30"
                    onClick={() => setLogDetailModal(l)}
                  >
                    <td className="font-mono text-xs">{l.time}</td>
                    <td className="text-xs">{l.actor}</td>
                    <td className="font-semibold">{l.action}</td>
                    <td className="max-w-xs truncate text-xs text-muted-foreground">{l.reason}</td>
                    <td>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/40"
                        title="Xem chi tiết sự kiện audit"
                        onClick={(e) => {
                          e.stopPropagation();
                          setLogDetailModal(l);
                        }}
                      >
                        <Info className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-muted-foreground">
                      {loadingLogs
                        ? "Đang tải dữ liệu nhật ký kiểm toán từ máy chủ..."
                        : "Không tìm thấy sự kiện kiểm toán phù hợp."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={safeLogPage}
            totalPages={totalLogPages}
            totalItems={filteredLogs.length}
            pageSize={LOG_PAGE_SIZE}
            onPageChange={setLogPage}
            unit="sự kiện"
          />
          <p className="mt-3 text-xs text-muted-foreground">
            Hiển thị {filteredLogs.length} sự kiện.
          </p>
        </>
      )}

      {/* MODAL 1: CREATE STAFF */}
      {addModalOpen && (
        <Dialog open onOpenChange={setAddModalOpen}>
          <DialogContent className="max-w-lg">
            <DialogTitle>Thêm tài khoản nhân viên mới</DialogTitle>
            <DialogDescription>
              Tạo hồ sơ và cấp quyền phân hệ.
            </DialogDescription>
            <form onSubmit={handleCreateStaff} className="space-y-4 pt-2">
              {formError && (
                <div className="rounded-lg border border-destructive/30 bg-danger-subtle p-3 text-xs text-destructive flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Tên đăng nhập (4-15 ký tự)">
                  <input
                    required
                    pattern="[A-Za-z][A-Za-z0-9]{3,14}"
                    placeholder="vd: staffhuong"
                    className={inputClass}
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""))}
                  />
                </Field>
                <Field label="Mật khẩu khởi tạo (≥10 ký tự)">
                  <div className="relative">
                    <input
                      required
                      type={showNewPassword ? "text" : "password"}
                      placeholder="Mật khẩu ban đầu"
                      className={`${inputClass} pr-9`}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={showNewPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      onClick={() => setShowNewPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-0.5"
                    >
                      {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </Field>
                <Field label="Họ và tên">
                  <input
                    required
                    placeholder="Nguyễn Văn A"
                    className={inputClass}
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                  />
                </Field>
                <Field label="Số điện thoại liên hệ">
                  <input
                    required
                    type="tel"
                    placeholder="090xxxxxxx"
                    className={inputClass}
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                  />
                </Field>
                <Field label="Email nhân sự">
                  <input
                    required
                    type="email"
                    placeholder="staff@yofaso.vn"
                    className={inputClass}
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                  />
                </Field>
                <Field label="Vai trò phân công">
                  <select
                    className={inputClass}
                    value={newRoleId}
                    onChange={(e) => setNewRoleId(e.target.value)}
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </Field>
                {newRoleId === "VT005" && (
                  <div className="sm:col-span-2">
                    <Field label="Khu vực phụ trách (tuyến giao Shipper — nội thành Đà Nẵng)">
                      <DaNangAreaPicker
                        value={newServiceAreas}
                        onChange={setNewServiceAreas}
                        disabled={submitting}
                      />
                    </Field>
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="outline" onClick={() => setAddModalOpen(false)}>
                  Hủy bỏ
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Tạo tài khoản nhân viên
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL 2: EDIT STAFF */}
      {editTarget && (
        <Dialog open onOpenChange={(open) => !open && setEditTarget(null)}>
          <DialogContent className="max-w-lg">
            <DialogTitle>Chỉnh sửa thông tin nhân viên @{editTarget.username}</DialogTitle>
            <DialogDescription>
              Admin có thể cập nhật thông tin cá nhân và vai trò phân quyền dùm nhân viên.
            </DialogDescription>
            <form onSubmit={handleEditStaff} className="space-y-4 pt-2">
              {formError && (
                <div className="rounded-lg border border-destructive/30 bg-danger-subtle p-3 text-xs text-destructive flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Họ và tên">
                  <input
                    required
                    className={inputClass}
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                  />
                </Field>
                <Field label="Số điện thoại">
                  <input
                    required
                    type="tel"
                    className={inputClass}
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                  />
                </Field>
                <Field label="Email">
                  <input
                    required
                    type="email"
                    className={inputClass}
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                  />
                </Field>
                <Field label="Giới tính">
                  <select
                    className={inputClass}
                    value={editGender}
                    onChange={(e) => setEditGender(e.target.value)}
                  >
                    <option value="NAM">Nam</option>
                    <option value="NU">Nữ</option>
                    <option value="KHAC">Khác</option>
                  </select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Vai trò phân quyền hệ thống">
                    <select
                      className={inputClass}
                      value={editRoleId}
                      onChange={(e) => setEditRoleId(e.target.value)}
                    >
                      {ROLE_OPTIONS.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                {editRoleId === "VT005" && (
                  <div className="sm:col-span-2">
                    <Field label="Khu vực phụ trách (tuyến giao Shipper — nội thành Đà Nẵng)">
                      <DaNangAreaPicker
                        value={editServiceAreas}
                        onChange={setEditServiceAreas}
                        disabled={submitting}
                      />
                    </Field>
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
                  Hủy bỏ
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Lưu thay đổi
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL 3: ADMIN RESETS PASSWORD FOR STAFF WITH OTP */}
      {otpResetTarget && (
        <Dialog open onOpenChange={(open) => !open && setOtpResetTarget(null)}>
          <DialogContent className="max-w-lg">
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-accent-hover" />
              Đổi mật khẩu cho nhân sự @{otpResetTarget.username}
            </DialogTitle>
            <DialogDescription>
              Hệ thống bắt buộc xác thực mã OTP gửi về email nhân sự (<code>{otpResetTarget.email}</code>) để đảm bảo an toàn truy cập.
            </DialogDescription>

            <div className="space-y-4 pt-2">
              {otpResetError && (
                <div className="rounded-lg border border-destructive/30 bg-danger-subtle p-3 text-xs text-destructive flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>{otpResetError}</span>
                </div>
              )}

              {!otpSent ? (
                <div className="rounded-xl border border-border bg-surface-muted/50 p-4 space-y-3">
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Nhân viên <strong>{otpResetTarget.fullName}</strong> quên mật khẩu? Bấm nút bên dưới để gửi mã OTP 6 số xác thực đến hộp thư của nhân viên.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={otpCooldown > 0}
                    onClick={handleSendStaffOtp}
                    className="border-accent text-accent-hover hover:bg-accent-subtle"
                  >
                    {otpCooldown > 0
                      ? `Chờ gửi lại (${otpCooldown}s)`
                      : `Gửi mã OTP đến ${otpResetTarget.email}`}
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-lg bg-success-subtle border border-success/30 p-3 text-xs text-success flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Mã OTP đã được gửi đến {otpResetTarget.email}. Hãy yêu cầu nhân viên đọc mã 6 số.</span>
                  </div>

                  <Field label="Mã OTP 6 chữ số (từ email nhân viên)">
                    <input
                      maxLength={6}
                      placeholder="123456"
                      className={`${inputClass} font-mono text-center text-base font-bold tracking-widest`}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                    />
                  </Field>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Mật khẩu mới (≥10 ký tự)">
                      <div className="relative">
                        <input
                          type={showStaffNewPassword ? "text" : "password"}
                          placeholder="Mật khẩu mới"
                          className={`${inputClass} pr-9`}
                          value={staffNewPassword}
                          onChange={(e) => setStaffNewPassword(e.target.value)}
                        />
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={showStaffNewPassword ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"}
                          onClick={() => setShowStaffNewPassword((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-0.5"
                        >
                          {showStaffNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </Field>
                    <Field label="Xác nhận mật khẩu">
                      <div className="relative">
                        <input
                          type={showStaffConfirmPassword ? "text" : "password"}
                          placeholder="Nhập lại mật khẩu"
                          className={`${inputClass} pr-9`}
                          value={staffConfirmPassword}
                          onChange={(e) => setStaffConfirmPassword(e.target.value)}
                        />
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={showStaffConfirmPassword ? "Ẩn xác nhận mật khẩu" : "Hiện xác nhận mật khẩu"}
                          onClick={() => setShowStaffConfirmPassword((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors p-0.5"
                        >
                          {showStaffConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </Field>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={otpCooldown > 0}
                      onClick={handleSendStaffOtp}
                      className="text-xs text-muted-foreground"
                    >
                      {otpCooldown > 0 ? `Gửi lại OTP (${otpCooldown}s)` : "Chưa nhận được mã? Gửi lại"}
                    </Button>
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" onClick={() => setOtpResetTarget(null)}>
                        Hủy bỏ
                      </Button>
                      <Button
                        type="button"
                        disabled={resettingPassword || !otpCode || !staffNewPassword}
                        onClick={handleConfirmStaffPasswordReset}
                      >
                        {resettingPassword && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Cập nhật mật khẩu
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* CONFIRM DIALOG: LOCK / UNLOCK STAFF */}
      {statusTarget && (
        <ConfirmDialog
          open={Boolean(statusTarget)}
          title={
            statusTarget.status === "HOAT_DONG"
              ? `Xác nhận khóa tài khoản nhân viên?`
              : `Xác nhận mở khóa tài khoản nhân viên?`
          }
          description={
            statusTarget.status === "HOAT_DONG" ? (
              <span>
                Nhân viên <strong>{statusTarget.fullName}</strong> (@{statusTarget.username}) sẽ bị khóa quyền truy cập cổng POS/Kho/Vận chuyển.
              </span>
            ) : (
              <span>
                Kích hoạt lại trạng thái hoạt động cho nhân viên <strong>{statusTarget.fullName}</strong> (@{statusTarget.username}).
              </span>
            )
          }
          tone={statusTarget.status === "HOAT_DONG" ? "warning" : "success"}
          confirmLabel={statusTarget.status === "HOAT_DONG" ? "Khóa tài khoản" : "Mở khóa tài khoản"}
          loading={submitting}
          onConfirm={handleToggleStatus}
          onClose={() => setStatusTarget(null)}
        />
      )}

      {/* CONFIRM DIALOG: DELETE STAFF */}
      {deleteTarget && (
        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title={`Xác nhận xóa nhân sự @${deleteTarget.username}?`}
          description={
            <span>
              Hành động này sẽ xóa hoặc khóa bảo toàn hồ sơ nhân sự của <strong>{deleteTarget.fullName}</strong>. Nếu nhân viên đã từng tạo đơn hàng hoặc ca làm việc, hệ thống sẽ tự động khóa để bảo toàn dữ liệu lịch sử đối soát.
            </span>
          }
          tone="danger"
          confirmLabel="Xác nhận xóa / khóa"
          loading={submitting}
          onConfirm={handleDeleteStaff}
          onClose={() => setDeleteTarget(null)}
        />
      )}

      {/* MODAL: STAFF DETAIL */}
      {staffDetailModal && (
        <Dialog open onOpenChange={(open) => !open && setStaffDetailModal(null)}>
          <DialogContent className="max-w-lg">
            <DialogTitle>Hồ sơ nhân sự: {staffDetailModal.fullName}</DialogTitle>
            <DialogDescription>
              Thông tin chi tiết tài khoản nhân sự và phân quyền hệ thống nội bộ.
            </DialogDescription>
            <div className="grid gap-3 pt-2 text-sm sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Mã nhân viên</p>
                <p className="font-mono font-bold text-foreground">{staffDetailModal.userId}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Tên đăng nhập</p>
                <p className="font-mono font-bold text-accent">@{staffDetailModal.username}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Họ và tên</p>
                <p className="font-semibold text-foreground">{staffDetailModal.fullName}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Số điện thoại</p>
                <p className="font-mono text-foreground">{staffDetailModal.phone || "—"}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Email nội bộ</p>
                <p className="font-mono text-foreground truncate">{staffDetailModal.email || "—"}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Giới tính</p>
                <p className="font-semibold text-foreground">{vnLabel(staffDetailModal.gender) || "—"}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3 sm:col-span-2">
                <p className="text-xs text-muted-foreground">Vai trò & Phân quyền RBAC</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {staffDetailModal.roles?.map((r) => (
                    <Badge key={r.roleId} tone="info">
                      {r.label || vnLabel(r.name)}
                    </Badge>
                  ))}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3 sm:col-span-2">
                <p className="text-xs text-muted-foreground">Địa chỉ liên hệ</p>
                <p className="text-foreground">{staffDetailModal.address || "Chưa thiết lập"}</p>
              </div>
              {staffDetailModal.serviceAreas && (
                <div className="rounded-lg border border-border bg-muted/20 p-3 sm:col-span-2">
                  <p className="text-xs text-muted-foreground">Khu vực phụ trách (tuyến giao Shipper)</p>
                  <p className="font-semibold text-foreground">{staffDetailModal.serviceAreas}</p>
                </div>
              )}
              <div className="rounded-lg border border-border bg-muted/20 p-3 sm:col-span-2">
                <p className="text-xs text-muted-foreground">Trạng thái tài khoản</p>
                <div className="mt-1">
                  <Badge tone={staffDetailModal.status === "KHOA_TAM_THOI" ? "danger" : "success"}>
                    {staffDetailModal.status === "KHOA_TAM_THOI" ? "Đã khóa tạm thời" : "Đang hoạt động"}
                  </Badge>
                </div>
              </div>
            </div>
            <div className="flex justify-end pt-3">
              <Button variant="outline" onClick={() => setStaffDetailModal(null)}>
                Đóng
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL: SHIFT DETAIL */}
      {shiftDetailModal && (
        <Dialog open onOpenChange={(open) => !open && setShiftDetailModal(null)}>
          <DialogContent className="max-w-lg">
            <DialogTitle>Chi tiết ca làm việc: {shiftDetailModal.shiftId}</DialogTitle>
            <DialogDescription>
              Thông tin kiểm đếm tiền mặt và đối soát ca làm việc thu ngân tại quầy.
            </DialogDescription>
            <div className="grid gap-3 pt-2 text-sm sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Mã ca làm việc</p>
                <p className="font-mono font-bold text-accent">{shiftDetailModal.shiftId}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Thu ngân phụ trách</p>
                <p className="font-semibold text-foreground">{shiftDetailModal.cashierName}</p>
                <p className="font-mono text-xs text-muted-foreground">{shiftDetailModal.cashierId}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Thời gian mở ca</p>
                <p className="font-mono text-xs text-foreground">{shiftDetailModal.openedAt?.replace("T", " ") || "—"}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Thời gian đóng ca</p>
                <p className="font-mono text-xs text-foreground">{shiftDetailModal.closedAt?.replace("T", " ") || "Chưa đóng ca"}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Tiền mặt đầu ca</p>
                <p className="font-mono font-bold text-foreground">{vnd(shiftDetailModal.openingCash)}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Doanh thu tiền mặt trong ca</p>
                <p className="font-mono font-bold text-foreground">
                  {vnd(Number(shiftDetailModal.cashSales ?? 0))}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Tiền mặt COD nhận từ Shipper</p>
                <p className="font-mono font-bold text-foreground">
                  {vnd(Number(shiftDetailModal.codCashIn ?? 0))}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Doanh thu VietQR tại quầy (tham khảo)</p>
                <p className="font-mono font-bold text-muted-foreground">
                  {vnd(Number(shiftDetailModal.vietQrSales ?? 0))}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Phiếu thu thêm két (+)</p>
                <p className="font-mono font-bold text-success">
                  +{vnd(Number(shiftDetailModal.otherCashIn ?? 0))}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Hoàn trả khách / Chi khác (-)</p>
                <p className="font-mono font-bold text-destructive">
                  -{vnd(Number(shiftDetailModal.cashRefunds ?? 0) + Number(shiftDetailModal.otherCashOut ?? 0))}
                </p>
                {(Number(shiftDetailModal.cashRefunds ?? 0) > 0 || Number(shiftDetailModal.otherCashOut ?? 0) > 0) && (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Hoàn hàng: {vnd(Number(shiftDetailModal.cashRefunds ?? 0))} · Chi khác: {vnd(Number(shiftDetailModal.otherCashOut ?? 0))}
                  </p>
                )}
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Tiền mặt sổ sách dự kiến</p>
                <p className="font-mono font-bold text-accent">
                  {vnd(Number(shiftDetailModal.expectedCash ?? shiftDetailModal.openingCash))}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Tiền mặt kiểm đếm thực tế</p>
                <p className="font-mono font-bold text-foreground">
                  {shiftDetailModal.countedCash != null ? vnd(shiftDetailModal.countedCash) : "Chưa kiểm đếm"}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Trạng thái ca</p>
                <div className="mt-1">
                  <Badge
                    tone={
                      shiftDetailModal.status === "DA_PHE_DUYET_BAN_GIAO" || shiftDetailModal.status === "DA_DUYET"
                        ? "success"
                        : shiftDetailModal.status === "DA_DONG_CHO_DUYET"
                        ? "warning"
                        : "neutral"
                    }
                  >
                    {vnLabel(shiftDetailModal.status)}
                  </Badge>
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Chênh lệch (Thực tế − Dự kiến)</p>
                {(() => {
                  const expected = Number(shiftDetailModal.expectedCash ?? shiftDetailModal.openingCash);
                  const diff =
                    shiftDetailModal.countedCash != null
                      ? Number(shiftDetailModal.countedCash) - expected
                      : 0;
                  return (
                    <p
                      className={`font-mono font-bold ${
                        shiftDetailModal.countedCash == null
                          ? "text-muted-foreground"
                          : diff === 0
                          ? "text-success"
                          : "text-destructive"
                      }`}
                    >
                      {shiftDetailModal.countedCash != null ? vnd(diff) : "—"}
                    </p>
                  );
                })()}
              </div>
              {shiftDetailModal.note && (
                <div className="rounded-lg border border-border bg-muted/20 p-3 sm:col-span-2">
                  <p className="text-xs text-muted-foreground">Ghi chú giải trình của thu ngân</p>
                  <p className="text-foreground">{shiftDetailModal.note}</p>
                </div>
              )}
              {shiftDetailModal.cashMovements && shiftDetailModal.cashMovements.length > 0 && (
                <div className="rounded-lg border border-border bg-muted/20 p-3 sm:col-span-2 space-y-1.5">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Phiếu Thu / Chi két trong ca ({shiftDetailModal.cashMovements.length})
                  </p>
                  <div className="max-h-36 space-y-1 overflow-y-auto text-xs">
                    {shiftDetailModal.cashMovements.map((m) => (
                      <div key={m.id} className="flex items-start justify-between gap-2 border-b border-border/60 pb-1 last:border-b-0">
                        <div>
                          <span className={`font-semibold ${m.type === "THU" ? "text-success" : "text-destructive"}`}>
                            {vnLabel(m.type)} · {vnLabel(m.category)}
                          </span>
                          <p className="text-muted-foreground">
                            {m.reason} {m.orderId ? `(#${m.orderId})` : ""}
                          </p>
                        </div>
                        <span className={`shrink-0 font-mono font-bold ${m.type === "THU" ? "text-success" : "text-destructive"}`}>
                          {m.type === "THU" ? "+" : "-"}{vnd(Number(m.amount))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {shiftDetailModal.editedPaymentOrders && shiftDetailModal.editedPaymentOrders.length > 0 && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 sm:col-span-2 space-y-1.5">
                  <p className="text-xs font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Cảnh báo: {shiftDetailModal.editedPaymentOrders.length} đơn POS bị sửa thông tin / PTTT trong ca
                  </p>
                  <div className="max-h-32 space-y-1 overflow-y-auto text-xs">
                    {shiftDetailModal.editedPaymentOrders.map((o) => (
                      <div key={o.orderId} className="border-b border-amber-500/20 pb-1 last:border-b-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold">#{o.orderId} · {o.recipientName || "Khách lẻ"}</span>
                          <span className="font-mono">{vnd(Number(o.total ?? 0))} ({vnLabel(o.paymentMethod || "")})</span>
                        </div>
                        {o.orderNote && (
                          <p className="mt-0.5 text-[11px] text-amber-900/90 dark:text-amber-100/90 line-clamp-2">{o.orderNote}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-between items-center pt-3">
              <div className="flex gap-2">
                {shiftDetailModal.status === "DA_DONG_CHO_DUYET" && (
                  <>
                    <Button
                      variant="success"
                      size="sm"
                      disabled={approvingShift}
                      onClick={() => handleApproveShift(shiftDetailModal)}
                    >
                      <ShieldCheck className="mr-1 h-3.5 w-3.5" />
                      Duyệt đóng ca
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={rejectingShift}
                      onClick={() => handleRejectShift(shiftDetailModal)}
                    >
                      <Undo2 className="mr-1 h-3.5 w-3.5" />
                      Yêu cầu đếm lại
                    </Button>
                  </>
                )}
              </div>
              <Button variant="outline" onClick={() => setShiftDetailModal(null)}>
                Đóng
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL: DAMAGED INVENTORY RESOLUTION */}
      {damagedModalItem && (
        <Dialog open onOpenChange={(open) => !open && setDamagedModalItem(null)}>
          <DialogContent className="max-w-lg">
            <DialogTitle>Xử lý sản phẩm kho hàng lỗi</DialogTitle>
            <DialogDescription>
              {damagedModalItem.productName} · SL: {damagedModalItem.quantity} · Đơn tham chiếu:{" "}
              {damagedModalItem.orderId ? `#${damagedModalItem.orderId}` : "—"}
            </DialogDescription>
            <form onSubmit={handleResolveDamaged} className="space-y-3 pt-2">
              <Field label="Hướng xử lý cuối cùng">
                <select
                  className={inputClass}
                  value={damagedAction}
                  onChange={(e) =>
                    setDamagedAction(
                      e.target.value as "PHUC_HOI_TON_KHO" | "DA_THANH_LY" | "DA_XUAT_HUY"
                    )
                  }
                >
                  <option value="PHUC_HOI_TON_KHO">
                    Đã giặt ủi / gắn lại tem → Phục hồi tồn kho bán chính (+{damagedModalItem.quantity})
                  </option>
                  <option value="DA_THANH_LY">
                    Đã bán thanh lý hàng lỗi (ghi nhận số tiền thu hồi)
                  </option>
                  <option value="DA_XUAT_HUY">
                    Hư hỏng nặng không thể khắc phục → Xuất hủy khỏi sổ
                  </option>
                </select>
              </Field>

              {damagedAction === "DA_THANH_LY" && (
                <Field label="Số tiền thu hồi từ thanh lý (VNĐ)">
                  <input
                    type="number"
                    min={0}
                    className={`${inputClass} font-mono`}
                    placeholder="VD: 150000"
                    value={damagedRecoveredAmount}
                    onChange={(e) => setDamagedRecoveredAmount(e.target.value)}
                  />
                </Field>
              )}

              <Field
                label={
                  damagedAction === "DA_XUAT_HUY"
                    ? "Biên bản / Lý do xuất hủy (bắt buộc)"
                    : "Ghi chú xử lý (tùy chọn)"
                }
              >
                <textarea
                  className={`${inputClass} h-20 py-2`}
                  required={damagedAction === "DA_XUAT_HUY"}
                  placeholder="Nhập tình trạng thực tế, người kiểm tra hoặc phương án xử lý..."
                  value={damagedNote}
                  onChange={(e) => setDamagedNote(e.target.value)}
                />
              </Field>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDamagedModalItem(null)}
                  disabled={resolvingDamaged}
                >
                  Hủy
                </Button>
                <Button type="submit" disabled={resolvingDamaged}>
                  {resolvingDamaged && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  Xác nhận chốt phương án
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL: MOVEMENT DETAIL */}
      {movementDetailModal && (
        <Dialog open onOpenChange={(open) => !open && setMovementDetailModal(null)}>
          <DialogContent className="max-w-lg">
            <DialogTitle>Chi tiết biến động kho: {movementDetailModal.movementId}</DialogTitle>
            <DialogDescription>
              Dữ liệu biến động tồn kho chi tiết ghi nhận trong cơ sở dữ liệu.
            </DialogDescription>
            <div className="grid gap-3 pt-2 text-sm sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Mã biến động</p>
                <p className="font-mono font-bold text-accent">{movementDetailModal.movementId}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Thời gian thực hiện</p>
                <p className="font-mono text-xs text-foreground">{movementDetailModal.createdAt?.replace("T", " ") || "—"}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3 sm:col-span-2">
                <p className="text-xs text-muted-foreground">Sản phẩm & Biến thể</p>
                <p className="font-semibold text-foreground">{movementDetailModal.productName}</p>
                <div className="mt-1 flex items-center gap-2">
                  <Badge tone="neutral">Màu {movementDetailModal.color}</Badge>
                  <Badge tone="neutral">Size {movementDetailModal.size}</Badge>
                  <span className="font-mono text-xs text-muted-foreground">{movementDetailModal.variantId}</span>
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Loại biến động</p>
                <div className="mt-1">
                  <Badge tone="info">{vnLabel(movementDetailModal.type)}</Badge>
                </div>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Số lượng thay đổi</p>
                <p className="font-mono font-bold text-lg">
                  <span className={movementDetailModal.delta > 0 ? "text-success" : movementDetailModal.delta < 0 ? "text-destructive" : ""}>
                    {movementDetailModal.delta > 0 ? `+${movementDetailModal.delta}` : movementDetailModal.delta}
                  </span>
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Tồn trước biến động</p>
                <p className="font-mono font-bold text-foreground">{movementDetailModal.beforeStock}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Tồn sau biến động</p>
                <p className="font-mono font-bold text-foreground text-success">{movementDetailModal.afterStock}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Người thực hiện</p>
                <p className="font-semibold text-foreground">{movementDetailModal.performerName || movementDetailModal.performerId || "Hệ thống"}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Mã chứng từ / Đơn tham chiếu</p>
                <p className="font-mono text-foreground">{movementDetailModal.referenceId || "—"}</p>
              </div>
              {movementDetailModal.reason && (
                <div className="rounded-lg border border-border bg-muted/20 p-3 sm:col-span-2">
                  <p className="text-xs text-muted-foreground">Lý do / Giải trình</p>
                  <p className="text-foreground">{movementDetailModal.reason}</p>
                </div>
              )}
            </div>
            <div className="flex justify-end pt-3">
              {["NHAP_KHO_BO_SUNG", "NHAP_KHO_HANG_HOAN", "XUAT_KHO_GIAO_HANG"].includes(movementDetailModal.type) && (
                <PrintStockSlip title={vnLabel(movementDetailModal.type)} lines={[
                  movementDetailModal.movementId + " · " + (movementDetailModal.referenceId || "—"),
                  movementDetailModal.createdAt,
                  [movementDetailModal.variantId, movementDetailModal.productName, movementDetailModal.color, movementDetailModal.size].join(" · "),
                  "Số lượng hàng: " + (movementDetailModal.quantity ?? Math.abs(movementDetailModal.delta)),
                  "Thay đổi tồn bán: " + movementDetailModal.delta,
                  "Người ghi sổ: " + (movementDetailModal.performerName || movementDetailModal.performerId || "Hệ thống"),
                  movementDetailModal.reason || "",
                ]} />
              )}
              <Button variant="outline" onClick={() => setMovementDetailModal(null)}>
                Đóng
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL: CREATE / EDIT 3PL CARRIER */}
      {carrierModalOpen && (
        <Dialog open onOpenChange={(open) => !open && setCarrierModalOpen(false)}>
          <DialogContent className="max-w-lg">
            <DialogTitle>
              {editingCarrier ? `Chỉnh sửa đối tác ${editingCarrier.name}` : "Thêm đối tác vận chuyển"}
            </DialogTitle>
            <DialogDescription>
              Đơn vị vận chuyển ngoài hoặc đội xe gom hàng hợp tác để Kho bàn giao đơn ngoại tỉnh kèm mã vận đơn.
            </DialogDescription>
            <form onSubmit={handleSaveCarrier} className="space-y-3 pt-2">
              <Field label="Tên đơn vị vận chuyển / Đội xe">
                <input
                  required
                  placeholder="VD: Giao Hàng Nhanh (GHN)"
                  className={inputClass}
                  value={carrierName}
                  onChange={(e) => setCarrierName(e.target.value)}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Phạm vi phục vụ">
                  <select
                    className={inputClass}
                    value={carrierServiceType}
                    onChange={(e) =>
                      setCarrierServiceType(e.target.value as "NOI_TINH" | "LIEN_TINH" | "TOAN_QUOC")
                    }
                  >
                    <option value="TOAN_QUOC">{vnLabel("TOAN_QUOC")}</option>
                    <option value="LIEN_TINH">{vnLabel("LIEN_TINH")}</option>
                    <option value="NOI_TINH">{vnLabel("NOI_TINH")}</option>
                  </select>
                </Field>
                <Field label="Số điện thoại / Hotline">
                  <input
                    placeholder="VD: 1900 636677"
                    className={inputClass}
                    value={carrierPhone}
                    onChange={(e) => setCarrierPhone(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Mẫu đường dẫn tra cứu vận đơn (chứa {code})">
                <input
                  placeholder="https://donhang.ghn.vn/?order_code={code}"
                  className={`${inputClass} font-mono text-xs`}
                  value={carrierTrackingTpl}
                  onChange={(e) => setCarrierTrackingTpl(e.target.value)}
                />
              </Field>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setCarrierModalOpen(false)} disabled={savingCarrier}>
                  Hủy
                </Button>
                <Button type="submit" disabled={savingCarrier}>
                  {savingCarrier && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                  {editingCarrier ? "Lưu cập nhật" : "Thêm đối tác"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* CONFIRM DIALOG: DELETE 3PL CARRIER */}
      {deleteCarrierTarget && (
        <ConfirmDialog
          open={Boolean(deleteCarrierTarget)}
          title={`Xác nhận xóa đối tác ${deleteCarrierTarget.name}?`}
          description={
            <span>
              Nếu đối tác này đã từng vận chuyển đơn hàng cho shop, hệ thống sẽ chuyển sang trạng thái <strong>Ngừng hợp tác</strong> để giữ nguyên lịch sử vận đơn.
            </span>
          }
          tone="danger"
          confirmLabel="Xác nhận xóa / ngừng hợp tác"
          loading={savingCarrier}
          onConfirm={handleDeleteCarrier}
          onClose={() => setDeleteCarrierTarget(null)}
        />
      )}

      {/* MODAL: AUDIT LOG DETAIL */}
      {logDetailModal && (
        <Dialog open onOpenChange={(open) => !open && setLogDetailModal(null)}>
          <DialogContent className="max-w-lg">
            <DialogTitle>Sự kiện kiểm toán #{logDetailModal.id}</DialogTitle>
            <DialogDescription>
              Chi tiết nhật ký kiểm toán hành vi trọng yếu của hệ thống.
            </DialogDescription>
            <div className="space-y-3 pt-2 text-sm">
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Thời gian ghi nhận</p>
                <p className="font-mono font-bold text-foreground">{logDetailModal.time}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Tài khoản thực hiện (Actor)</p>
                <p className="font-semibold text-foreground">{logDetailModal.actor}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Hành động trọng yếu (Action)</p>
                <p className="font-semibold text-accent">{logDetailModal.action}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground">Lý do / Nội dung chi tiết</p>
                <p className="text-foreground">{logDetailModal.reason}</p>
              </div>
            </div>
            <div className="flex justify-end pt-3">
              <Button variant="outline" onClick={() => setLogDetailModal(null)}>
                Đóng
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
