import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, CheckCircle2, ChevronRight, Download, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { vnd } from "@/lib/pos";
import { api } from "@/lib/api";
import { pushToast } from "@/lib/feedback";
import { Badge, Field, Metric, PageHeading, inputClass } from "./shared";

type Period = "today" | "week" | "month" | "all" | "custom";

interface DailyFinance {
  day: string;
  online: number;
  pos: number;
  total: number;
  orderCount?: number;
}

interface HourlyFinance {
  hour: string;
  online: number;
  pos: number;
  total: number;
  orderCount?: number;
}

interface MonthlyFinance {
  month: string;
  label: string;
  online: number;
  pos: number;
  total: number;
  orderCount?: number;
}

interface PaymentBreakdown {
  method: string;
  total: number;
  orderCount: number;
}

interface CustomerBreakdown {
  tier: string;
  orderCount: number;
  totalRevenue: number;
}

interface MoneyFlowItem {
  id: string;
  label: string;
  source: string;
  expected: number;
  actual: number;
  pending?: number;
}

interface DailyCashVsTransfer {
  day: string;
  cash: number;
  transfer: number;
  points?: number;
}

interface FinanceApiResponse {
  daily?: DailyFinance[];
  dailyCashVsTransfer?: DailyCashVsTransfer[];
  hourly?: HourlyFinance[];
  monthly?: MonthlyFinance[];
  payments?: PaymentBreakdown[];
  customers?: CustomerBreakdown[];
  flows?: MoneyFlowItem[];
  returnRate?: number;
  totalOrders?: number;
  completedOrders?: number;
  returnedOrders?: number;
  editedPosOrdersCount?: number;
}

/** Chuyển định dạng ngày YYYY-MM-DD sang DD/MM/YYYY */
function formatDisplayDate(dateStr: string): string {
  if (!dateStr) return "";
  const parts = dateStr.split("-");
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

// Bảng màu cho biểu đồ thanh toán và phân khúc khách hàng
const PAYMENT_COLORS: Record<string, string> = {
  VIETQR: "#2563eb",
  TIEN_MAT: "#059669",
  COD: "#d97706",
};

const CUSTOMER_TIER_COLORS: Record<string, string> = {
  KIM_CUONG: "#0284c7",
  VANG: "#f59e0b",
  BAC: "#64748b",
  DONG: "#b45309",
  VIP: "#e11d48",
  VANG_LAI: "#0d9488",
};

const CUSTOMER_TIER_NAMES: Record<string, string> = {
  KIM_CUONG: "Kim Cương",
  VANG: "Vàng",
  BAC: "Bạc",
  DONG: "Đồng",
  VIP: "VIP",
  VANG_LAI: "Khách vãng lai",
};

interface ExecutiveAiSummary {
  generatedAt: string;
  summaryBullets: string[];
  urgentAlerts: string[];
  inventoryActions: string[];
  lowStockCount?: number;
  pendingReviews?: number;
  pendingShifts?: number;
  pendingOrders?: number;
  modelUsed?: string;
  usedRemote?: boolean;
  cached?: boolean;
}

function formatLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseLocalIsoDate(iso: string): Date {
  const [y, m, day] = iso.split("-").map(Number);
  return new Date(y || new Date().getFullYear(), (m || 1) - 1, day || 1);
}

function isoDateDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return formatLocalIsoDate(d);
}

