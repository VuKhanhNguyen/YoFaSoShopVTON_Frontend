"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ClipboardCheck, ClipboardList, Package, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StaffHeader } from "@/components/staff-header";
import { PwaInstallBanner } from "@/components/pwa-install-banner";
import { useRequireAuth } from "@/lib/auth";
import { useResource } from "@/hooks/use-resource";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { type WhOrder } from "@/lib/warehouse";
import { PickListBoard } from "@/components/warehouse/picklist";
import { PackingStation } from "@/components/warehouse/packing";
import { HandoverReturn } from "@/components/warehouse/handover";
import { AuditReport } from "@/components/warehouse/audit";

type Tab = "pick" | "pack" | "handover" | "audit";

const TABS: { k: Tab; l: string; shortLabel: string; icon: typeof Package }[] = [
  { k: "pick", l: "Điều phối & Pick List", shortLabel: "Nhặt hàng", icon: ClipboardList },
  { k: "pack", l: "Đóng gói & In tem A6", shortLabel: "Đóng gói", icon: Package },
  { k: "handover", l: "Bàn giao & Hoàn kho", shortLabel: "Bàn giao", icon: Truck },
  { k: "audit", l: "Kiểm kê & Báo cáo", shortLabel: "Kiểm kê", icon: ClipboardCheck },
];

const VALID_WAREHOUSE_TABS: readonly Tab[] = ["pick", "pack", "handover", "audit"];

function WarehouseSearchParamsSync({ onTab }: { onTab: (tab: Tab) => void }) {
  const sp = useSearchParams();
  const tabParam = sp.get("tab");
  useEffect(() => {
    if (tabParam && VALID_WAREHOUSE_TABS.includes(tabParam as Tab)) {
      onTab(tabParam as Tab);
    }
  }, [tabParam, onTab]);
  return null;
}

const WAREHOUSE_ONLY = ["ROLE_STAFF_WAREHOUSE"] as const;

