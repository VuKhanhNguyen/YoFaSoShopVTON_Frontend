"use client";

import { useState } from "react";
import { Cake, Crown, Search, UserRound, UserPlus, Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api";
import { pushToast } from "@/lib/feedback";
import {
  birthdayDiscount,
  birthdayEligible,
  isBirthday,
  maxRedeemableByBalance,
  redeemedPoints,
  type Customer,
} from "@/lib/pos-workflows";
import { vnd } from "@/lib/pos";

type PosCustomerResponse = {
  userId: string;
  fullName: string;
  phone?: string;
  points: number;
  tierPoints?: number;
  membership: string;
  birthday?: string | null;
  birthdayEligible?: boolean;
  isWalkIn?: boolean;
  roles?: string[];
};

export function Loyalty({
  payable,
  onAssign,
}: {
  customers?: Customer[];
  payable: number;
  onAssign: (c: Customer, birthday: boolean, points: number, usePointsIntent?: boolean) => void;
}) {
  const [phone, setPhone] = useState("");
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [creatingWalkIn, setCreatingWalkIn] = useState(false);
  const [walkInName, setWalkInName] = useState("");
  const [birthday, setBirthday] = useState(false);
  const [points, setPoints] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [inputError, setInputError] = useState("");
  const date = new Date();

  const mapCustomer = (res: PosCustomerResponse, fallbackPhone: string): Customer => ({
    id: res.userId,
    name: res.fullName,
    phone: res.phone || fallbackPhone,
    tier: (res.membership as Customer["tier"]) || "DONG",
    points: Number(res.points) || 0,
    tierPoints: res.tierPoints !== undefined ? Number(res.tierPoints) : undefined,
    birthday: res.birthday ? String(res.birthday).slice(0, 10) : null,
    birthdayEligible: typeof res.birthdayEligible === "boolean" ? res.birthdayEligible : undefined,
    isWalkIn: Boolean(res.isWalkIn || res.roles?.includes("ROLE_WALK_IN_CUSTOMER")),
    roles: res.roles,
  });

  const lookup = async (value = phone) => {
    const clean = value.replace(/\D/g, "");
    if (!clean || clean.length < 9) {
      if (clean) setInputError("Vui lòng nhập số điện thoại hợp lệ (tối thiểu 9 chữ số).");
      return;
    }
    setInputError("");
    setLoading(true);
    setSearched(true);
    setBirthday(false);
    setPoints(false);
    setAuthError(false);
    try {
      const res = await api<PosCustomerResponse>(`/pos/customers?phone=${encodeURIComponent(clean)}`);
      if (res && res.userId) {
        const mapped = mapCustomer(res, clean);
        setCustomer(mapped);
        pushToast({
          tone: "success",
          title: `Đã tìm thấy ${mapped.isWalkIn ? "khách vãng lai" : "khách hàng"} ${mapped.name}`,
        });
      } else {
        setCustomer(null);
      }
    } catch (err: unknown) {
      setCustomer(null);
      if (err instanceof ApiError && err.status === 401) {
        setAuthError(true);
        window.dispatchEvent(new Event("yofaso:session-expired"));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCreateWalkIn = async () => {
    const cleanPhone = phone.replace(/\D/g, "");
    const trimmedName = walkInName.trim();
    if (!cleanPhone || cleanPhone.length < 9) {
      setInputError("Vui lòng nhập số điện thoại hợp lệ (tối thiểu 9 chữ số).");
      return;
    }
    if (trimmedName.length < 2) {
      setInputError("Vui lòng nhập họ tên khách vãng lai (tối thiểu 2 ký tự).");
      return;
    }
    setInputError("");
    setCreatingWalkIn(true);
    try {
      const res = await api<PosCustomerResponse>("/pos/customers/walk-in", "POST", {
        fullName: trimmedName,
        phone: cleanPhone,
      });
      const mapped = mapCustomer(res, cleanPhone);
      setCustomer(mapped);
      setWalkInName("");
      pushToast({
        tone: "success",
        title: `Đã tạo hồ sơ Khách vãng lai ${mapped.name}`,
        detail: "Khách có thể tích 1 điểm / 10.000đ và đổi bội số 10 điểm = 1.000đ ngay tại quầy.",
      });
      onAssign(mapped, false, 0, false);
    } catch (err: unknown) {
      pushToast({
        tone: "error",
        title: "Không thể tạo hồ sơ khách vãng lai",
        detail: err instanceof Error ? err.message : "Vui lòng kiểm tra lại số điện thoại.",
      });
    } finally {
      setCreatingWalkIn(false);
    }
  };

  const maxByBalance = customer ? maxRedeemableByBalance(customer.points) : 0;
  const canUsePoints = maxByBalance >= 10;
  const payableAfterBirthday = Math.max(0, payable - (birthday ? birthdayDiscount(payable) : 0));
  const available = customer
    ? payable > 0
      ? redeemedPoints(customer.points, 500, payableAfterBirthday)
      : maxByBalance
    : 0;

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (customer) onAssign(customer, birthday, points ? available : 0, points);
        else lookup();
      }}
    >
      <div className="flex gap-2">
        <Input
          aria-label="Số điện thoại khách hàng"
          type="tel"
          autoFocus
          placeholder="Nhập số điện thoại khách hàng (VD: 0912345678)"
          maxLength={12}
          value={phone}
          onChange={(e) => {
            const value = e.target.value.replace(/\D/g, "");
            setPhone(value);
            setCustomer(null);
            setSearched(false);
            if (value.length >= 10) lookup(value);
          }}
          className="h-12 font-mono text-base"
        />
        <Button type="button" disabled={loading} className="h-12 px-5 gap-2" onClick={() => lookup()}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          Tra cứu
        </Button>
      </div>

      {inputError && (
        <p role="alert" className="text-amber-600 text-xs font-medium flex items-center gap-1.5">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {inputError}
        </p>
      )}

      {authError && (
        <div role="alert" className="p-3 rounded-lg border border-destructive/30 bg-danger-subtle text-destructive text-xs font-medium flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>Phiên làm việc đã hết hạn hoặc chưa đăng nhập. Vui lòng đăng nhập lại tài khoản thu ngân.</span>
        </div>
      )}

      {!searched && (
        <div className="flex items-center gap-3 border-b border-border pb-6 text-muted-foreground text-sm">
          <UserRound className="h-6 w-6 shrink-0 text-accent" />
          <span>
            Nhập SĐT để tra cứu Hội viên hoặc tạo nhanh hồ sơ{" "}
            <span className="font-semibold text-foreground">Khách vãng lai (VT006)</span> tích &amp; đổi điểm thưởng ngay tại quầy.
          </span>
        </div>
      )}

      {searched && !customer && !loading && (
        <section className="space-y-3 rounded-xl border border-accent/50 bg-accent-subtle/50 p-4">
          <div className="flex items-start gap-2.5">
            <UserPlus className="mt-0.5 h-5 w-5 shrink-0 text-accent-hover" />
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-foreground">
                Chưa có tài khoản cho SĐT <span className="font-mono">{phone}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                Tạo nhanh hồ sơ <b>Khách vãng lai (VT006)</b> để tích 1 điểm / 10.000đ và đổi bội số 10 điểm = 1.000đ. Khi khách đăng ký App sau này bằng cùng SĐT, điểm &amp; lịch sử đơn sẽ tự động hợp nhất.
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              aria-label="Họ và tên khách vãng lai"
              placeholder="Nhập họ và tên khách hàng (VD: Nguyễn Minh Anh)"
              value={walkInName}
              onChange={(e) => setWalkInName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleCreateWalkIn();
                }
              }}
              className="h-11 bg-surface text-sm"
            />
            <Button
              type="button"
              disabled={creatingWalkIn || walkInName.trim().length < 2}
              onClick={() => void handleCreateWalkIn()}
              className="h-11 shrink-0 gap-1.5 px-4 text-xs font-bold"
            >
              {creatingWalkIn ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              Tạo Khách vãng lai &amp; Gán
            </Button>
          </div>
        </section>
      )}

      {customer && (
        <>
          <section className="space-y-4 border-b border-border pb-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-2xl font-bold">{customer.name}</h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      customer.isWalkIn
                        ? "border border-warning/40 bg-warning-subtle text-warning"
                        : "border border-success/40 bg-success-subtle text-success"
                    }`}
                  >
                    {customer.isWalkIn ? "Khách vãng lai" : "Hội viên"}
                  </span>
                </div>
                <p className="mt-1 font-mono text-sm text-muted-foreground">
                  {customer.phone && customer.phone.length >= 7
                    ? `${customer.phone.slice(0, 4)}.***.${customer.phone.slice(-3)}`
                    : customer.phone || "Chưa có SĐT"}{" "}
                  · Mã: {customer.id}
                </p>
              </div>
              <span className="flex items-center gap-2 rounded-full border border-accent bg-accent-subtle px-3 py-1.5 text-xs font-bold text-accent-hover">
                <Crown className="h-4 w-4" />
                {customer.isWalkIn
                  ? "VÃNG LAI (VT006)"
                  : ({ DONG: "HẠNG ĐỒNG", BAC: "HẠNG BẠC", VANG: "HẠNG VÀNG", KIM_CUONG: "KIM CƯƠNG" })[customer.tier] ||
                    customer.tier}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-4">
              <div>
                <dt className="text-xs uppercase tracking-wider text-muted-foreground">Điểm tích lũy</dt>
                <dd className="mt-1 font-mono text-2xl font-bold text-accent-hover">
                  {customer.points.toLocaleString("vi-VN")}
                </dd>
                <dd className="text-xs text-muted-foreground">
                  {canUsePoints
                    ? `Đổi tối đa ${maxByBalance} điểm = ${vnd(maxByBalance * 100)} (bội số 10)`
                    : "Cần tối thiểu 10 điểm (1.000đ) để đổi"}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-muted-foreground">Ngày sinh nhật</dt>
                <dd className="mt-2 font-mono font-semibold">
                  {customer.birthday ? customer.birthday.split("-").reverse().join("/") : "Chưa cập nhật"}
                </dd>
              </div>
            </dl>
          </section>

          {birthdayEligible(customer, date) && (
            <section className="space-y-3 rounded-xl border border-accent bg-accent-subtle p-4">
              <div className="flex items-center gap-2 font-semibold text-accent-hover">
                <Cake className="h-5 w-5" />
                {isBirthday(customer, date) ? "Chúc mừng sinh nhật hôm nay!" : "Ưu đãi đặc biệt tháng sinh nhật"}
              </div>
              <p className="text-xs text-muted-foreground">
                Giảm 15% (tối đa 150.000đ) cho 01 hóa đơn mua sắm trong tháng {date.getMonth() + 1}.
              </p>
              <Button
                type="button"
                variant={birthday ? "default" : "accent"}
                className="h-auto w-full whitespace-normal py-3 text-sm font-bold"
                onClick={() => setBirthday((v) => !v)}
              >
                {birthday ? "✓ Đã kích hoạt voucher sinh nhật −15%" : "Áp dụng voucher sinh nhật −15%"}
              </Button>
            </section>
          )}

          <label
            className={`flex items-start gap-3 rounded-lg border border-border p-3 transition-colors ${
              canUsePoints ? "cursor-pointer hover:bg-muted/50" : "cursor-not-allowed opacity-60"
            }`}
          >
            <Checkbox checked={points} disabled={!canUsePoints} onCheckedChange={(v) => setPoints(v === true)} />
            <span className="text-sm font-medium">
              {!canUsePoints
                ? `Chưa đủ điểm tối thiểu (hiện có ${customer.points} điểm · cần từ 10 điểm)`
                : payable > 0
                ? `Đổi tối đa ${available} điểm thưởng = Giảm ${vnd(available * 100)}`
                : `Bật đổi điểm thưởng (có ${customer.points} điểm · tối đa ${maxByBalance} điểm = ${vnd(maxByBalance * 100)} khi lên đơn)`}
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Quy đổi theo bội số 10 điểm = 1.000 đ · Tối đa 500 điểm (50.000 đ) / hóa đơn
              </span>
            </span>
          </label>

          <Button type="submit" className="h-12 w-full text-sm font-bold">
            Gán khách hàng vào hóa đơn này (Enter)
          </Button>
        </>
      )}
    </form>
  );
}