export function Finance() {
  const [period, setPeriod] = useState<Period>("month");
  const [start, setStart] = useState(() => isoDateDaysAgo(30));
  const [end, setEnd] = useState(() => isoDateDaysAgo(0));
  const [channel, setChannel] = useState("all");

  // Dữ liệu từ MySQL thật
  const [apiData, setApiData] = useState<FinanceApiResponse | null>(null);
  const [loadingFinance, setLoadingFinance] = useState(false);
  const [paymentViewMode, setPaymentViewMode] = useState<"grouped" | "detailed">("grouped");
  const [activeFlowId, setActiveFlowId] = useState<string | null>(null);
  const [localFlows, setLocalFlows] = useState<MoneyFlowItem[]>([]);
  const [aiSummary, setAiSummary] = useState<ExecutiveAiSummary | null>(null);
  const [loadingAiSummary, setLoadingAiSummary] = useState(false);

  const loadAiExecutiveSummary = async (forceRefresh = false) => {
    setLoadingAiSummary(true);
    try {
      const data = await api<ExecutiveAiSummary>("/admin/ai/executive-summary", "POST", {
        forceRefresh,
      });
      setAiSummary(data);
      pushToast({
        tone: "success",
        title: "YoFi đã tạo tóm tắt vận hành",
        detail: data.cached ? "Dùng bản cache trong 10 phút gần nhất" : "",
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "YoFi chưa tạo được tóm tắt",
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingAiSummary(false);
    }
  };

  const effectiveRange = useMemo(() => {
    const today = isoDateDaysAgo(0);
    if (period === "today") return { from: today, to: today };
    if (period === "week") return { from: isoDateDaysAgo(6), to: today };
    if (period === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
    if (period === "custom") return { from: start || undefined, to: end || undefined };
    return { from: undefined, to: undefined };
  }, [period, start, end]);

  const loadFinanceReport = useCallback(async () => {
    setLoadingFinance(true);
    try {
      const params = new URLSearchParams();
      if (effectiveRange.from) params.set("from", effectiveRange.from);
      if (effectiveRange.to) params.set("to", effectiveRange.to);
      const qs = params.toString();
      const data = await api<FinanceApiResponse | DailyFinance[]>(
        `/admin/reports/finance${qs ? `?${qs}` : ""}`,
      );
      if (data && typeof data === "object") {
        if ("daily" in data && Array.isArray(data.daily)) {
          setApiData(data as FinanceApiResponse);
          if (Array.isArray(data.flows)) {
            setLocalFlows(data.flows);
          }
        } else if (Array.isArray(data)) {
          setApiData({ daily: data });
        }
      }
    } catch (err) {
      console.warn("Could not load real finance report:", err);
    } finally {
      setLoadingFinance(false);
    }
  }, [effectiveRange.from, effectiveRange.to]);

  useEffect(() => {
    void loadFinanceReport();
  }, [loadFinanceReport]);

  const dailyList: DailyFinance[] = apiData?.daily || [];
  const hourlyList: HourlyFinance[] = apiData?.hourly || [];
  const monthlyList: MonthlyFinance[] = apiData?.monthly || [];

  // Tìm ngày có đơn hàng mới nhất trong DB để làm mốc tính toán
  const latestDateStr = useMemo(() => {
    if (dailyList.length > 0) {
      return dailyList[dailyList.length - 1].day;
    }
    return isoDateDaysAgo(0);
  }, [dailyList]);

  // Cấu hình dữ liệu cho Line Chart đa kênh theo 5 tab lọc
  const chartData = useMemo(() => {
    if (period === "today") {
      // 1) Tab "hôm nay": trục hoành từ 8 giờ sáng tới 23 giờ tối (16 mốc)
      const hours = [
        "08", "09", "10", "11", "12", "13", "14", "15",
        "16", "17", "18", "19", "20", "21", "22", "23",
      ];
      return hours.map((h) => {
        const found = hourlyList.find(
          (item) => item.hour === h || Number(item.hour) === Number(h)
        );
        const onlineVal = Number(found?.online || 0);
        const posVal = Number(found?.pos || 0);
        return {
          label: `${h}:00`,
          fullDate: `Khung giờ ${h}:00 - ${h}:59`,
          online: onlineVal,
          pos: posVal,
          total: onlineVal + posVal,
        };
      });
    }

    if (period === "week") {
      // 2) Tab "7 ngày qua": 7 mốc từ Ngày 1 đến Ngày 7 (14 chấm tròn cho 2 đường)
      const baseDate = parseLocalIsoDate(latestDateStr);
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(baseDate);
        d.setDate(d.getDate() - i);
        const dateStr = formatLocalIsoDate(d);
        const dayNumber = 7 - i; // 1 đến 7
        const found = dailyList.find((item) => item.day === dateStr);
        const onlineVal = Number(found?.online || 0);
        const posVal = Number(found?.pos || 0);
        days.push({
          label: `Ngày ${dayNumber}`,
          fullDate: `${formatDisplayDate(dateStr)} (Ngày ${dayNumber})`,
          online: onlineVal,
          pos: posVal,
          total: onlineVal + posVal,
        });
      }
      return days;
    }

    if (period === "month") {
      // 3) Tab "tháng này": từng ngày trong tháng (tự động tính 28, 29, 30 hoặc 31 ngày)
      const baseDate = parseLocalIsoDate(latestDateStr);
      const year = baseDate.getFullYear();
      const month = baseDate.getMonth() + 1; // 1-12
      const totalDays = new Date(year, month, 0).getDate(); // Số ngày thực tế của tháng

      const days = [];
      for (let d = 1; d <= totalDays; d++) {
        const dayStr = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const found = dailyList.find((item) => item.day === dayStr);
        const onlineVal = Number(found?.online || 0);
        const posVal = Number(found?.pos || 0);
        days.push({
          label: `${String(d).padStart(2, "0")}/${String(month).padStart(2, "0")}`,
          fullDate: `${String(d).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`,
          online: onlineVal,
          pos: posVal,
          total: onlineVal + posVal,
        });
      }
      return days;
    }

    if (period === "all") {
      // 4) Tab "Tất cả": Doanh thu tổng từ trước đến nay (theo tháng)
      if (monthlyList.length > 0) {
        return monthlyList.map((m) => ({
          label: m.label || m.month,
          fullDate: m.label || m.month,
          online: Number(m.online || 0),
          pos: Number(m.pos || 0),
          total: Number(m.total || 0),
        }));
      }
      // Nếu chưa có nhiều tháng, hiển thị tất cả các ngày ghi nhận trong DB
      if (dailyList.length > 0) {
        return dailyList.map((d) => ({
          label: formatDisplayDate(d.day),
          fullDate: formatDisplayDate(d.day),
          online: Number(d.online || 0),
          pos: Number(d.pos || 0),
          total: Number(d.total || 0),
        }));
      }
      return [];
    }

    // 5) Tab "tùy chỉnh": theo khoảng range từ datetimepicker, hiển thị đầy đủ ngày trong range
    const result = [];
    const cur = new Date(start);
    const stop = new Date(end);
    if (!isNaN(cur.getTime()) && !isNaN(stop.getTime()) && cur <= stop) {
      while (cur <= stop) {
        const dateStr = cur.toISOString().slice(0, 10);
        const found = dailyList.find((item) => item.day === dateStr);
        const onlineVal = Number(found?.online || 0);
        const posVal = Number(found?.pos || 0);
        result.push({
          label: `${dateStr.slice(8, 10)}/${dateStr.slice(5, 7)}`,
          fullDate: formatDisplayDate(dateStr),
          online: onlineVal,
          pos: posVal,
          total: onlineVal + posVal,
        });
        cur.setDate(cur.getDate() + 1);
      }
    }
    return result;
  }, [period, start, end, hourlyList, dailyList, monthlyList, latestDateStr]);

  // Tính tổng KPI theo khoảng đang hiển thị trên biểu đồ
  const totalRevenue = useMemo(() => {
    return chartData.reduce((sum, item) => sum + item.total, 0);
  }, [chartData]);

  const totalOnline = useMemo(() => {
    return chartData.reduce((sum, item) => sum + item.online, 0);
  }, [chartData]);

  const totalPos = useMemo(() => {
    return chartData.reduce((sum, item) => sum + item.pos, 0);
  }, [chartData]);

  // 1) Dữ liệu Cơ cấu thanh toán (Donut Chart) từ MySQL — đủ 6 phương thức + chế độ gộp Tiền mặt vs Chuyển khoản
  const paymentChartData = useMemo(() => {
    const rawPayments = apiData?.payments || [];
    const byMethod: Record<string, number> = {
      TIEN_MAT_TAI_QUAY: 0,
      VIETQR_TAI_QUAY: 0,
      COD_TIEN_MAT_KHI_NHAN: 0,
      COD_VIETQR_KHI_NHAN: 0,
      VIETQR_CHUYEN_KHOAN_ONLINE: 0,
      DIEM_THUONG: 0,
    };
    for (const p of rawPayments) {
      byMethod[p.method] = (byMethod[p.method] || 0) + Number(p.total || 0);
    }

    const totalCash = byMethod.TIEN_MAT_TAI_QUAY + byMethod.COD_TIEN_MAT_KHI_NHAN;
    const totalTransfer =
      byMethod.VIETQR_CHUYEN_KHOAN_ONLINE + byMethod.VIETQR_TAI_QUAY + byMethod.COD_VIETQR_KHI_NHAN;
    const totalPoints = byMethod.DIEM_THUONG;
    const grandTotal = totalCash + totalTransfer + totalPoints;

    const pct = (v: number) => (grandTotal > 0 ? ((v / grandTotal) * 100).toFixed(1) : "0");
    if (paymentViewMode === "grouped") {
      const items = [
        { name: "Chuyển khoản (VietQR)", value: totalTransfer, color: "#2563eb", percent: pct(totalTransfer) },
        { name: "Tiền mặt (POS + COD)", value: totalCash, color: "#059669", percent: pct(totalCash) },
        ...(totalPoints > 0
          ? [{ name: "Điểm thưởng (0đ)", value: totalPoints, color: "#9333ea", percent: pct(totalPoints) }]
          : []),
      ];
      return { items, grandTotal };
    }

    const detailed = [
      { name: "VietQR Online", value: byMethod.VIETQR_CHUYEN_KHOAN_ONLINE, color: "#2563eb" },
      { name: "VietQR tại quầy POS", value: byMethod.VIETQR_TAI_QUAY, color: "#0ea5e9" },
      { name: "COD VietQR khi nhận", value: byMethod.COD_VIETQR_KHI_NHAN, color: "#6366f1" },
      { name: "Tiền mặt POS", value: byMethod.TIEN_MAT_TAI_QUAY, color: "#059669" },
      { name: "COD Tiền mặt", value: byMethod.COD_TIEN_MAT_KHI_NHAN, color: "#d97706" },
      { name: "Điểm thưởng", value: byMethod.DIEM_THUONG, color: "#9333ea" },
    ]
      .filter((x) => x.value > 0)
      .map((x) => ({ ...x, percent: pct(x.value) }));

    return {
      items: detailed.length > 0 ? detailed : [{ name: "Chưa có dữ liệu", value: 0, color: "#cbd5e1", percent: "0" }],
      grandTotal,
    };
  }, [apiData?.payments, paymentViewMode]);

  const cashVsTransferChartData = useMemo(() => {
    return (apiData?.dailyCashVsTransfer || []).map((d) => ({
      day: formatDisplayDate(d.day),
      cash: Number(d.cash || 0),
      transfer: Number(d.transfer || 0),
    }));
  }, [apiData?.dailyCashVsTransfer]);

  // 2) Dữ liệu Cơ cấu phân khúc khách hàng (Pie Chart) từ MySQL
  const customerChartData = useMemo(() => {
    const rawCustomers = apiData?.customers || [];
    const grandCustomerRevenue = rawCustomers.reduce(
      (sum, c) => sum + Number(c.totalRevenue || 0),
      0
    );

    return rawCustomers.map((c) => {
      const val = Number(c.totalRevenue || 0);
      const name = CUSTOMER_TIER_NAMES[c.tier] || c.tier;
      const color = CUSTOMER_TIER_COLORS[c.tier] || "#94a3b8";
      const percent =
        grandCustomerRevenue > 0
          ? ((val / grandCustomerRevenue) * 100).toFixed(1)
          : "0";
      return {
        name,
        value: val,
        orderCount: c.orderCount,
        color,
        percent,
      };
    });
  }, [apiData?.customers]);

  // Luồng đối soát dòng tiền
  const activeFlow = localFlows.find((f) => f.id === activeFlowId);
  const flowsAllMatched = localFlows.length > 0 && localFlows.every((f) => Number(f.actual) === Number(f.expected));

  const handleDownloadReconciliation = () => {
    const csv =
      "Luồng tiền,Nguồn đối soát,Sổ sách (VND),Thực nhận (VND),Chênh lệch (VND),Trạng thái\n" +
      localFlows
        .map(
          (f) =>
            `"${f.label}","${f.source}",${f.expected},${f.actual},${f.actual - f.expected},"${
              f.actual === f.expected ? "KHỚP 100%" : "SAI LỆCH"
            }"`
        )
        .join("\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `yofaso-doi-soat-tai-chinh-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ tone: "success", title: "Đã tải file CSV đối soát tài chính" });
  };

  return (
    <>
      <PageHeading
        eyebrow="Vận hành · Tài chính"
        title="Tổng quan vận hành & Báo cáo tài chính"
        detail="Theo dõi doanh thu đa kênh, đối soát dòng tiền và cơ cấu khách hàng thời gian thực"
      >
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadFinanceReport} disabled={loadingFinance}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingFinance ? "animate-spin" : ""}`} />
            Làm mới số liệu
          </Button>
          <Button variant="outline" size="sm" onClick={handleDownloadReconciliation}>
            <Download className="mr-1.5 h-4 w-4" /> Xuất đối soát
          </Button>
        </div>
      </PageHeading>

      {/* 1) BỘ 5 TAB LỌC THỜI GIAN: Hôm nay, 7 ngày qua, Tháng này, Tất cả, Tùy chỉnh */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {(
          [
            { k: "today", l: "Hôm nay" },
            { k: "week", l: "7 ngày qua" },
            { k: "month", l: "Tháng này" },
            { k: "all", l: "Tất cả" },
            { k: "custom", l: "Tùy chỉnh" },
          ] as const
        ).map((p) => (
          <Button
            key={p.k}
            variant={period === p.k ? "default" : "outline"}
            onClick={() => setPeriod(p.k)}
          >
            {p.l}
          </Button>
        ))}
        
      </div>

      {/* TÙY CHỈNH KHOẢNG NGÀY (Định dạng dd/mm/yyyy) */}
      {period === "custom" && (
        <div className="mb-5 flex flex-wrap items-center gap-4 rounded-lg border border-border bg-surface p-4">
          <Field label="Từ ngày">
            <input
              className={inputClass}
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </Field>
          <Field label="Đến ngày">
            <input
              className={inputClass}
              type="date"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </Field>
          <div className="mt-4 text-xs text-muted-foreground font-mono">
            Khoảng lọc: <strong>{formatDisplayDate(start)}</strong> → <strong>{formatDisplayDate(end)}</strong> ({chartData.length} ngày)
          </div>
          {start > end && (
            <p role="alert" className="w-full text-xs text-destructive">
              Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.
            </p>
          )}
        </div>
      )}

      {/* THẺ SỐ LIỆU TỔNG QUAN (KPI CARDS TỪ DỮ LIỆU THẬT) */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          label={
            period === "today"
              ? "Doanh thu hôm nay"
              : period === "week"
              ? "Doanh thu 7 ngày qua"
              : period === "month"
              ? "Doanh thu tháng này"
              : period === "all"
              ? "Tổng doanh thu toàn bộ"
              : "Doanh thu kỳ tùy chọn"
          }
          value={vnd(totalRevenue)}
          note={`${chartData.length} mốc thời gian ghi nhận`}
          positive
        />
        <Metric
          label="Online · Mobile App"
          value={vnd(totalOnline)}
          note={`${totalRevenue > 0 ? ((totalOnline / totalRevenue) * 100).toFixed(1) : 0}% tổng doanh thu kỳ`}
        />
        <Metric
          label="Tại quầy · Web POS"
          value={vnd(totalPos)}
          note={`${totalRevenue > 0 ? ((totalPos / totalRevenue) * 100).toFixed(1) : 0}% tổng doanh thu kỳ`}
        />
        <Metric
          label="Tỷ lệ đơn hoàn trả"
          value={`${apiData?.returnRate !== undefined ? apiData.returnRate : 0}%`}
          note={`${apiData?.returnedOrders || 0} đơn hoàn trả trên tổng số ${apiData?.totalOrders || 0} đơn`}
          positive={(apiData?.returnRate || 0) <= 5}
        />
      </div>

      {/* TRỢ LÝ AI TÓM TẮT KINH DOANH & CẢNH BÁO TỒN KHO (Phase 5) */}
      <section className="mt-6 rounded-xl border border-accent/35 bg-accent-subtle/40 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-accent">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                YoFi · Trợ lý Tóm tắt kinh doanh & Cảnh báo tồn kho
              </h2>
              <p className="text-xs text-muted-foreground">
                Tổng hợp hành động ưu tiên từ số liệu doanh thu, tồn kho thấp và đầu việc chờ duyệt.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {aiSummary && (
              <Button
                variant="outline"
                size="sm"
                disabled={loadingAiSummary}
                onClick={() => void loadAiExecutiveSummary(true)}
              >
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loadingAiSummary ? "animate-spin" : ""}`} />
                Phân tích mới
              </Button>
            )}
            <Button
              size="sm"
              disabled={loadingAiSummary}
              onClick={() => void loadAiExecutiveSummary(false)}
            >
              {loadingAiSummary ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="mr-1.5 h-3.5 w-3.5" />
              )}
              {aiSummary ? "Cập nhật tóm tắt YoFi" : "Nhờ YoFi phân tích tổng quan"}
            </Button>
          </div>
        </div>

        {aiSummary && (
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <div className="rounded-lg border border-border bg-surface p-3.5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-accent-hover">
                Điểm nhấn kinh doanh
              </p>
              <ul className="space-y-1.5 text-xs leading-relaxed text-foreground">
                {aiSummary.summaryBullets.map((b, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span className="text-accent-hover">•</span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3.5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-warning">
                Cảnh báo cần xử lý ngay
              </p>
              <ul className="space-y-1.5 text-xs leading-relaxed text-foreground">
                {aiSummary.urgentAlerts.map((a, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span className="text-warning">•</span>
                    <span>{a}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-border bg-surface p-3.5">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-success">
                Hành động tồn kho đề xuất
              </p>
              <ul className="space-y-1.5 text-xs leading-relaxed text-foreground">
                {aiSummary.inventoryActions.map((act, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span className="text-success">•</span>
                    <span>{act}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* 2) BIỂU ĐỒ ĐƯỜNG DOANH THU ĐA KÊNH FULL WIDTH (LINE GRAPH CÓ CHẤM TRÒN) */}
      <section className="mt-7 w-full rounded-xl border border-border bg-surface p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Doanh thu đa kênh</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {period === "today" && "Trục hoành hiển thị từ 08:00 đến 23:00 (16 mốc giờ theo dõi trong ngày) · VND"}
              {period === "week" && "Trục hoành hiển thị 7 ngày gần nhất (tổng cộng 14 chấm tròn cho 2 kênh doanh thu) · VND"}
              {period === "month" && `Trục hoành hiển thị đủ các ngày trong tháng (${chartData.length} ngày) · VND`}
              {period === "all" && "Toàn bộ doanh thu lũy kế từ trước đến nay · VND"}
              {period === "custom" && `Trục hoành theo ngày tùy chỉnh (${formatDisplayDate(start)} đến ${formatDisplayDate(end)} - đủ ${chartData.length} mốc) · VND`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Lọc kênh bán hàng"
              className={inputClass}
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
            >
              <option value="all">Tất cả kênh (Online & POS)</option>
              <option value="online">Chỉ Online App</option>
              <option value="pos">Chỉ Tại quầy POS</option>
            </select>
          </div>
        </div>

        <div className="h-80 w-full min-w-0 pr-2">
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 10, right: 20, left: 10, bottom: 5 }}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--border)" }}
                />
                <YAxis
                  tickFormatter={(v) => `${(v / 1000000).toLocaleString("vi-VN")}tr`}
                  tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={55}
                />
                <Tooltip
                  formatter={(v: any, name: any) => [vnd(Number(v || 0)), name]}
                  labelFormatter={(label, payload) => {
                    const row = payload?.[0]?.payload;
                    return row?.fullDate || label;
                  }}
                  contentStyle={{
                    background: "var(--surface)",
                    borderColor: "var(--border)",
                    color: "var(--foreground)",
                    borderRadius: "8px",
                    boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                    fontSize: "12px",
                  }}
                />
                {channel !== "pos" && (
                  <Line
                    type="monotone"
                    dataKey="online"
                    name="Online App"
                    stroke="#2563eb"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: "#2563eb", strokeWidth: 2, stroke: "#ffffff" }}
                    activeDot={{ r: 6, fill: "#2563eb" }}
                  />
                )}
                {channel !== "online" && (
                  <Line
                    type="monotone"
                    dataKey="pos"
                    name="Tại quầy POS"
                    stroke="#059669"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: "#059669", strokeWidth: 2, stroke: "#ffffff" }}
                    activeDot={{ r: 6, fill: "#059669" }}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Không có dữ liệu phát sinh trong kỳ này.
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-center gap-8 border-t border-border pt-3 text-xs">
          <span className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-[#2563eb] ring-2 ring-[#2563eb]/20" />
            <strong className="font-medium text-foreground">Online App:</strong>
            <span className="font-mono text-muted-foreground">{vnd(totalOnline)}</span>
          </span>
          <span className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-[#059669] ring-2 ring-[#059669]/20" />
            <strong className="font-medium text-foreground">Tại quầy POS:</strong>
            <span className="font-mono text-muted-foreground">{vnd(totalPos)}</span>
          </span>
        </div>
      </section>

      {/* 3) HÀNG 2 BIỂU ĐỒ CÂN ĐỐI ĐỒNG ĐỀU: DONUT CHART & PIE CHART */}
      <div className="mt-7 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* BIỂU ĐỒ 1: CƠ CẤU THANH TOÁN (DONUT CHART) */}
        <section className="flex flex-col justify-between rounded-xl border border-border bg-surface p-5 shadow-sm">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">Cơ cấu phương thức thanh toán</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Đồng bộ theo kỳ lọc · Đủ 6 phương thức thanh toán
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-border bg-surface-muted p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPaymentViewMode("grouped")}
                  className={`rounded-md px-2 py-1 font-semibold ${
                    paymentViewMode === "grouped" ? "bg-surface text-foreground shadow-xs" : "text-muted-foreground"
                  }`}
                >
                  Tiền mặt vs CK
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentViewMode("detailed")}
                  className={`rounded-md px-2 py-1 font-semibold ${
                    paymentViewMode === "detailed" ? "bg-surface text-foreground shadow-xs" : "text-muted-foreground"
                  }`}
                >
                  Chi tiết 6 PTTT
                </button>
              </div>
            </div>

            <div className="relative my-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={paymentChartData.items}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={65}
                    outerRadius={95}
                    paddingAngle={4}
                  >
                    {paymentChartData.items.map((entry, index) => (
                      <Cell key={`cell-pay-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: any) => [vnd(Number(v || 0)), "Doanh thu"]} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-xs font-medium text-muted-foreground">Tổng thanh toán</span>
                <span className="font-mono text-base font-bold text-foreground">
                  {vnd(paymentChartData.grandTotal)}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-border pt-3">
            {paymentChartData.items.map((item) => (
              <div key={item.name} className="flex flex-col items-center text-center">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                  <span className="truncate max-w-[95px]">{item.name}</span>
                </div>
                <span className="mt-1 font-mono text-xs font-semibold">{item.percent}%</span>
                <span className="font-mono text-[11px] text-muted-foreground">{vnd(item.value)}</span>
              </div>
            ))}
          </div>
        </section>

        {/* BIỂU ĐỒ 2: CƠ CẤU PHÂN KHÚC KHÁCH HÀNG CRM (PIE CHART) */}
        <section className="flex flex-col justify-between rounded-xl border border-border bg-surface p-5 shadow-sm">
          <div>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Cơ cấu phân khúc khách hàng & CRM</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Doanh thu theo hạng thành viên & khách vãng lai
                </p>
              </div>
              <Badge tone="neutral">Khách hàng</Badge>
            </div>

            <div className="relative my-4 h-64 w-full">
              {customerChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={customerChartData}
                      dataKey="value"
                      nameKey="name"
                      outerRadius={95}
                      paddingAngle={3}
                    >
                      {customerChartData.map((entry, index) => (
                        <Cell key={`cell-cust-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v: any, name: any, item: any) => [
                        `${vnd(Number(v || 0))} (${item.payload.orderCount} đơn)`,
                        name,
                      ]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  Chưa có dữ liệu phân khúc khách hàng.
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 border-t border-border pt-3">
            {customerChartData.map((item) => (
              <div key={item.name} className="flex items-center gap-1.5 text-xs">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                <span className="font-medium">{item.name}:</span>
                <span className="font-mono text-muted-foreground">
                  {item.percent}% ({vnd(item.value)})
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* 3B) BIỂU ĐỒ CỘT CHỒNG SO SÁNH TIỀN MẶT VS CHUYỂN KHOẢN THEO NGÀY */}
      <section className="mt-7 rounded-xl border border-border bg-surface p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Biểu đồ đối chiếu Tiền mặt vs Chuyển khoản theo ngày</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Theo dõi biến động tỷ trọng dòng tiền mặt tại quầy/COD so với chuyển khoản VietQR trong kỳ đã chọn
            </p>
          </div>
          {(apiData?.editedPosOrdersCount ?? 0) > 0 && (
            <Badge tone="warning">
              Có {apiData?.editedPosOrdersCount} đơn POS từng chỉnh sửa PTTT trong kỳ
            </Badge>
          )}
        </div>
        <div className="mt-4 h-64 w-full">
          {cashVsTransferChartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cashVsTransferChartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => vnd(Number(v || 0))} />
                <Legend />
                <Bar dataKey="cash" stackId="a" name="Tiền mặt (POS + COD)" fill="#059669" />
                <Bar dataKey="transfer" stackId="a" name="Chuyển khoản (VietQR)" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Chưa có dữ liệu dòng tiền phát sinh trong kỳ đã chọn.
            </div>
          )}
        </div>
      </section>

      {/* 4) ĐỐI SOÁT TÀI CHÍNH CHỐNG THẤT THOÁT (DỮ LIỆU THẬT TỪ DATABASE) */}
      <section className="mt-8 border-t border-border pt-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Đối soát tài chính chống thất thoát</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Đối chiếu sao kê ngân hàng · Kết ca thu ngân POS · Tiền thu hộ COD
            </p>
          </div>
          <Badge tone={flowsAllMatched ? "success" : "danger"}>
            {flowsAllMatched ? "Dòng tiền khớp 100%" : "Phát hiện sai lệch"}
          </Badge>
        </div>

        <div className="overflow-x-auto rounded-md border border-border bg-surface">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Luồng tiền</th>
                <th>Sổ sách hệ thống (VND)</th>
                <th>Thực nhận đối soát (VND)</th>
                <th>Chênh lệch</th>
                <th>Trạng thái</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {localFlows.map((f) => {
                const diff = Number(f.actual) - Number(f.expected);
                const matched = diff === 0;
                return (
                  <tr key={f.id}>
                    <td>
                      <p className="font-semibold">{f.label}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {f.source}
                        {Number(f.pending || 0) > 0 && (
                          <span className="ml-2 rounded bg-warning-subtle px-1.5 py-0.5 font-mono text-[10px] font-bold text-warning">
                            Chờ duyệt nộp: {vnd(Number(f.pending))}
                          </span>
                        )}
                      </p>
                    </td>
                    <td className="font-mono">{vnd(Number(f.expected))}</td>
                    <td className="font-mono">{vnd(Number(f.actual))}</td>
                    <td className={`font-mono ${matched ? "text-success" : "text-destructive"}`}>
                      {vnd(diff)}
                    </td>
                    <td>
                      <Badge tone={matched ? "success" : "danger"}>
                        {matched ? "KHỚP 100%" : "SAI LỆCH"}
                      </Badge>
                    </td>
                    <td>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Chi tiết ${f.label}`}
                        onClick={() => setActiveFlowId(f.id)}
                      >
                        <ChevronRight />
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {localFlows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-muted-foreground">
                    Đang đồng bộ dữ liệu đối soát tài chính...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div
          role="status"
          className={`mt-3 flex items-center gap-3 rounded-md p-4 text-xs font-semibold ${
            flowsAllMatched ? "bg-success-subtle text-success" : "bg-danger-subtle text-destructive"
          }`}
        >
          {flowsAllMatched ? (
            <CheckCircle2 className="h-5 w-5 shrink-0" />
          ) : (
            <AlertTriangle className="h-5 w-5 shrink-0" />
          )}
          {flowsAllMatched
            ? "DÒNG TIỀN MINH BẠCH — ĐỐI SOÁT KHỚP 100% VỚI CƠ SỞ DỮ LIỆU"
            : "CẢNH BÁO: PHÁT HIỆN CHÊNH LỆCH DÒNG TIỀN — VUI LÒNG KIỂM TRA LẠI KẾT CA VÀ SAO KÊ"}
        </div>
      </section>

      {/* DIALOG KIỂM TRA ĐỐI SOÁT */}
      {activeFlow && (
        <Dialog open onOpenChange={(open) => !open && setActiveFlowId(null)}>
          <DialogContent>
            <DialogTitle>{activeFlow.label}</DialogTitle>
            <DialogDescription>
              Nguồn đối chiếu: {activeFlow.source}. Bạn có thể cập nhật số tiền thực nhận để kiểm tra phản ứng cảnh báo của hệ thống.
            </DialogDescription>
            <p className="font-mono text-lg">Sổ sách hệ thống: {vnd(Number(activeFlow.expected))}</p>
            <Field label="Số tiền thực nhận (đ)">
              <input
                type="number"
                min={0}
                className={inputClass}
                value={activeFlow.actual}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value));
                  setLocalFlows((prev) =>
                    prev.map((f) => (f.id === activeFlow.id ? { ...f, actual: val } : f))
                  );
                }}
              />
            </Field>
            <p className="font-mono">
              Chênh lệch: {vnd(Number(activeFlow.actual) - Number(activeFlow.expected))}
            </p>
            <Button onClick={() => setActiveFlowId(null)}>Hoàn tất đối chiếu</Button>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