export function WarehouseFulfillment() {
  const { user, ready, authorized } = useRequireAuth(WAREHOUSE_ONLY);
  const [tab, setTab] = usePersistedState<Tab>("wh:tab", "pick", { userId: user?.code });
  const [handoverSubTab, setHandoverSubTab] = useState<"handover" | "return">("handover");
  const { data: remoteOrders, reload: reloadOrders, loading } = useResource<WhOrder[]>(
    authorized ? "/staff/orders?size=100" : null,
  );
  const orders = (remoteOrders ?? []).filter((order) => order.channel !== "TAI_QUAY_POS");

  if (!ready || !user || !authorized) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-muted-foreground">
        Đang kiểm tra phiên đăng nhập…
      </div>
    );
  }

  // Số liệu chuẩn không đếm trùng:
  // 1. Chờ nhặt: CHO_XAC_NHAN đã đủ điều kiện thanh toán
  const waitingPick = orders.filter(
    (o) => o.status === "CHO_XAC_NHAN" && (o.payment !== "VIETQR" || o.paymentStatus === "DA_THANH_TOAN"),
  ).length;
  // 2. Đã đóng gói chờ giao Shipper: DANG_DONG_GOI chưa phân công shipper
  const readyShip = orders.filter(
    (o) =>
      o.status === "CHO_SHIPPER" ||
      (o.status === "DANG_DONG_GOI" && !o.carrierId && (!o.shipperId || o.shipper === "Chưa phân công")),
  ).length;
  // 3. Hàng hoàn chờ kho kiểm nhận: TRA_HANG có returnPending = true
  const pendingReturns = orders.filter((o) => Boolean(o.returnPending)).length;

  const badgeByTab: Record<Tab, number> = {
    pick: waitingPick,
    pack: waitingPick,
    handover: readyShip + pendingReturns,
    audit: 0,
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas pb-20 text-foreground md:pb-0">
      <Suspense fallback={null}>
        <WarehouseSearchParamsSync onTab={setTab} />
      </Suspense>

      {/* Header: trên Mobile gọn 1 dòng duy nhất không vỡ hàng; trên Desktop hiển thị pill điều phối */}
      <StaffHeader title="KHO">
        <div className="hidden items-center gap-x-3 gap-y-1 text-xs text-muted-foreground md:flex">
          <span>
            Nhân viên: <b className="font-semibold text-foreground">{user.name}</b>
          </span>
          <button
            type="button"
            onClick={() => setTab("pick")}
            className="rounded-full bg-warning-subtle px-2.5 py-0.5 font-mono font-bold text-warning hover:opacity-85"
          >
            {waitingPick} đơn chờ nhặt
          </button>
          <button
            type="button"
            onClick={() => {
              setHandoverSubTab("handover");
              setTab("handover");
            }}
            className="rounded-full bg-info-subtle px-2.5 py-0.5 font-mono font-bold text-info hover:opacity-85"
          >
            {readyShip} chờ giao shipper
          </button>
          {pendingReturns > 0 && (
            <button
              type="button"
              onClick={() => {
                setHandoverSubTab("return");
                setTab("handover");
              }}
              className="rounded-full bg-danger-subtle px-2.5 py-0.5 font-mono font-bold text-destructive hover:opacity-85"
            >
              {pendingReturns} chờ nhận hoàn
            </button>
          )}
          {loading && (
            <span className="font-mono text-[11px] text-muted-foreground animate-pulse">
              (Đang đồng bộ…)
            </span>
          )}
        </div>
        {loading && (
          <span className="font-mono text-[10px] text-muted-foreground animate-pulse md:hidden">
            Đồng bộ…
          </span>
        )}
      </StaffHeader>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-4 p-3.5 sm:space-y-5 sm:p-6">
        <PwaInstallBanner
          title="Cài đặt App Kho & bật thông báo đơn mới"
          subtitle="Đi nhặt hàng theo kệ bằng điện thoại, quét camera SKU & nhận báo hàng hoàn tức thì"
        />

        {/* Dải 3 ô KPI Hành động trên Mobile PWA (thay thế các pill trên Header) */}
        <div className="grid grid-cols-3 gap-2 md:hidden" aria-label="Tổng quan công việc kho">
          <button
            type="button"
            onClick={() => setTab("pick")}
            className={`rounded-xl border p-2.5 text-left transition-colors ${
              tab === "pick" ? "border-warning bg-warning-subtle/60" : "border-border bg-surface"
            }`}
          >
            <p className="font-mono text-2xl font-bold text-warning">{waitingPick}</p>
            <p className="text-[11px] font-semibold text-foreground">Chờ nhặt</p>
          </button>
          <button
            type="button"
            onClick={() => {
              setHandoverSubTab("handover");
              setTab("handover");
            }}
            className={`rounded-xl border p-2.5 text-left transition-colors ${
              tab === "handover" && handoverSubTab === "handover"
                ? "border-info bg-info-subtle/60"
                : "border-border bg-surface"
            }`}
          >
            <p className="font-mono text-2xl font-bold text-info">{readyShip}</p>
            <p className="text-[11px] font-semibold text-foreground">Chờ giao Ship</p>
          </button>
          <button
            type="button"
            onClick={() => {
              setHandoverSubTab("return");
              setTab("handover");
            }}
            className={`rounded-xl border p-2.5 text-left transition-colors ${
              tab === "handover" && handoverSubTab === "return"
                ? "border-destructive bg-danger-subtle/60"
                : "border-border bg-surface"
            }`}
          >
            <p className="font-mono text-2xl font-bold text-destructive">{pendingReturns}</p>
            <p className="text-[11px] font-semibold text-foreground">Chờ nhận hoàn</p>
          </button>
        </div>

        <div className="hidden sm:block">
          <h1 className="font-editorial text-2xl sm:text-3xl">Trung tâm điều phối kho YoFaSo</h1>
          <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
            Thủ kho chỉ thấy mã đơn, SKU, tên hàng, size, màu và tọa độ kệ — giá bán &amp; doanh thu bị ẩn theo phân quyền RBAC.
          </p>
        </div>

        {/* Thanh Tab ngang trên Desktop */}
        <nav className="hidden flex-wrap gap-2 md:flex" aria-label="Phân hệ kho">
          {TABS.map((t) => (
            <Button
              key={t.k}
              variant={tab === t.k ? "default" : "outline"}
              aria-pressed={tab === t.k}
              onClick={() => setTab(t.k)}
              className="h-11 gap-2 rounded-full px-5"
            >
              <t.icon className="h-4 w-4" />
              {t.l}
              {badgeByTab[t.k] > 0 && (
                <span className="rounded-full bg-accent px-1.5 py-0.5 font-mono text-[10px] font-bold text-accent-foreground">
                  {badgeByTab[t.k]}
                </span>
              )}
            </Button>
          ))}
        </nav>

        {tab === "pick" && (
          <PickListBoard
            orders={orders}
            onGoPack={() => setTab("pack")}
          />
        )}
        {tab === "pack" && <PackingStation orders={orders} onRefresh={reloadOrders} />}
        {tab === "handover" && (
          <HandoverReturn
            orders={orders}
            initialSubTab={handoverSubTab}
            onRefresh={reloadOrders}
          />
        )}
        {tab === "audit" && <AuditReport onRefresh={reloadOrders} />}
      </main>

      {/* Sticky Bottom Navigation Bar chuẩn Mobile PWA (chạm ngón cái >= 56px) */}
      <nav
        aria-label="Điều hướng kho di động"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] shadow-modal md:hidden"
      >
        {TABS.map((t) => {
          const active = tab === t.k;
          const badge = badgeByTab[t.k];
          return (
            <button
              key={t.k}
              type="button"
              aria-pressed={active}
              onClick={() => setTab(t.k)}
              className={`relative flex min-h-14 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-bold transition-colors ${
                active
                  ? "bg-accent-subtle/60 text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <div className="relative">
                <t.icon className={`h-5 w-5 ${active ? "text-accent-hover" : ""}`} />
                {badge > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 font-mono text-[9px] font-bold text-white">
                    {badge}
                  </span>
                )}
              </div>
              <span className="truncate">{t.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
