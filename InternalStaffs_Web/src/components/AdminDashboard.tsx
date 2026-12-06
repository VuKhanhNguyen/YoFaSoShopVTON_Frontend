"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BarChart3,
  ChartNoAxesCombined,
  ScanLine,
  ShoppingBag,
  ShieldCheck,
  MessageCircle,
  CheckCircle2,
  User,
  LogOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { StaffHeader } from "@/components/staff-header";
import { useAuth, useRequireAuth } from "@/lib/auth";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { useStaffNotifications } from "@/lib/notification-context";
import { api } from "@/lib/api";
import {
  type AdminOrder,
  type AdminVoucher,
  type AdminReview,
  type AuditEntry,
} from "@/lib/admin";
import { Finance } from "@/components/admin/finance";
import { Analytics } from "@/components/admin/analytics";
import { ProductCrudStudio } from "@/components/admin/product-crud-studio";
import { AdminOperations } from "@/components/admin/operations";
import { Governance } from "@/components/admin/governance";
import { LiveChatCSKH } from "@/components/admin/live-chat";
import { ProfileModal } from "@/components/admin/profile-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { AdminFooter } from "@/components/admin-footer";

type Tab = "finance" | "analytics" | "studio" | "operations" | "livechat" | "governance";

const TABS = [
  { key: "finance", label: "Tổng quan & Tài chính", icon: BarChart3 },
  { key: "analytics", label: "Phân tích VTON & AI", icon: ChartNoAxesCombined },
  { key: "studio", label: "Quản lý sản phẩm", icon: ScanLine },
  { key: "operations", label: "Vận hành & Khách hàng", icon: ShoppingBag },
  { key: "livechat", label: "Live Chat CSKH", icon: MessageCircle },
  { key: "governance", label: "Phê duyệt & Phân quyền", icon: ShieldCheck },
] as const;

type OpsView = "orders" | "vouchers" | "reviews" | "customers";
type GovView = "shift" | "stock" | "staff" | "logs";

const VALID_TABS: readonly Tab[] = ["finance", "analytics", "studio", "operations", "livechat", "governance"];
const VALID_OPS_VIEWS: readonly OpsView[] = ["orders", "vouchers", "reviews", "customers"];
const VALID_GOV_VIEWS: readonly GovView[] = ["shift", "stock", "staff", "logs"];

function AdminSearchParamsSync({
  onSync,
}: {
  onSync: (params: { tab?: Tab; opsView?: OpsView; govView?: GovView; order?: string | null }) => void;
}) {
  const sp = useSearchParams();
  const tabParam = sp.get("tab");
  const viewParam = sp.get("view");
  const orderParam = sp.get("order");

  useEffect(() => {
    const nextTab = VALID_TABS.includes(tabParam as Tab) ? (tabParam as Tab) : undefined;
    const nextOps = VALID_OPS_VIEWS.includes(viewParam as OpsView) ? (viewParam as OpsView) : undefined;
    const nextGov = VALID_GOV_VIEWS.includes(viewParam as GovView) ? (viewParam as GovView) : undefined;
    if (nextTab || nextOps || nextGov || orderParam) {
      onSync({ tab: nextTab, opsView: nextOps, govView: nextGov, order: orderParam });
    }
  }, [tabParam, viewParam, orderParam, onSync]);

  return null;
}

const ADMIN_ROLES = ["ROLE_SHOP_ADMIN"] as const;

export function AdminDashboard({ initialTab = "finance" }: { initialTab?: Tab }) {
  const { user, ready, authorized } = useRequireAuth(ADMIN_ROLES);
  const { logout } = useAuth();
  const { chatPingCount } = useStaffNotifications();
  const router = useRouter();

  const [tab, setTab] = usePersistedState<Tab>("admin:tab", initialTab, {
    userId: user?.code,
    enabled: Boolean(authorized && user?.code),
  });
  const [opsView, setOpsView] = useState<OpsView | undefined>(undefined);
  const [opsOrder, setOpsOrder] = useState<string | null>(null);
  const [govView, setGovView] = useState<GovView | undefined>(undefined);
  const [chatUnread, setChatUnread] = useState(0);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [vouchers, setVouchers] = useState<AdminVoucher[]>([]);
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [logs, setLogs] = useState<AuditEntry[]>([]);

  const handleSearchSync = useCallback(
    (p: { tab?: Tab; opsView?: OpsView; govView?: GovView; order?: string | null }) => {
      if (p.tab) setTab(p.tab);
      if (p.opsView) setOpsView(p.opsView);
      if (p.govView) setGovView(p.govView);
      if (p.order) {
        setTab("operations");
        setOpsView("orders");
        setOpsOrder(p.order);
      }
    },
    [],
  );

  useEffect(() => {
    if (!ready || !user || user.role !== "ROLE_SHOP_ADMIN") return;
    let active = true;
    const pollUnread = () => {
      if (document.visibilityState !== "visible") return;
      api<{ unreadMessages: number }>("/admin/chat/unread-count")
        .then((res) => {
          if (active) setChatUnread(res.unreadMessages || 0);
        })
        .catch(() => {});
    };
    pollUnread();
    const timer = setInterval(pollUnread, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [ready, user, chatPingCount]);

  // Modals for sidebar bottom
  const [profileOpen, setProfileOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      router.push("/login");
    } finally {
      setLoggingOut(false);
      setLogoutConfirmOpen(false);
    }
  };

  const log = (action: string, reason: string) =>
    setLogs((prev) => [
      {
        id: `LOG-${Date.now()}-${prev.length}`,
        time: new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }),
        actor: `${user?.name || "Quản trị viên"} · Chủ shop`,
        action,
        reason,
      },
      ...prev,
    ]);

  if (!ready || !user || !authorized) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-muted-foreground">
        Đang kiểm tra phiên đăng nhập…
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-foreground">
      <Suspense fallback={null}>
        <AdminSearchParamsSync onSync={handleSearchSync} />
      </Suspense>
      <StaffHeader title="ADMIN" className="min-h-14 py-1.5 sm:h-14 sm:py-0 sm:flex-nowrap">
        <span className="hidden items-center gap-1.5 text-xs text-muted-foreground sm:flex">
          <CheckCircle2 className="h-3.5 w-3.5 text-success" />
          Cổng điều hành chủ shop
        </span>
      </StaffHeader>

      <div className="flex flex-1 flex-col lg:flex-row">
        {/* Navigation Sidebar (Sticky fixed on scroll) */}
        <aside className="sticky top-14 z-30 shrink-0 border-b border-border bg-surface/95 backdrop-blur-xs lg:w-56 lg:border-b-0 lg:border-r lg:self-start lg:h-[calc(100dvh-3.5rem)] lg:overflow-y-auto">
          <div className="hidden px-5 pb-3 pt-6 lg:block">
            <p className="text-xs font-bold uppercase text-accent-hover">YoFaSo workspace</p>
            <p className="mt-1 text-xs text-muted-foreground">Quản trị đa kênh</p>
          </div>
          <nav aria-label="Phân hệ quản trị" className="flex gap-1 overflow-x-auto p-3 lg:flex-col lg:pb-6">
            {TABS.map((t) => (
              <Button
                key={t.key}
                aria-current={tab === t.key ? "page" : undefined}
                variant={tab === t.key ? "default" : "ghost"}
                className="h-auto justify-start py-3 text-xs lg:whitespace-normal lg:text-left"
                onClick={() => setTab(t.key)}
              >
                <t.icon />
                <span className="flex-1 text-left">{t.label}</span>
                {t.key === "livechat" && chatUnread > 0 && (
                  <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 font-mono text-[10px] font-bold text-white">
                    {chatUnread > 99 ? "99+" : chatUnread}
                  </span>
                )}
              </Button>
            ))}

            {/* Vạch phân cách ngăn cách các tab chức năng với phần tài khoản */}
            <div className="hidden my-2 border-t border-border lg:block" />
            <div className="mx-1 w-px self-stretch bg-border lg:hidden" />

            {/* Hồ sơ quản trị & Đăng xuất nằm ngay dưới các tab sidebar */}
            <div className="flex gap-1 lg:flex-col">
              <Button
                variant="ghost"
                className="h-auto justify-start py-3 text-xs font-semibold text-foreground hover:bg-muted lg:whitespace-normal lg:text-left"
                onClick={() => setProfileOpen(true)}
              >
                <User className="h-4 w-4 text-accent-hover shrink-0" />
                Hồ sơ quản trị
              </Button>
              <Button
                variant="ghost"
                className="h-auto justify-start py-3 text-xs font-semibold text-destructive hover:bg-danger-subtle hover:text-destructive lg:whitespace-normal lg:text-left"
                onClick={() => setLogoutConfirmOpen(true)}
              >
                <LogOut className="h-4 w-4 shrink-0" />
                Đăng xuất
              </Button>
            </div>
          </nav>
        </aside>

        {/* Main Content Area */}
        <main className="min-w-0 flex-1 px-4 py-6 md:px-7 lg:px-8 flex flex-col justify-between">
          <div className="mx-auto w-full max-w-[1440px]">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 text-[11px] text-muted-foreground">
              <span>Chủ shop / {TABS.find((t) => t.key === tab)?.label}</span>
              <span className="rounded-full bg-accent-subtle px-3 py-1 text-accent-hover">Your Fashion, Your Own Soul</span>
            </div>

            <div hidden={tab !== "finance"}>
              <Finance />
            </div>
            <div hidden={tab !== "analytics"}>
              <Analytics />
            </div>
            <div hidden={tab !== "studio"}>
              <ProductCrudStudio isActive={tab === "studio"} onAuditLog={log} />
            </div>
            <div hidden={tab !== "operations"}>
              <AdminOperations
                orders={orders}
                setOrders={setOrders}
                vouchers={vouchers}
                setVouchers={setVouchers}
                reviews={reviews}
                setReviews={setReviews}
                log={log}
                initialView={opsView}
                highlightOrderId={opsOrder}
              />
            </div>
            <div hidden={tab !== "livechat"}>
              <LiveChatCSKH isActive={tab === "livechat"} onUnreadChange={setChatUnread} />
            </div>
            <div hidden={tab !== "governance"}>
              <Governance logs={logs} log={log} initialView={govView} />
            </div>
          </div>
        </main>
      </div>

      {/* Admin Web Footer */}
      <AdminFooter />

      {/* Profile Modal */}
      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />

      {/* Logout Confirmation Dialog */}
      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Xác nhận đăng xuất?"
        description="Bạn sẽ kết thúc phiên làm việc của chủ shop trên YoFaSo Admin Portal. Mọi dữ liệu thao tác chưa lưu có thể bị gián đoạn."
        confirmLabel="Đăng xuất ngay"
        cancelLabel="Ở lại"
        tone="danger"
        loading={loggingOut}
        onConfirm={handleLogout}
        onClose={() => setLogoutConfirmOpen(false)}
      />
    </div>
  );
}
