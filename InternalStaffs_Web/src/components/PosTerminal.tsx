"use client";

import { Suspense, useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import { createPortal } from "react-dom";
import {
  ScanBarcode,
  Minus,
  Plus,
  Trash2,
  Ticket,
  Save,
  X,
  ArrowRight,
  Clock,
  User,
  Search,
  GripVertical,
  Layers,
  ShoppingBag,
  Loader2,
  Sparkles,
  MapPin,
  PlusCircle,
  Camera,
  Banknote,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Loyalty } from "@/components/pos/loyalty";
import { O2O } from "@/components/pos/o2o";
import { Payment } from "@/components/pos/payment";
import { Operations, type PosOperationsTab } from "@/components/pos/operations";
import { Receipt } from "@/components/pos/receipt";
import { CameraBarcodeScanner, extractScannedCode } from "@/components/barcode-scanner";
import { StaffNotificationPopover } from "@/components/staff-notifications";
import { RoleSwitcher } from "@/components/role-switcher";
import { useRequireAuth } from "@/lib/auth";
import { usePersistedState } from "@/hooks/use-persisted-state";
import { matchesSearch, useDebouncedValue } from "@/lib/search";
import { pushToast } from "@/lib/feedback";
import { api, catalogImage } from "@/lib/api";
import { vnLabel } from "@/lib/vietnamese-labels";
import {
  birthdayDiscount,
  birthdayEligible,
  maxRedeemableByBalance,
  redeemedPoints,
  loadSet,
  type Customer,
  type DiscountDetail,
  type Method,
  type Order,
} from "@/lib/pos-workflows";
import { type BienThe, type Dong, themVaoDon, thanhTien, tongTienHang, tongThanhToan, vnd } from "@/lib/pos";

const SHORTCUTS = [
  ["F1", "Tra cứu O2O"],
  ["F2", "Khách thân thiết"],
  ["F8", "Kiểm tồn kho"],
  ["F9", "Thanh toán"],
  ["F12", "Kết ca"],
] as const;

function PosSearchParamsSync({
  onOpenShift,
  onOpenCod,
}: {
  onOpenShift: () => void;
  onOpenCod: () => void;
}) {
  const sp = useSearchParams();
  const panelParam = sp.get("panel");
  useEffect(() => {
    if (panelParam === "shift") onOpenShift();
    else if (panelParam === "cod") onOpenCod();
  }, [panelParam, onOpenShift, onOpenCod]);
  return null;
}

const CASHIER_ONLY = ["ROLE_STAFF_CASHIER"] as const;

export function PosTerminal() {
  const { user, ready, authorized } = useRequireAuth(CASHIER_ONLY);

  // 1. Resizable Split Ratio (Desktop: 60% Left - 40% Right)
  const [splitRatio, setSplitRatio] = useState<number>(60);
  const [isDragging, setIsDragging] = useState(false);
  const containerRef = useRef<HTMLElement>(null);

  // Mobile / Small screen view switcher ("catalog" | "cart")
  const [mobileTab, setMobileTab] = useState<"catalog" | "cart">("catalog");

  // 2. Real Data from Backend
  const [categories, setCategories] = useState<
    { categoryId: string; name: string; parentId: string | null; productCount?: number }[]
  >([]);
  const [activeRootGroup, setActiveRootGroup] = useState<string>("ALL");
  const [subCategoryOpen, setSubCategoryOpen] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [products, setProducts] = useState<any[]>([]);
  const [productsTotal, setProductsTotal] = useState<number>(0);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const fetchSeqRef = useRef(0);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [pointInputDraft, setPointInputDraft] = useState<string | null>(null);

  // Category horizontal slider (mouse drag + arrows + wheel)
  const categorySliderRef = useRef<HTMLDivElement>(null);
  const categoryDragRef = useRef({
    down: false,
    moved: false,
    suppressClick: false,
    startX: 0,
    startScrollLeft: 0,
  });
  const [isDraggingCategoryBar, setIsDraggingCategoryBar] = useState(false);
  const [canScrollCatLeft, setCanScrollCatLeft] = useState(false);
  const [canScrollCatRight, setCanScrollCatRight] = useState(false);

  // Variant selector popup
  const [selectedProductForVariant, setSelectedProductForVariant] = useState<any | null>(null);
  const [loadingVariants, setLoadingVariants] = useState(false);
  const [productVariants, setProductVariants] = useState<any[]>([]);

  // 3. Shift Management (Database)
  const [activeShift, setActiveShift] = useState<{
    shiftId: string;
    cashierId: string;
    openingCash: number;
    status: string;
  } | null>(null);
  const [shiftStatus, setShiftStatus] = useState<string>("DANG_MO");
  const [openShiftModal, setOpenShiftModal] = useState(false);
  const [openingAmountInput, setOpeningAmountInput] = useState("2000000");
  const [openingShiftLoading, setOpeningShiftLoading] = useState(false);

  // 4. Cart & Transaction state (persisted across F5 per cashier)
  type PosCartDraft = {
    don: Dong[];
    customerId: string | null;
    customer: Customer | null;
    birthday: boolean;
    useLoyaltyPoints: boolean;
    pointRequest: number;
    voucher: string;
    voucherInput: string;
    o2oSessionId: string | null;
  };
  const EMPTY_POS_DRAFT: PosCartDraft = {
    don: [],
    customerId: null,
    customer: null,
    birthday: false,
    useLoyaltyPoints: false,
    pointRequest: 0,
    voucher: "",
    voucherInput: "",
    o2oSessionId: null,
  };
  const [cartDraft, setCartDraft, cartDraftMeta] = usePersistedState<PosCartDraft>(
    "pos:cart",
    EMPTY_POS_DRAFT,
    { userId: user?.code, enabled: Boolean(authorized && user?.code) },
  );
  const {
    don,
    customerId,
    customer,
    birthday,
    useLoyaltyPoints,
    pointRequest,
    voucher,
    voucherInput,
    o2oSessionId,
  } = cartDraft;
  const setDon = useCallback(
    (updater: Dong[] | ((prev: Dong[]) => Dong[])) =>
      setCartDraft((prev) => ({
        ...prev,
        don: typeof updater === "function" ? updater(prev.don) : updater,
      })),
    [setCartDraft],
  );
  const setCustomerId = useCallback(
    (v: string | null) => setCartDraft((prev) => ({ ...prev, customerId: v })),
    [setCartDraft],
  );
  const setCustomer = useCallback(
    (v: Customer | null) => setCartDraft((prev) => ({ ...prev, customer: v })),
    [setCartDraft],
  );
  const setBirthday = useCallback(
    (v: boolean) => setCartDraft((prev) => ({ ...prev, birthday: v })),
    [setCartDraft],
  );
  const setUseLoyaltyPoints = useCallback(
    (v: boolean) => setCartDraft((prev) => ({ ...prev, useLoyaltyPoints: v })),
    [setCartDraft],
  );
  const setPointRequest = useCallback(
    (v: number) => setCartDraft((prev) => ({ ...prev, pointRequest: v })),
    [setCartDraft],
  );
  const setVoucher = useCallback(
    (v: string) => setCartDraft((prev) => ({ ...prev, voucher: v })),
    [setCartDraft],
  );
  const setVoucherInput = useCallback(
    (v: string) => setCartDraft((prev) => ({ ...prev, voucherInput: v })),
    [setCartDraft],
  );
  const setO2oSessionId = useCallback(
    (v: string | null) => setCartDraft((prev) => ({ ...prev, o2oSessionId: v })),
    [setCartDraft],
  );

  const [activePromotions, setActivePromotions] = useState<
    {
      code: string;
      name: string;
      type: string;
      value: number;
      minimumTotal: number;
      maxDiscount?: number;
      eligible?: boolean;
      used?: boolean;
      usedOrderId?: string | null;
      ineligibleReason?: string | null;
      audience?: string;
      requiresCustomer?: boolean;
    }[]
  >([]);
  const [serverQuote, setServerQuote] = useState<{
    comboEligible: boolean;
    comboDiscount: number;
    voucherDiscount: number;
    voucherName?: string;
    pointsDiscount?: number;
    redeemedPoints?: number;
    maxRedeemablePoints?: number;
    totalDiscount: number;
    discountDetails: DiscountDetail[];
  } | null>(null);
  const [code, setCode] = useState("");
  const debouncedCode = useDebouncedValue(code, 200);
  const scanRef = useRef<HTMLInputElement>(null);

  // Parked orders (Lưu tạm đơn)
  const [parkedOrders, setParkedOrders] = useState<
    { id: string; time: string; lines: Dong[]; customer: Customer | null; voucher: string; sessionId?: string | null }[]
  >([]);

  // Modals & Panels
  const [panel, setPanel] = useState<"loyalty" | "o2o" | "payment" | "operations" | "stock" | null>(null);
  const [operationsTab, setOperationsTab] = useState<PosOperationsTab>("orders");
  const [posCameraOpen, setPosCameraOpen] = useState(false);
  const [pendingCodCount, setPendingCodCount] = useState(0);
  const [stockLowList, setStockLowList] = useState<any[]>([]);
  const [loadingStock, setLoadingStock] = useState(false);
  const [cancelCartOpen, setCancelCartOpen] = useState(false);

  // Print & Receipt
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [now, setNow] = useState<Date | null>(null);

  // Load split ratio preference
  useEffect(() => {
    try {
      const saved = localStorage.getItem("yofaso_pos_split_ratio");
      if (saved) {
        const val = parseFloat(saved);
        if (!isNaN(val) && val >= 35 && val <= 75) setSplitRatio(val);
      }
      const savedParked = localStorage.getItem("yofaso_pos_parked_orders");
      if (savedParked) {
        setParkedOrders(JSON.parse(savedParked));
      }
    } catch {}
  }, []);

  // Clock
  useEffect(() => {
    setNow(new Date());
    const i = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(i);
  }, []);

  // Initial focus
  useEffect(() => {
    scanRef.current?.focus();
  }, []);

  const notify = useCallback((t: string, ok: boolean) => {
    pushToast({ tone: ok ? "success" : "error", title: t });
  }, []);

  // 1. Fetch Categories from Database
  const fetchCategories = useCallback(async () => {
    try {
      const res = await api<
        Array<{ categoryId: string; name: string; parentId?: string | null; productCount?: number }>
      >("/catalog/categories");
      if (Array.isArray(res)) {
        setCategories(
          res.map((c) => ({
            categoryId: String(c.categoryId),
            name: String(c.name),
            parentId: c.parentId ? String(c.parentId) : null,
            productCount: c.productCount != null ? Number(c.productCount) : undefined,
          }))
        );
      }
    } catch (e) {
      console.error("Failed to fetch categories:", e);
    }
  }, []);

  // Build 2-tier POS category selector: Row 1 = [All, Root groups (Nam, Nữ)], Row 2 = child categories in tree order
  const { rootCategories, subCategoriesByGroup, allSubCategories, groupParentIds } = useMemo(() => {
    const roots = categories.filter((c) => !c.parentId);
    const childrenMap = new Map<string, typeof categories>();
    for (const c of categories) {
      if (!c.parentId) continue;
      const list = childrenMap.get(c.parentId) ?? [];
      list.push(c);
      childrenMap.set(c.parentId, list);
    }
    const midGroupIds = new Set<string>();
    const collectDescendants = (parentId: string) => {
      const out: typeof categories = [];
      const visited = new Set<string>();
      const walk = (pid: string) => {
        for (const child of childrenMap.get(pid) ?? []) {
          if (visited.has(child.categoryId)) continue;
          visited.add(child.categoryId);
          if ((childrenMap.get(child.categoryId)?.length ?? 0) > 0) {
            midGroupIds.add(child.categoryId);
          }
          out.push(child);
          walk(child.categoryId);
        }
      };
      walk(parentId);
      return out;
    };
    const byGroup: Record<string, typeof categories> = {};
    const combined: typeof categories = [];
    const seenAll = new Set<string>();
    for (const root of roots) {
      const desc = collectDescendants(root.categoryId);
      byGroup[root.categoryId] = desc;
      for (const item of desc) {
        if (!seenAll.has(item.categoryId)) {
          seenAll.add(item.categoryId);
          combined.push(item);
        }
      }
    }
    for (const c of categories) {
      if (c.parentId && !seenAll.has(c.categoryId)) {
        seenAll.add(c.categoryId);
        combined.push(c);
      }
    }
    byGroup["ALL"] = combined;
    return {
      rootCategories: roots,
      subCategoriesByGroup: byGroup,
      allSubCategories: combined,
      groupParentIds: midGroupIds,
    };
  }, [categories]);

  const visibleSubCategories = useMemo(
    () => subCategoriesByGroup[activeRootGroup] ?? allSubCategories,
    [subCategoriesByGroup, activeRootGroup, allSubCategories]
  );

  const allRootProductTotal = useMemo(() => {
    if (rootCategories.length > 0 && rootCategories.some((r) => typeof r.productCount === "number")) {
      return rootCategories.reduce((sum, r) => sum + Number(r.productCount ?? 0), 0);
    }
    return productsTotal;
  }, [rootCategories, productsTotal]);

  const activeGroupProductTotal = useMemo(() => {
    if (searchQuery.trim()) return productsTotal;
    if (selectedCategory !== activeRootGroup) {
      const cat = categories.find((c) => c.categoryId === selectedCategory);
      if (typeof cat?.productCount === "number") return cat.productCount;
    }
    if (activeRootGroup === "ALL") return allRootProductTotal;
    const root = rootCategories.find((r) => r.categoryId === activeRootGroup);
    return typeof root?.productCount === "number" ? root.productCount : productsTotal;
  }, [searchQuery, productsTotal, selectedCategory, activeRootGroup, categories, allRootProductTotal, rootCategories]);

  const updateCategoryScrollArrows = useCallback(() => {
    const el = categorySliderRef.current;
    if (!el) {
      setCanScrollCatLeft(false);
      setCanScrollCatRight(false);
      return;
    }
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollCatLeft(el.scrollLeft > 2);
    setCanScrollCatRight(maxScroll - el.scrollLeft > 2);
  }, []);

  useEffect(() => {
    if (!subCategoryOpen) return;
    const el = categorySliderRef.current;
    if (!el) return;
    updateCategoryScrollArrows();
    const onScroll = () => updateCategoryScrollArrows();
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateCategoryScrollArrows) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", onWheel);
      ro?.disconnect();
    };
  }, [subCategoryOpen, visibleSubCategories, splitRatio, updateCategoryScrollArrows]);

  const handleCategoryBarMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = categorySliderRef.current;
    if (!el) return;
    const drag = categoryDragRef.current;
    drag.down = true;
    drag.moved = false;
    drag.suppressClick = false;
    drag.startX = e.clientX;
    drag.startScrollLeft = el.scrollLeft;

    const onMouseMove = (ev: MouseEvent) => {
      if (!drag.down) return;
      const dx = ev.clientX - drag.startX;
      if (!drag.moved && Math.abs(dx) > 4) {
        drag.moved = true;
        setIsDraggingCategoryBar(true);
      }
      if (drag.moved) {
        ev.preventDefault();
        el.scrollLeft = drag.startScrollLeft - dx;
      }
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      if (drag.moved) {
        drag.suppressClick = true;
        setTimeout(() => {
          drag.suppressClick = false;
        }, 0);
      }
      drag.down = false;
      drag.moved = false;
      setIsDraggingCategoryBar(false);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, []);

  const handleCategoryBarClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (categoryDragRef.current.suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      categoryDragRef.current.suppressClick = false;
    }
  }, []);

  const scrollCategoryBar = useCallback((direction: -1 | 1) => {
    const el = categorySliderRef.current;
    if (!el) return;
    const step = Math.max(220, Math.round(el.clientWidth * 0.65));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  }, []);

  // 2. Fetch Products from Database (Public Catalog API from Mobile App, phân trang đầy đủ <=100/trang)
  const fetchProducts = useCallback(async (catId = selectedCategory, q = searchQuery) => {
    const seq = ++fetchSeqRef.current;
    setLoadingProducts(true);
    try {
      const buildUrl = (page: number) => {
        const params = new URLSearchParams();
        params.set("limit", "100");
        params.set("page", String(page));
        if (catId && catId !== "ALL") params.set("categoryId", catId);
        if (q.trim()) params.set("q", q.trim());
        return `/catalog/products?${params.toString()}`;
      };
      const first = await api<{ items: any[]; total: number }>(buildUrl(0));
      if (seq !== fetchSeqRef.current) return;
      if (first && Array.isArray(first.items)) {
        let allItems = [...first.items];
        const total = Number(first.total ?? allItems.length);
        if (total > allItems.length) {
          const totalPages = Math.min(10, Math.ceil(total / 100));
          const rest = await Promise.all(
            Array.from({ length: totalPages - 1 }, (_, i) =>
              api<{ items: any[]; total: number }>(buildUrl(i + 1)).catch(() => null)
            )
          );
          if (seq !== fetchSeqRef.current) return;
          for (const pageRes of rest) {
            if (pageRes && Array.isArray(pageRes.items)) {
              allItems = allItems.concat(pageRes.items);
            }
          }
        }
        setProducts(allItems);
        setProductsTotal(total);
      }
    } catch (e) {
      console.error("Failed to fetch products:", e);
    } finally {
      if (seq === fetchSeqRef.current) setLoadingProducts(false);
    }
  }, [selectedCategory, searchQuery]);

  const handleSelectRootGroup = useCallback(
    (groupId: string) => {
      if (activeRootGroup === groupId && selectedCategory === groupId && subCategoryOpen) {
        setSubCategoryOpen(false);
        return;
      }
      setActiveRootGroup(groupId);
      setSelectedCategory(groupId);
      setSubCategoryOpen(true);
      if (categorySliderRef.current) {
        categorySliderRef.current.scrollLeft = 0;
      }
      void fetchProducts(groupId, searchQuery);
    },
    [activeRootGroup, selectedCategory, subCategoryOpen, fetchProducts, searchQuery]
  );

  // 3. Fetch Active Shift from Database
  const fetchShift = useCallback(async () => {
    try {
      const shifts = await api<any[]>("/pos/shifts?status=DANG_MO");
      if (Array.isArray(shifts) && shifts.length > 0) {
        setActiveShift(shifts[0]);
        setShiftStatus("DANG_MO");
      } else {
        setActiveShift(null);
        setShiftStatus("CHUA_MO_CA");
      }
    } catch (e) {
      console.error("Failed to fetch shift:", e);
    }
  }, []);

  // 4. Fetch Active Promotions from Database (channel=POS, synced with customerId across Mobile <-> POS)
  const fetchPromotions = useCallback(async (cid?: string | null) => {
    try {
      const params = new URLSearchParams({ channel: "POS" });
      if (cid) params.set("customerId", cid);
      const res = await api<any[]>(`/promotions?${params.toString()}`);
      if (Array.isArray(res)) {
        setActivePromotions(
          res.map((p) => ({
            code: String(p.code || ""),
            name: String(p.name || p.code || ""),
            type: String(p.type || ""),
            value: Number(p.value || 0),
            minimumTotal: Number(p.minimumTotal || 0),
            maxDiscount: p.maxDiscount != null ? Number(p.maxDiscount) : undefined,
            eligible: p.eligible !== false,
            used: Boolean(p.used),
            usedOrderId: p.usedOrderId ? String(p.usedOrderId) : null,
            ineligibleReason: p.ineligibleReason ? String(p.ineligibleReason) : null,
            audience: p.audience ? String(p.audience) : "PUBLIC",
            requiresCustomer: Boolean(p.requiresCustomer),
          }))
        );
      }
    } catch {
      setActivePromotions([]);
    }
  }, []);

  useEffect(() => {
    if (authorized) {
      fetchCategories();
      fetchProducts();
      fetchShift();
    }
  }, [authorized, fetchCategories, fetchProducts, fetchShift]);

  useEffect(() => {
    if (authorized) {
      void fetchPromotions(customerId);
    }
  }, [authorized, customerId, fetchPromotions]);

  // Lọc realtime danh sách sản phẩm bên trái khi gõ tên hoặc 1 phần mã SKU (giữ nguyên Enter cho súng quét barcode)
  const visibleProducts = useMemo(() => {
    if (!debouncedCode.trim()) return products;
    return products.filter((p) => {
      const skuList = Array.isArray(p.skus) ? p.skus.join(" ") : "";
      const hay = `${p.name || ""} ${p.productId || ""} ${p.sku || ""} ${skuList}`;
      return matchesSearch(hay, debouncedCode);
    });
  }, [products, debouncedCode]);

  // Lọc realtime danh sách voucher khi thu ngân gõ text vào ô voucherInput (không phân biệt dấu)
  const filteredPromotions = useMemo(() => {
    const q = voucherInput.trim();
    const list = q
      ? activePromotions.filter((p) => matchesSearch(`${p.code} ${p.name}`, q))
      : activePromotions.filter((p) => p.eligible && !p.used);
    return list.sort((a, b) => {
      const aOk = a.eligible && !a.used ? 1 : 0;
      const bOk = b.eligible && !b.used ? 1 : 0;
      if (aOk !== bOk) return bOk - aOk;
      return b.value - a.value;
    });
  }, [activePromotions, voucherInput]);

  // Live quote from server (/promotions/quote) for real Combo -5% + DB Voucher + Loyalty Points stacking
  useEffect(() => {
    if (!authorized || don.length === 0) {
      setServerQuote(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const effectiveVoucher = birthday ? "BIRTHDAY15" : voucher || undefined;
        const res = await api<any>("/promotions/quote", "POST", {
          items: don.map((d) => ({
            variantId: d.variantId || d.maQuanLy,
            quantity: d.soLuong,
            sessionId: d.sessionId || undefined,
          })),
          customerId: customerId || undefined,
          voucher: effectiveVoucher,
          sessionId: o2oSessionId || undefined,
          useLoyaltyPoints: Boolean(customerId && useLoyaltyPoints),
          redeemPoints: customerId && useLoyaltyPoints && pointRequest > 0 ? pointRequest : undefined,
        });
        if (!cancelled && res) {
          setServerQuote({
            comboEligible: Boolean(res.comboEligible),
            comboDiscount: Number(res.comboDiscount || 0),
            voucherDiscount: Number(res.voucherDiscount || 0),
            voucherName: res.voucherName ? String(res.voucherName) : undefined,
            pointsDiscount: Number(res.pointsDiscount || 0),
            redeemedPoints: Number(res.redeemedPoints || 0),
            maxRedeemablePoints: Number(res.maxRedeemablePoints || 0),
            totalDiscount: Number(res.totalDiscount || 0),
            discountDetails: Array.isArray(res.discountDetails) ? res.discountDetails : [],
          });
        }
      } catch (err: any) {
        if (!cancelled) {
          if (voucher) {
            pushToast({
              tone: "warning",
              title: `Mã voucher "${voucher}" chưa đủ điều kiện áp dụng`,
              detail: err?.message || "Kiểm tra lại giá trị đơn tối thiểu hoặc hạn sử dụng.",
            });
            setVoucher("");
          }
          setServerQuote(null);
        }
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ready, user, authorized, don, voucher, birthday, customerId, o2oSessionId, useLoyaltyPoints, pointRequest]);

  // Resizable Splitter handlers
  const handlePointerDown = (e: React.PointerEvent) => {
    if (window.innerWidth < 768) return; // Disable dragging on mobile
    e.preventDefault();
    setIsDragging(true);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const newRatio = ((e.clientX - rect.left) / rect.width) * 100;
    const clamped = Math.min(75, Math.max(35, Math.round(newRatio)));
    setSplitRatio(clamped);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    setIsDragging(false);
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      localStorage.setItem("yofaso_pos_split_ratio", String(splitRatio));
    } catch {}
  };

  const resetSplitRatio = () => {
    setSplitRatio(60);
    localStorage.setItem("yofaso_pos_split_ratio", "60");
  };

  // Cart Calculations (100% Real Server Quote + Loyalty Points/Birthday)
  const tong = tongTienHang(don);
  const comboDiscount = serverQuote?.comboDiscount ?? 0;
  const birthdayActive = Boolean(birthday && customer && now && birthdayEligible(customer, now));
  const voucherDiscount = birthdayActive
    ? (serverQuote?.voucherDiscount ?? birthdayDiscount(Math.max(0, tong - comboDiscount)))
    : (serverQuote?.voucherDiscount ?? 0);
  const subtotalAfterVoucher = Math.max(0, tong - comboDiscount - voucherDiscount);
  const maxBalancePts = customer ? maxRedeemableByBalance(customer.points) : 0;
  const maxOrderPts = customer
    ? serverQuote?.maxRedeemablePoints ?? redeemedPoints(customer.points, 500, subtotalAfterVoucher)
    : 0;
  const localPointsUsed =
    customer && useLoyaltyPoints
      ? redeemedPoints(customer.points, pointRequest > 0 ? pointRequest : 500, subtotalAfterVoucher)
      : 0;
  const pointsUsed =
    customer && useLoyaltyPoints
      ? (serverQuote?.redeemedPoints !== undefined ? serverQuote.redeemedPoints : localPointsUsed)
      : 0;
  const giam = Math.min(tong, comboDiscount + voucherDiscount + pointsUsed * 100);
  const tt = tongThanhToan(don, giam);
  const discountDetails: DiscountDetail[] = [
    ...(comboDiscount > 0
      ? [{ type: "COMBO_VTON", label: "Ưu đãi Combo VTON (−5%)", amount: comboDiscount }]
      : []),
    ...(birthdayActive && voucherDiscount > 0
      ? [{ type: "BIRTHDAY", label: "Ưu đãi sinh nhật (−15%)", amount: voucherDiscount }]
      : !birthdayActive && voucherDiscount > 0
      ? [
          {
            type: "VOUCHER",
            label: `Voucher ${voucher}${serverQuote?.voucherName ? ` (${serverQuote.voucherName})` : ""}`,
            amount: voucherDiscount,
          },
        ]
      : []),
    ...(pointsUsed > 0
      ? [{ type: "POINTS", label: `Đổi ${pointsUsed} điểm tích lũy`, amount: pointsUsed * 100 }]
      : []),
  ];

  const tonCon = (p: { ton?: number; stock?: number; maQuanLy?: string; variantId?: string }) => {
    const totalTon = Number(p.ton ?? p.stock ?? 0);
    const inCart = don.find(
      (d) => (p.variantId && d.variantId === p.variantId) || (p.maQuanLy && d.maQuanLy === p.maQuanLy)
    )?.soLuong ?? 0;
    return Math.max(0, totalTon - inCart);
  };

  // Open shift
  const handleOpenShift = async () => {
    const amt = parseFloat(openingAmountInput);
    if (isNaN(amt) || amt < 0) {
      pushToast({ tone: "warning", title: "Số tiền mặt đầu ca không hợp lệ." });
      return;
    }
    setOpeningShiftLoading(true);
    try {
      const res = await api<any>("/pos/shifts", "POST", {
        amount: amt,
        note: "Mở ca bán lẻ tại quầy POS",
      });
      pushToast({
        tone: "success",
        title: `Đã mở ca làm việc #${res.shiftId} thành công!`,
        detail: `Tiền mặt đầu ca: ${vnd(amt)}`,
      });
      setOpenShiftModal(false);
      fetchShift();
    } catch (err: any) {
      pushToast({
        tone: "error",
        title: "Không thể mở ca làm việc",
        detail: err.message || "Vui lòng kiểm tra lại.",
      });
    } finally {
      setOpeningShiftLoading(false);
    }
  };

  // Add a specific variant to cart
  const addVariantToCart = (v: any, parentProduct?: any) => {
    if (shiftStatus !== "DANG_MO") {
      setOpenShiftModal(true);
      notify("Ca chưa mở. Vui lòng mở ca làm việc trước khi bán hàng.", false);
      return;
    }
    const stock = Number(v.stock ?? v.ton ?? 0);
    const remaining = tonCon({ ton: stock, variantId: v.variantId, maQuanLy: v.sku || v.maQuanLy });
    if (remaining <= 0) {
      notify(`${v.sku || "Sản phẩm"} đã hết tồn khả dụng trong kho`, false);
      return;
    }

    const bienThe: BienThe = {
      variantId: v.variantId,
      maQuanLy: v.sku || v.maQuanLy || v.variantId,
      sku: v.sku || v.variantId,
      productId: v.productId || parentProduct?.productId,
      ten: parentProduct?.name || v.productName || v.name || "Sản phẩm",
      size: v.size || "Free",
      mau: v.colorName || "Mặc định",
      donGia: Number(v.salePrice ?? v.price ?? 0),
      ton: stock,
      shelf: v.shelf,
    };

    setDon((ds) => themVaoDon(ds, bienThe));
    notify(`+1 ${bienThe.ten} (${bienThe.size})`, true);
    setSelectedProductForVariant(null);
    setMobileTab("cart"); // On mobile, automatically show cart
  };

  // When clicking a product card from the grid
  const handleProductCardClick = async (p: any) => {
    setSelectedProductForVariant(p);
    setLoadingVariants(true);
    setProductVariants([]);
    try {
      const res = await api<any>(`/catalog/products/${encodeURIComponent(p.productId)}`);
      if (res && Array.isArray(res.variants) && res.variants.length > 0) {
        setProductVariants(res.variants);
        // If only 1 variant, add immediately
        if (res.variants.length === 1) {
          addVariantToCart(res.variants[0], p);
        }
      } else {
        pushToast({
          tone: "warning",
          title: `Sản phẩm "${p.name}" chưa có biến thể khả dụng trong kho`,
        });
      }
    } catch (err: any) {
      setSelectedProductForVariant(null);
      pushToast({
        tone: "error",
        title: "Không tải được danh sách biến thể sản phẩm",
        detail: err?.message || "Vui lòng thử lại.",
      });
    } finally {
      setLoadingVariants(false);
    }
  };

  // Barcode Scanning / Manual SKU Lookup from DB (hoặc từ Camera)
  const scanBarcode = async (explicitRaw?: string) => {
    const cleanCode = extractScannedCode(explicitRaw ?? code);
    if (!cleanCode) return;
    try {
      const v = await api<any>(`/staff/variants/by-sku?sku=${encodeURIComponent(cleanCode)}`);
      if (v && (v.variantId || v.sku)) {
        addVariantToCart(v);
        setCode("");
        scanRef.current?.focus();
        return;
      }
    } catch {}

    // Fallback: search in current loaded products
    const match = products.find((p) => p.sku === cleanCode || p.productId === cleanCode);
    if (match) {
      handleProductCardClick(match);
      setCode("");
      scanRef.current?.focus();
      return;
    }

    notify(`Không tìm thấy mã SKU / Barcode "${cleanCode}" trên hệ thống`, false);
    setCode("");
    scanRef.current?.focus();
  };

  // Adjust quantity
  const setQty = (variantIdentifier: string, delta: number) => {
    setQtyDrafts((prev) => {
      if (!(variantIdentifier in prev)) return prev;
      const next = { ...prev };
      delete next[variantIdentifier];
      return next;
    });
    setDon((ds) =>
      ds
        .map((d) => {
          if (d.variantId === variantIdentifier || d.maQuanLy === variantIdentifier) {
            const currentTon = d.ton ?? 99;
            const newQty = Math.min(currentTon, d.soLuong + delta);
            return { ...d, soLuong: newQty };
          }
          return d;
        })
        .filter((d) => d.soLuong > 0)
    );
  };

  // Set exact quantity typed from keyboard (clamped to [1, stock])
  const commitExactQty = (variantIdentifier: string, rawText: string) => {
    setQtyDrafts((prev) => {
      if (!(variantIdentifier in prev)) return prev;
      const next = { ...prev };
      delete next[variantIdentifier];
      return next;
    });
    const trimmed = rawText.trim();
    if (!trimmed) return;
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      notify("Số lượng tối thiểu là 1 (nhấn nút Xóa để bỏ sản phẩm).", false);
      return;
    }
    const target = don.find((d) => (d.variantId || d.maQuanLy) === variantIdentifier);
    if (!target) return;
    const maxTon = Math.max(1, target.ton ?? 99);
    const clamped = Math.min(maxTon, parsed);
    if (parsed > maxTon) {
      notify(`Tồn kho khả dụng chỉ còn ${maxTon} sản phẩm cho ${target.ten}.`, false);
    }
    if (clamped !== target.soLuong) {
      setDon((ds) =>
        ds.map((d) => ((d.variantId || d.maQuanLy) === variantIdentifier ? { ...d, soLuong: clamped } : d))
      );
    }
  };

  const flushPendingQtyDrafts = (): Dong[] => {
    const entries = Object.entries(qtyDrafts);
    if (entries.length === 0) return don;
    const nextLines = don.map((d) => {
      const id = d.variantId || d.maQuanLy;
      const draft = qtyDrafts[id];
      if (draft === undefined) return d;
      const parsed = Number.parseInt(draft.trim(), 10);
      if (!Number.isFinite(parsed) || parsed < 1) return d;
      const maxTon = Math.max(1, d.ton ?? 99);
      return { ...d, soLuong: Math.min(maxTon, parsed) };
    });
    setQtyDrafts({});
    setDon(nextLines);
    return nextLines;
  };

  // Reset order
  const resetOrder = (msg: string) => {
    setQtyDrafts({});
    setPointInputDraft(null);
    setDon([]);
    setCustomerId(null);
    setCustomer(null);
    setBirthday(false);
    setUseLoyaltyPoints(false);
    setPointRequest(0);
    setVoucher("");
    setVoucherInput("");
    setO2oSessionId(null);
    setServerQuote(null);
    notify(msg, true);
    scanRef.current?.focus();
  };

  // Park current order (Lưu tạm đơn)
  const parkOrder = () => {
    const flushedLines = flushPendingQtyDrafts();
    if (!flushedLines.length) return;
    const newDraft = {
      id: `TMP-${Date.now().toString().slice(-4)}`,
      time: new Date().toLocaleTimeString("vi-VN"),
      lines: flushedLines,
      customer,
      voucher,
      sessionId: o2oSessionId,
    };
    const updated = [newDraft, ...parkedOrders];
    setParkedOrders(updated);
    localStorage.setItem("yofaso_pos_parked_orders", JSON.stringify(updated));
    resetOrder(`Đã lưu tạm đơn ${newDraft.id} vào hàng chờ.`);
  };

  // Restore parked order
  const restoreParkedOrder = (draft: (typeof parkedOrders)[0]) => {
    setQtyDrafts({});
    setDon(draft.lines);
    setCustomer(draft.customer);
    setCustomerId(draft.customer?.id ?? null);
    setVoucher(draft.voucher);
    setO2oSessionId(draft.sessionId ?? null);
    const updated = parkedOrders.filter((p) => p.id !== draft.id);
    setParkedOrders(updated);
    localStorage.setItem("yofaso_pos_parked_orders", JSON.stringify(updated));
    notify(`Đã nạp lại đơn tạm ${draft.id}`, true);
  };

  // Open Payment modal
  const handlePay = () => {
    if (shiftStatus !== "DANG_MO") {
      setOpenShiftModal(true);
      notify("Ca làm việc chưa mở", false);
      return;
    }
    const flushedLines = flushPendingQtyDrafts();
    if (!flushedLines.length) {
      notify("Giỏ hàng đang trống", false);
      return;
    }
    setPanel("payment");
  };

  // Complete Payment & Save to Database (POST /pos/orders)
  const completePayment = async (method: Method, tendered: number): Promise<Order | null> => {
    const key = crypto.randomUUID();
    const effectiveSessionId = o2oSessionId || don.find((d) => d.sessionId)?.sessionId || undefined;
    const effectiveVoucher = birthdayActive ? "BIRTHDAY15" : voucher || undefined;
    const isZeroTotal = tt <= 0;
    const payload = {
      items: don.map((d) => ({
        variantId: d.variantId || d.maQuanLy,
        quantity: d.soLuong,
        sessionId: d.sessionId || effectiveSessionId || undefined,
      })),
      customerId: customerId || undefined,
      voucher: effectiveVoucher,
      sessionId: effectiveSessionId,
      useLoyaltyPoints: Boolean(customerId && useLoyaltyPoints && pointsUsed > 0),
      redeemPoints: pointsUsed > 0 ? pointsUsed : undefined,
      cashReceived: isZeroTotal ? 0 : tendered,
      paymentMethod: isZeroTotal
        ? "TIEN_MAT_TAI_QUAY"
        : method === "CASH"
        ? "TIEN_MAT_TAI_QUAY"
        : "VIETQR_TAI_QUAY",
    };

    try {
      const res = await api<any>("/pos/orders", "POST", payload, key);
      const createdOrderId = res.orderId || res.id || `POS-${Date.now().toString().slice(-4)}`;
      const serverRedeemed = Number(res.pointsRedeemed ?? res.redeemedPoints ?? pointsUsed) || 0;

      const createdOrder: Order = {
        id: createdOrderId,
        orderId: createdOrderId,
        created: new Date().toISOString(),
        lines: don,
        discount: Number(res.discount ?? giam),
        comboDiscount,
        voucherCode: effectiveVoucher,
        discountDetails,
        pointsUsed: serverRedeemed,
        customerId: customerId ?? undefined,
        customerName: customer?.name ?? "Khách tại quầy",
        customerPhone: customer?.phone ?? "",
        cashierId: user?.name || "Thu ngân",
        method: isZeroTotal ? "CASH" : method,
        tendered: isZeroTotal ? 0 : tendered,
        total: Number(res.total ?? tt),
        status: "HOAN_TAT",
        channel: "TAI_QUAY_POS",
      };

      pushToast({
        tone: "success",
        title: `Đã tạo hóa đơn #${createdOrderId} thành công!`,
        detail: "Tồn kho Single Pool đã được trừ tự động & ghi nhận sổ cái kho",
      });

      // Update current shift sales, stock & voucher usage
      fetchShift();
      fetchProducts();
      void fetchPromotions(null);

      // Reset cart & clear persisted F5 draft
      cartDraftMeta.clear();
      setServerQuote(null);

      return createdOrder;
    } catch (err: any) {
      if (err.code === "STOCK_INSUFFICIENT") void fetchProducts();
      pushToast({
        tone: "error",
        title: "Lỗi tạo đơn hàng POS",
        detail: err.message || "Không thể hoàn tất đơn hàng",
      });
      return null;
    }
  };

  // Customer Loyalty Assign
  const assignCustomer = (c: Customer, birthdayVoucher: boolean, points: number, usePointsIntent?: boolean) => {
    setCustomer(c);
    setCustomerId(c.id);
    setBirthday(birthdayVoucher);
    if (birthdayVoucher) setVoucher("");
    const wantPoints = typeof usePointsIntent === "boolean" ? usePointsIntent : points > 0;
    setUseLoyaltyPoints(wantPoints);
    setPointRequest(wantPoints && points > 0 && tong > 0 ? points : 0);
    setPanel(null);
    notify(`Đã gán ${c.isWalkIn ? "khách vãng lai" : "khách hàng"} ${c.name}`, true);
  };

  // Load O2O Set
  const loadO2OSet = (setItems: BienThe[], sessionId?: string) => {
    if (shiftStatus !== "DANG_MO") {
      setOpenShiftModal(true);
      notify("Vui lòng mở ca làm việc trước khi nạp đơn O2O.", false);
      return false;
    }
    const tagged = sessionId ? setItems.map((it) => ({ ...it, sessionId })) : setItems;
    const loaded = loadSet(don, tagged);
    if (!loaded) return false;
    setDon(loaded);
    if (sessionId) setO2oSessionId(sessionId);
    setPanel(null);
    notify(
      sessionId
        ? `Đã nạp ${setItems.length} món từ phiên O2O ${sessionId} vào hóa đơn`
        : `Đã nạp ${setItems.length} món phối đồ vào hóa đơn`,
      true
    );
    return true;
  };

  // Low Stock Check (F8)
  const openStockCheck = async () => {
    setPanel("stock");
    setLoadingStock(true);
    try {
      const res = await api<any[]>("/staff/inventory/low-stock?threshold=20&size=30");
      if (Array.isArray(res)) setStockLowList(res);
    } catch (err: any) {
      pushToast({ tone: "error", title: "Không tải được danh sách tồn thấp", detail: err?.message });
    } finally {
      setLoadingStock(false);
    }
  };

  // Browser Print Receipt fallback
  const printReceipt = (order?: Order) => {
    const o = order ?? currentDraftOrder;
    setPrintOrder(o);
    const prevTitle = typeof document !== "undefined" ? document.title : "";
    if (typeof document !== "undefined") {
      const orderCode = String(o?.orderId || o?.id || "POS").replace(/^#?POS-/, "POS-");
      document.title = `Hoa_Don_${orderCode}_YOFASO`;
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
        if (typeof document !== "undefined") {
          setTimeout(() => {
            document.title = prevTitle;
          }, 1500);
        }
      });
    });
  };

  // Apply Voucher (verified live against MySQL via /promotions/quote)
  const applyVoucher = (explicitCode?: string) => {
    const v = (explicitCode ?? voucherInput).trim().toUpperCase();
    if (!v) return;
    const found = activePromotions.find((p) => p.code.toUpperCase() === v);
    if (found?.used) {
      pushToast({
        tone: "warning",
        title: `Mã ${v} đã được khách sử dụng${found.usedOrderId ? ` ở đơn #${found.usedOrderId}` : ""}`,
        detail: "Đồng bộ đa kênh Mobile App & POS — không thể áp dụng lại.",
      });
      return;
    }
    if (found && found.eligible === false) {
      setVoucherInput(v);
      pushToast({
        tone: "warning",
        title: `Không thể áp dụng mã ${v}`,
        detail: found.ineligibleReason || "Khách hàng chưa đủ điều kiện áp dụng mã này.",
      });
      return;
    }
    if (found && tong > 0 && tong < found.minimumTotal) {
      setVoucherInput(v);
      pushToast({
        tone: "warning",
        title: `Mã ${v} yêu cầu đơn tối thiểu ${vnd(found.minimumTotal)}`,
        detail: `Cần mua thêm ${vnd(found.minimumTotal - tong)} để áp dụng mã này.`,
      });
      return;
    }
    setBirthday(false);
    setVoucher(v);
    pushToast({
      tone: "info",
      title: `Đang áp dụng mã voucher ${v}`,
      detail: found ? found.name : "Đang đối soát điều kiện từ máy chủ…",
    });
    setVoucherInput("");
  };

  // Keyboard Shortcuts
  const handlers = useRef({ handlePay, setPanel, openStockCheck });
  handlers.current = { handlePay, setPanel, openStockCheck };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const h = handlers.current;
      if (panel) return;
      const map: Record<string, () => void> = {
        F1: () => setPanel("o2o"),
        F2: () => setPanel("loyalty"),
        F8: h.openStockCheck,
        F9: h.handlePay,
        F12: () => {
          setOperationsTab("shift");
          setPanel("operations");
        },
        Escape: () => scanRef.current?.focus(),
      };
      if (map[e.key]) {
        e.preventDefault();
        map[e.key]?.();
      } else if (e.key.length === 1 && !(document.activeElement instanceof HTMLInputElement) && !(document.activeElement instanceof HTMLTextAreaElement)) {
        scanRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel]);

  const refreshPendingCodCount = useCallback(() => {
    if (!authorized) return;
    api<Array<{ status: string }>>("/pos/cod-settlements?status=CHO_THU_NGAN_XAC_NHAN")
      .then((rows) => {
        if (Array.isArray(rows)) setPendingCodCount(rows.length);
      })
      .catch(() => {});
  }, [authorized]);

  useEffect(() => {
    refreshPendingCodCount();
    const id = setInterval(refreshPendingCodCount, 20000);
    return () => clearInterval(id);
  }, [refreshPendingCodCount]);

  const handleOpenShiftFromParam = useCallback(() => {
    setOperationsTab("shift");
    setPanel("operations");
  }, []);

  const handleOpenCodFromParam = useCallback(() => {
    setOperationsTab("cod");
    setPanel("operations");
  }, []);

  if (!ready || !user || !authorized) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas text-sm text-muted-foreground gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-accent" />
        Đang xác thực quyền thu ngân POS…
      </div>
    );
  }

  const currentDraftOrder: Order = {
    id: activeShift ? `${activeShift.shiftId}-TMP` : "POS-DRAFT",
    created: now?.toISOString() ?? new Date().toISOString(),
    lines: don,
    discount: giam,
    comboDiscount,
    voucherCode: voucher || undefined,
    discountDetails,
    pointsUsed,
    customerId: customerId ?? undefined,
    customerName: customer?.name ?? "Khách tại quầy",
    customerPhone: customer?.phone ?? "",
    cashierId: user.name || "Thu ngân",
    method: "CASH",
    tendered: tt,
    total: tt,
    channel: "TAI_QUAY_POS",
  };

  return (
    <div className="flex h-dvh min-h-0 flex-col bg-canvas text-foreground select-none">
      <Suspense fallback={null}>
        <PosSearchParamsSync
          onOpenShift={handleOpenShiftFromParam}
          onOpenCod={handleOpenCodFromParam}
        />
      </Suspense>
      {/* Top Status Bar */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-surface px-4 py-2 z-40">
        <div className="flex items-center gap-2">
          <Image
            src="/brand/logo.png"
            alt="YoFaSo Shop"
            width={110}
            height={36}
            className="h-8 w-auto object-contain"
            priority
          />
          <span className="text-base font-bold tracking-wide text-accent">POS</span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <User className="h-3.5 w-3.5 text-accent" />
            <span className="font-semibold text-foreground">{user.name}</span>
          </span>

          {activeShift ? (
            <span className="rounded-sm border border-success/40 bg-success-subtle px-2 py-0.5 font-mono text-success font-semibold">
              {activeShift.shiftId} · ĐANG MỞ
            </span>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOpenShiftModal(true)}
              className="h-6 rounded-sm border-warning/50 bg-warning-subtle text-warning text-[11px] font-semibold px-2"
            >
              CHƯA MỞ CA · BẤM ĐỂ MỞ
            </Button>
          )}

          <span className="flex items-center gap-1.5 font-mono text-foreground">
            <Clock className="h-3.5 w-3.5 text-accent" />
            {now ? now.toLocaleTimeString("vi-VN") : "--:--:--"}
          </span>

          {parkedOrders.length > 0 && (
            <span className="rounded-full bg-accent-subtle px-2 py-0.5 text-[11px] font-bold text-accent-hover">
              {parkedOrders.length} đơn tạm
            </span>
          )}
        </div>

        {/* Mobile View Toggle */}
        <div className="flex md:hidden ml-auto items-center gap-1 bg-surface-muted rounded-full p-1 border border-border">
          <Button
            variant={mobileTab === "catalog" ? "default" : "ghost"}
            size="sm"
            onClick={() => setMobileTab("catalog")}
            className="h-7 text-xs rounded-full px-3"
          >
            Sản phẩm
          </Button>
          <Button
            variant={mobileTab === "cart" ? "default" : "ghost"}
            size="sm"
            onClick={() => setMobileTab("cart")}
            className="h-7 text-xs rounded-full px-3 gap-1"
          >
            Hóa đơn
            {don.length > 0 && (
              <span className="bg-accent text-accent-foreground rounded-full px-1.5 text-[10px] font-bold">
                {don.length}
              </span>
            )}
          </Button>
        </div>

        {/* Desktop Action Navigation */}
        <nav className="hidden md:flex ml-auto items-center gap-2" aria-label="Phím tắt POS">
          

          {SHORTCUTS.map(([k, l]) => (
            <Button
              variant="outline"
              key={k}
              className="h-8 rounded-full px-2.5 text-xs gap-1.5"
              onClick={() => {
                if (k === "F1") setPanel("o2o");
                if (k === "F2") setPanel("loyalty");
                if (k === "F8") openStockCheck();
                if (k === "F9") handlePay();
                if (k === "F12") {
                  setOperationsTab("shift");
                  setPanel("operations");
                }
              }}
            >
              <kbd className="font-mono font-bold text-accent-hover">{k}</kbd>
              {l}
            </Button>
          ))}

          {/* Quick ratio reset button */}
          <Button
            variant="ghost"
            size="sm"
            title="Đặt lại tỉ lệ 60:40 (Hoặc double click vào thanh chia)"
            onClick={resetSplitRatio}
            className="h-8 px-2 text-[11px] font-mono text-muted-foreground hover:text-foreground"
          >
            {splitRatio}:{100 - splitRatio}
          </Button>
        </nav>

        <div className="flex items-center gap-2 shrink-0 md:ml-0">
          <StaffNotificationPopover role={user.role} />
          <RoleSwitcher />
        </div>
        <Button
            variant="outline"
            className="h-8 rounded-full px-3 text-xs"
            onClick={() => {
              setOperationsTab("orders");
              setPanel("operations");
            }}
          >
            Đơn hàng & Đổi trả
          </Button>

          <Button
            variant={pendingCodCount > 0 ? "accent" : "outline"}
            className="h-8 rounded-full px-3 text-xs gap-1.5"
            onClick={() => {
              setOperationsTab("cod");
              setPanel("operations");
            }}
          >
            <Banknote className="h-3.5 w-3.5" />
            Nhận COD Shipper
            {pendingCodCount > 0 && (
              <span className="rounded-full bg-destructive px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                {pendingCodCount}
              </span>
            )}
          </Button>
      </header>

      {/* Main Split Layout: Left Section (Products) & Right Section (Retail Bill) */}
      <main
        ref={containerRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row relative"
      >
        {/* Left Side: Product Catalog & Barcode Scanner */}
        <section
          style={{ width: typeof window !== "undefined" && window.innerWidth >= 768 ? `${splitRatio}%` : "100%" }}
          className={`flex min-w-0 shrink-0 flex-col gap-3 p-4 border-border overflow-hidden md:border-r ${
            mobileTab === "catalog" ? "flex flex-1" : "hidden md:flex"
          }`}
        >
          {/* Barcode Search Box + Camera Scanner */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <ScanBarcode className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-primary" />
              <input
                ref={scanRef}
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void scanBarcode();
                }}
                placeholder="Tìm tên sản phẩm / SKU realtime hoặc quét barcode rồi Enter…"
                className="h-12 w-full rounded-lg border-2 border-primary bg-surface-muted pl-12 pr-10 font-mono text-sm xl:pr-44 outline-none placeholder:text-muted-foreground focus:bg-surface focus:border-accent"
              />
              {code && (
                <button
                  type="button"
                  onClick={() => setCode("")}
                  aria-label="Xóa tìm kiếm"
                  className="absolute right-3 xl:right-36 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <span className="absolute right-4 top-1/2 hidden -translate-y-1/2 font-mono xl:block text-[11px] text-muted-foreground">
                TÌM NHANH · ENTER
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPosCameraOpen((v) => !v)}
              title="Dùng Camera điện thoại / Webcam làm máy quét mã vạch SKU"
              className="h-12 shrink-0 gap-1.5 px-3.5 text-xs font-bold"
            >
              <Camera className="h-4 w-4 text-accent-hover" />
              <span className="hidden sm:inline">{posCameraOpen ? "Đóng quét" : "Quét Camera"}</span>
            </Button>
          </div>

          <CameraBarcodeScanner
            open={posCameraOpen}
            continuous
            title="Máy quét Camera POS — Thêm nhanh sản phẩm vào giỏ"
            hint="Hướng camera vào thẻ bài mã vạch Code 128 hoặc QR sản phẩm để nạp thẳng vào hóa đơn"
            onScan={(decoded) => void scanBarcode(decoded)}
            onClose={() => setPosCameraOpen(false)}
          />

          {/* Category Filter: Row 1 = All + Root Groups (Nam/Nữ), Row 2 = Draggable Sub-category Slider */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={activeRootGroup === "ALL" ? "default" : "outline"}
                onClick={() => handleSelectRootGroup("ALL")}
                aria-expanded={subCategoryOpen && activeRootGroup === "ALL"}
                className="h-8 rounded-full px-3.5 text-xs shrink-0 gap-1.5"
              >
                <span>
                  Tất cả
                  {activeRootGroup === "ALL" && searchQuery.trim()
                    ? ` (${productsTotal})`
                    : allRootProductTotal > 0
                    ? ` (${allRootProductTotal})`
                    : ""}
                </span>
                {activeRootGroup === "ALL" && subCategoryOpen ? (
                  <ChevronUp className="h-3.5 w-3.5 opacity-80" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                )}
              </Button>
              {rootCategories.map((root) => {
                const isGroupActive = activeRootGroup === root.categoryId;
                const isExpanded = isGroupActive && subCategoryOpen;
                const rootCount =
                  isGroupActive && searchQuery.trim()
                    ? productsTotal
                    : typeof root.productCount === "number"
                    ? root.productCount
                    : isGroupActive
                    ? productsTotal
                    : null;
                return (
                  <Button
                    type="button"
                    key={root.categoryId}
                    variant={isGroupActive ? "default" : "outline"}
                    onClick={() => handleSelectRootGroup(root.categoryId)}
                    aria-expanded={isExpanded}
                    className="h-8 rounded-full px-3.5 text-xs shrink-0 gap-1.5"
                  >
                    <span>
                      {root.name}
                      {rootCount !== null ? ` (${rootCount})` : ""}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 opacity-80" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                    )}
                  </Button>
                );
              })}
              <span className="ml-auto text-[11px] font-mono text-muted-foreground">
                Hiển thị {products.length} / {activeGroupProductTotal} SP
              </span>
            </div>

            {subCategoryOpen && visibleSubCategories.length > 0 && (
              <div className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-surface-muted/60 px-1.5 py-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={!canScrollCatLeft}
                  onClick={() => scrollCategoryBar(-1)}
                  aria-label="Cuộn danh mục sang trái"
                  title="Cuộn sang trái"
                  className="h-7 w-7 shrink-0 rounded-full bg-surface disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>

                <div
                  ref={categorySliderRef}
                  onMouseDown={handleCategoryBarMouseDown}
                  onClickCapture={handleCategoryBarClickCapture}
                  className={`flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
                    isDraggingCategoryBar ? "cursor-grabbing" : "cursor-grab"
                  }`}
                >
                  <Button
                    type="button"
                    draggable={false}
                    variant={selectedCategory === activeRootGroup ? "default" : "outline"}
                    onClick={() => {
                      setSelectedCategory(activeRootGroup);
                      void fetchProducts(activeRootGroup, searchQuery);
                    }}
                    className="h-7 rounded-full px-3 text-xs shrink-0"
                  >
                    {activeRootGroup === "ALL"
                      ? `Tất cả sản phẩm (${allRootProductTotal})`
                      : `Tất cả ${rootCategories.find((r) => r.categoryId === activeRootGroup)?.name ?? ""}${
                          typeof rootCategories.find((r) => r.categoryId === activeRootGroup)?.productCount === "number"
                            ? ` (${rootCategories.find((r) => r.categoryId === activeRootGroup)?.productCount})`
                            : ""
                        }`}
                  </Button>
                  {visibleSubCategories.map((cat) => {
                    const isMidGroup = groupParentIds.has(cat.categoryId);
                    const isSelected = selectedCategory === cat.categoryId;
                    return (
                      <Button
                        type="button"
                        draggable={false}
                        key={cat.categoryId}
                        variant={isSelected ? "default" : "outline"}
                        onClick={() => {
                          setSelectedCategory(cat.categoryId);
                          void fetchProducts(cat.categoryId, searchQuery);
                        }}
                        className={`h-7 rounded-full px-3 text-xs shrink-0 ${
                          !isSelected && isMidGroup
                            ? "border-accent/50 bg-accent-subtle/40 font-semibold text-foreground"
                            : ""
                        }`}
                      >
                        {cat.name}
                        {typeof cat.productCount === "number" ? ` (${cat.productCount})` : ""}
                      </Button>
                    );
                  })}
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={!canScrollCatRight}
                  onClick={() => scrollCategoryBar(1)}
                  aria-label="Cuộn danh mục sang phải"
                  title="Cuộn sang phải"
                  className="h-7 w-7 shrink-0 rounded-full bg-surface disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>

          {/* Parked Orders Bar (if any) */}
          {parkedOrders.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto rounded-lg bg-surface-muted p-2 border border-border text-xs">
              <span className="font-semibold text-muted-foreground shrink-0 flex items-center gap-1">
                <Layers className="h-3.5 w-3.5 text-accent" />
                Đơn tạm:
              </span>
              {parkedOrders.map((p) => (
                <Button
                  key={p.id}
                  variant="outline"
                  size="sm"
                  onClick={() => restoreParkedOrder(p)}
                  className="h-7 text-xs rounded-md border-accent/40 bg-surface gap-1 shrink-0"
                >
                  <span className="font-mono font-bold text-accent-hover">{p.id}</span>
                  <span className="text-muted-foreground">({p.lines.length} món)</span>
                </Button>
              ))}
            </div>
          )}

          {/* Product Cards Grid (Responsive auto-fitting to left panel width) */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {loadingProducts ? (
              <div className="flex h-64 items-center justify-center gap-2 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin text-accent" />
                <span>Đang tải sản phẩm…</span>
              </div>
            ) : visibleProducts.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center text-center text-muted-foreground">
                <ShoppingBag className="h-10 w-10 mb-2 opacity-40" />
                <p>
                  {debouncedCode.trim()
                    ? `Không tìm thấy sản phẩm hoặc SKU khớp "${debouncedCode.trim()}".`
                    : "Không tìm thấy sản phẩm trong danh mục này."}
                </p>
              </div>
            ) : (
              <div
                className="grid gap-3"
                style={{
                  gridTemplateColumns: `repeat(auto-fill, minmax(${splitRatio >= 65 ? "200px" : "160px"}, 1fr))`,
                }}
              >
                {visibleProducts.map((p) => {
                  const imgUrl = p.coverUrl ? catalogImage(p.coverUrl) : "/assets/p-shirt.jpg";
                  return (
                    <article
                      key={p.productId}
                      onClick={() => handleProductCardClick(p)}
                      className="group flex flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-xs transition-all duration-150 hover:-translate-y-1 hover:border-accent hover:shadow-md cursor-pointer"
                    >
                      {/* Product Thumbnail */}
                      <div className="relative aspect-square w-full bg-surface-muted overflow-hidden">
                        <img
                          src={imgUrl}
                          alt={p.name}
                          loading="lazy"
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = "/assets/p-shirt.jpg";
                          }}
                          className="h-full w-full object-contain p-2 mix-blend-multiply transition-transform duration-300 group-hover:scale-105"
                        />
                        {p.hasDiscount && (
                          <span className="absolute top-2 left-2 rounded-md bg-destructive px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                            -{p.discountPercent}%
                          </span>
                        )}
                        {p.vtonCategoryLabel && (
                          <span className="absolute bottom-2 left-2 rounded-md bg-black/60 backdrop-blur-xs px-1.5 py-0.5 text-[10px] font-medium text-white">
                            {p.vtonCategoryLabel}
                          </span>
                        )}
                      </div>

                      {/* Product Info */}
                      <div className="flex flex-1 flex-col gap-1 p-3">
                        <h3 className="line-clamp-2 text-xs font-semibold text-foreground leading-snug group-hover:text-accent-hover">
                          {p.name}
                        </h3>
                        <p className="font-mono text-[11px] text-muted-foreground">{p.sku}</p>

                        <div className="mt-auto pt-2 flex items-baseline justify-between">
                          <span className="font-mono text-sm font-bold text-accent-hover">
                            {vnd(Number(p.minPrice || p.originalPrice || 0))}
                          </span>
                          {p.hasDiscount && p.originalPrice && (
                            <span className="font-mono text-[11px] text-muted-foreground line-through">
                              {vnd(Number(p.originalPrice))}
                            </span>
                          )}
                        </div>

                        {/* Quick action button */}
                        <div className="mt-2 flex items-center justify-between border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
                          <span>{p.soldCount ? `Đã bán ${p.soldCount}` : "Sẵn sàng"}</span>
                          <span className="flex items-center gap-1 font-semibold text-accent-hover">
                            <PlusCircle className="h-3.5 w-3.5" />
                            Chọn
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Resizable Divider Handle (Hidden on Mobile) */}
        <div
          role="separator"
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onDoubleClick={resetSplitRatio}
          title="Kéo sang trái/phải để co giãn tỉ lệ. Nhấp đúp để đặt lại 60:40."
          className={`hidden md:flex w-2.5 items-center justify-center cursor-col-resize hover:bg-accent/20 active:bg-accent/40 transition-colors z-20 group relative border-x border-border ${
            isDragging ? "bg-accent/40" : "bg-surface-muted"
          }`}
        >
          <div className="h-10 w-1 rounded-full bg-muted-foreground/40 group-hover:bg-accent-hover transition-colors flex items-center justify-center">
            <GripVertical className="h-4 w-4 text-muted-foreground/60 group-hover:text-accent-hover -ml-1.5" />
          </div>
        </div>

        {/* Right Side: Retail Bill (Hóa đơn bán lẻ tại quầy) */}
        <aside
          style={{ width: typeof window !== "undefined" && window.innerWidth >= 768 ? `${100 - splitRatio}%` : "100%" }}
          className={`flex min-w-0 shrink-0 flex-col bg-surface border-border overflow-hidden ${
            mobileTab === "cart" ? "flex flex-1" : "hidden md:flex"
          }`}
        >
          {/* Bill Header */}
          <div className="flex items-center justify-between border-b border-border px-4 py-3 bg-surface">
            <div>
              <h1 className="text-sm font-bold leading-tight flex items-center gap-2">
                Hóa đơn bán lẻ tại quầy
                <span className="font-mono text-xs text-accent-hover">
                  #{activeShift ? `${activeShift.shiftId}-01` : "POS-NEW"}
                </span>
              </h1>
              <p className="font-mono text-[11px] text-muted-foreground">
                Kênh: {vnLabel("TAI_QUAY_POS")} · {don.length} mặt hàng ({don.reduce((s, d) => s + d.soLuong, 0)} chiếc)
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              title="Tra cứu khách hàng thân thiết (F2)"
              aria-label="Tra cứu khách hàng thân thiết"
              onClick={() => setPanel("loyalty")}
              className="h-8 gap-1.5 text-xs rounded-full px-2.5"
            >
              <User className="h-3.5 w-3.5 text-accent" />
              {customer ? customer.name : "Khách CRM (F2)"}
            </Button>
          </div>

          {/* Assigned Customer Badge */}
          {customer && (
            <div className="flex items-center justify-between border-b border-border bg-accent-subtle px-4 py-2 text-xs">
              <span className="flex flex-wrap items-center gap-1.5">
                <b>{customer.name}</b> · {customer.phone} ·{" "}
                <span className="font-bold text-accent-hover">
                  {customer.isWalkIn ? "Khách vãng lai" : vnLabel(customer.tier)}
                </span>{" "}
                ({customer.points} điểm)
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Bỏ khách hàng"
                onClick={() => {
                  setCustomerId(null);
                  setCustomer(null);
                  setBirthday(false);
                  setUseLoyaltyPoints(false);
                  setPointRequest(0);
                }}
                className="h-6 w-6 text-muted-foreground hover:text-destructive"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}

          {/* Line Items Table */}
          <div className="min-h-40 flex-1 overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-surface-muted text-left text-[11px] uppercase text-muted-foreground z-10">
                <tr>
                  <th className="px-3 py-2">Sản phẩm / SKU</th>
                  <th className="px-2 py-2 text-right">Đơn giá</th>
                  <th className="px-2 py-2 text-center">SL</th>
                  <th className="px-2 py-2 text-right">Thành tiền</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {don.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-16 text-center text-muted-foreground">
                      <Search className="mx-auto mb-2 h-6 w-6 opacity-40" />
                      Quét mã vạch hoặc bấm chọn sản phẩm bên trái để thêm vào hóa đơn
                    </td>
                  </tr>
                )}
                {don.map((d) => (
                  <tr key={d.variantId || d.maQuanLy} className="border-b border-border hover:bg-muted/30 transition-colors">
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-foreground line-clamp-1">{d.ten}</p>
                      <p className="font-mono text-[10px] text-muted-foreground">
                        {d.sku} {d.size ? `· Size ${d.size}` : ""} {d.mau ? `· ${d.mau}` : ""}
                      </p>
                    </td>
                    <td className="px-2 text-right font-mono text-muted-foreground">{vnd(d.donGia)}</td>
                    <td className="px-2">
                      {(() => {
                        const lineId = d.variantId || d.maQuanLy;
                        const maxTon = Math.max(1, d.ton ?? 99);
                        const draftVal = qtyDrafts[lineId];
                        return (
                          <div className="mx-auto flex w-fit items-center rounded-md border border-border bg-surface">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              title="Giảm"
                              aria-label="Giảm"
                              onClick={() => setQty(lineId, -1)}
                              className="h-6 w-6 rounded-sm p-1"
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <input
                              type="text"
                              inputMode="numeric"
                              aria-label={`Số lượng ${d.ten}`}
                              value={draftVal !== undefined ? draftVal : String(d.soLuong)}
                              onFocus={(e) => {
                                setQtyDrafts((prev) => ({ ...prev, [lineId]: String(d.soLuong) }));
                                e.currentTarget.select();
                              }}
                              onChange={(e) => {
                                const cleaned = e.target.value.replace(/[^0-9]/g, "");
                                setQtyDrafts((prev) => ({ ...prev, [lineId]: cleaned }));
                              }}
                              onBlur={(e) => commitExactQty(lineId, e.currentTarget.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  commitExactQty(lineId, e.currentTarget.value);
                                  e.currentTarget.blur();
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setQtyDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[lineId];
                                    return next;
                                  });
                                  e.currentTarget.blur();
                                }
                              }}
                              className="h-6 w-11 select-text bg-transparent text-center font-mono text-xs font-bold text-foreground outline-none focus:bg-accent-subtle/40"
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              title="Tăng"
                              aria-label="Tăng"
                              disabled={d.soLuong >= maxTon}
                              onClick={() => setQty(lineId, 1)}
                              className="h-6 w-6 rounded-sm p-1 disabled:opacity-35"
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-2 text-right font-mono font-bold text-foreground">{vnd(thanhTien(d))}</td>
                    <td className="pr-3 text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Xóa"
                        aria-label="Xóa"
                        onClick={() => setQty(d.variantId || d.maQuanLy, -999)}
                        className="h-6 w-6 text-muted-foreground hover:text-destructive hover:bg-danger-subtle"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Checkout & Summary Area */}
          <div className="space-y-3 border-t border-border p-4 bg-surface">
            {cartDraftMeta.restored && don.length > 0 && (
              <div className="flex items-center justify-between rounded-md border border-info/30 bg-info-subtle/50 px-3 py-1.5 text-[11px] text-info">
                <span>Đã khôi phục giỏ hàng đang dang dở sau khi tải lại trang.</span>
                <button
                  type="button"
                  onClick={() => {
                    cartDraftMeta.clear();
                    setServerQuote(null);
                  }}
                  className="font-semibold underline hover:no-underline"
                >
                  Xóa nháp
                </button>
              </div>
            )}
            {/* Voucher input */}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Ticket className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-accent" />
                <input
                  value={voucherInput}
                  onChange={(e) => setVoucherInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && applyVoucher()}
                  placeholder="Gõ tên hoặc mã voucher để lọc realtime…"
                  className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-8 font-mono text-xs uppercase outline-none focus:border-primary"
                />
                {voucherInput && (
                  <button
                    type="button"
                    onClick={() => setVoucherInput("")}
                    aria-label="Xóa mã voucher đang gõ"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <Button variant="outline" onClick={() => applyVoucher()} className="h-9 px-3 text-xs font-semibold">
                Áp dụng
              </Button>
            </div>

            {!voucher && voucherInput.trim().length > 0 && (
              <div className="max-h-40 overflow-y-auto rounded-lg border border-border bg-background divide-y divide-border text-xs shadow-xs">
                {filteredPromotions.length === 0 ? (
                  <p className="px-3 py-2 text-muted-foreground">Không tìm thấy voucher phù hợp tại quầy POS.</p>
                ) : (
                  filteredPromotions.slice(0, 6).map((p) => {
                    const shortfall = p.minimumTotal > 0 && tong < p.minimumTotal ? p.minimumTotal - tong : 0;
                    const disabled = Boolean(p.used || p.eligible === false);
                    return (
                      <button
                        key={p.code}
                        type="button"
                        onClick={() => applyVoucher(p.code)}
                        className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                          disabled ? "opacity-60 hover:bg-muted/40" : "hover:bg-accent-subtle/50"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-mono font-bold text-accent-hover truncate">{p.code}</p>
                          <p className="text-[11px] text-muted-foreground truncate">{p.name}</p>
                          {(p.ineligibleReason || shortfall > 0) && (
                            <p className="text-[10px] text-destructive">
                              {p.ineligibleReason || `Mua thêm ${vnd(shortfall)} để dùng`}
                            </p>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                            p.used
                              ? "bg-muted text-muted-foreground"
                              : p.eligible === false
                                ? "bg-warning-subtle text-warning"
                                : "bg-success-subtle text-success"
                          }`}
                        >
                          {p.used
                            ? "Đã dùng"
                            : p.type === "PHAN_TRAM"
                              ? `-${p.value}%`
                              : `-${vnd(p.value)}`}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {!voucher && !voucherInput.trim() && filteredPromotions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {filteredPromotions.slice(0, 5).map((p) => (
                  <button
                    key={p.code}
                    type="button"
                    onClick={() => applyVoucher(p.code)}
                    title={`${p.name}${p.minimumTotal > 0 ? ` (Đơn từ ${vnd(p.minimumTotal)})` : ""}`}
                    className="rounded-full border border-accent/40 bg-accent-subtle/60 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-accent-hover hover:bg-accent-subtle"
                  >
                    {p.code}
                  </button>
                ))}
              </div>
            )}

            {!customerId && !voucher && (
              <p className="text-[11px] text-muted-foreground">
                Khách vãng lai vô danh chỉ hiện mã công khai.{" "}
                <button
                  type="button"
                  onClick={() => setPanel("loyalty")}
                  className="font-semibold text-accent-hover underline"
                >
                  Gán SĐT khách (F2)
                </button>{" "}
                để mở khóa ưu đãi thành viên &amp; mã 1 lần.
              </p>
            )}

            {voucher && (
              <div className="flex items-center justify-between rounded-md bg-accent-subtle px-3 py-1.5 text-xs">
                <span>
                  <b className="font-mono text-accent-hover">{voucher}</b> —{" "}
                  {serverQuote?.voucherName ||
                    activePromotions.find((p) => p.code.toUpperCase() === voucher)?.name ||
                    "Mã khuyến mãi"}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  title="Bỏ voucher"
                  aria-label="Bỏ voucher"
                  className="h-6 w-6 shrink-0"
                  onClick={() => {
                    setVoucher("");
                    pushToast({ tone: "info", title: `Đã gỡ mã voucher ${voucher}` });
                  }}
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
            )}

            {comboDiscount > 0 && (
              <div className="flex items-center justify-between rounded-md bg-success-subtle px-3 py-1.5 text-xs text-success font-semibold">
                <span>✨ Tự động áp dụng Combo VTON (−5%)</span>
                <span className="font-mono">-{vnd(comboDiscount)}</span>
              </div>
            )}

            {birthdayActive && (
              <div className="flex items-center justify-between bg-accent-subtle px-3 py-1.5 text-xs rounded-md">
                <span className="font-semibold text-accent-hover">🎂 Ưu đãi sinh nhật −15%</span>
                <Button variant="ghost" size="icon" aria-label="Bỏ ưu đãi sinh nhật" onClick={() => setBirthday(false)}>
                  <X className="h-3 w-3" />
                </Button>
              </div>
            )}

            {customer && (
              <div className="rounded-lg border border-border bg-surface-muted/50 px-3 py-2 text-xs space-y-2">
                <label
                  className={`flex items-center justify-between gap-2 ${
                    maxBalancePts >= 10 ? "cursor-pointer" : "cursor-not-allowed opacity-60"
                  }`}
                >
                  <span className="flex items-center gap-2 font-semibold text-foreground">
                    <Checkbox
                      checked={useLoyaltyPoints && maxBalancePts >= 10}
                      disabled={maxBalancePts < 10}
                      onCheckedChange={(v) => {
                        const checked = v === true;
                        setUseLoyaltyPoints(checked);
                        setPointRequest(0);
                      }}
                    />
                    <span>
                      Đổi điểm tích lũy{" "}
                      <span className="font-mono text-accent-hover">
                        ({customer.points.toLocaleString("vi-VN")} điểm có sẵn)
                      </span>
                    </span>
                  </span>
                  {pointsUsed > 0 && (
                    <span className="font-mono font-bold text-destructive">
                      −{vnd(pointsUsed * 100)}
                    </span>
                  )}
                </label>
                {maxBalancePts < 10 ? (
                  <p className="text-[11px] text-muted-foreground">
                    Cần tối thiểu 10 điểm (1.000đ) để đổi giảm giá.
                  </p>
                ) : useLoyaltyPoints && don.length > 0 && maxOrderPts >= 10 ? (
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[11px] text-muted-foreground">
                      Đang đổi <b className="font-mono text-foreground">{pointsUsed}</b>/{maxOrderPts} điểm (bội số 10)
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pointsUsed <= 10}
                        onClick={() => {
                          setPointInputDraft(null);
                          setPointRequest(Math.max(10, pointsUsed - 10));
                        }}
                        className="h-6 px-2 font-mono text-[11px]"
                      >
                        −10
                      </Button>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Số điểm muốn đổi"
                        value={pointInputDraft !== null ? pointInputDraft : String(pointsUsed)}
                        onFocus={(e) => {
                          setPointInputDraft(String(pointsUsed));
                          e.currentTarget.select();
                        }}
                        onChange={(e) => setPointInputDraft(e.target.value.replace(/[^0-9]/g, ""))}
                        onBlur={(e) => {
                          const parsed = Number.parseInt(e.currentTarget.value.trim(), 10);
                          setPointInputDraft(null);
                          if (!Number.isFinite(parsed) || parsed <= 0) {
                            setPointRequest(10);
                            return;
                          }
                          const snapped = Math.max(10, Math.min(maxOrderPts, Math.floor(parsed / 10) * 10));
                          setPointRequest(snapped);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            e.currentTarget.blur();
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setPointInputDraft(null);
                            e.currentTarget.blur();
                          }
                        }}
                        className="h-6 w-12 select-text rounded border border-border bg-surface text-center font-mono text-[11px] font-bold text-foreground outline-none focus:border-accent"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pointsUsed >= maxOrderPts}
                        onClick={() => {
                          setPointInputDraft(null);
                          setPointRequest(Math.min(maxOrderPts, pointsUsed + 10));
                        }}
                        className="h-6 px-2 font-mono text-[11px]"
                      >
                        +10
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={pointsUsed === maxOrderPts}
                        onClick={() => {
                          setPointInputDraft(null);
                          setPointRequest(0);
                        }}
                        className="h-6 px-1.5 text-[11px] text-accent-hover"
                      >
                        Tối đa
                      </Button>
                    </div>
                  </div>
                ) : useLoyaltyPoints && don.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    Sẽ tự động khấu trừ tối đa {maxBalancePts} điểm ({vnd(maxBalancePts * 100)}) ngay khi thêm sản phẩm.
                  </p>
                ) : null}
              </div>
            )}

            {/* Calculations Breakdown */}
            <dl className="space-y-1 text-xs">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Tổng tiền hàng</dt>
                <dd className="font-mono font-semibold">{vnd(tong)}</dd>
              </div>
              {discountDetails.length > 0 ? (
                discountDetails.map((d, i) => (
                  <div key={`${d.type}-${i}`} className="flex justify-between">
                    <dt className="text-muted-foreground">{d.label}</dt>
                    <dd className="font-mono text-destructive font-semibold">-{vnd(d.amount)}</dd>
                  </div>
                ))
              ) : (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Giảm giá / Chiết khấu</dt>
                  <dd className="font-mono text-destructive font-semibold">-{vnd(giam)}</dd>
                </div>
              )}
            </dl>

            <div className="flex flex-wrap items-end justify-between gap-2 border-t-2 border-dashed border-border pt-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">TỔNG THANH TOÁN</span>
              <span className="font-mono text-2xl font-bold leading-tight text-accent-hover">{vnd(tt)}</span>
            </div>

            {/* Temporary order / Cancel actions */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button
                variant="outline"
                disabled={!don.length}
                onClick={parkOrder}
                className="h-8 font-semibold text-xs gap-1.5"
              >
                <Save className="h-3.5 w-3.5" />
                Lưu tạm đơn
              </Button>
              <Button
                variant="outline"
                disabled={!don.length}
                onClick={() => don.length && setCancelCartOpen(true)}
                className="h-8 font-semibold text-xs text-destructive hover:bg-danger-subtle hover:text-destructive gap-1.5"
              >
                <X className="h-3.5 w-3.5" />
                Hủy đơn
              </Button>
            </div>

            {/* Primary Payment Button (F9) */}
            <Button
              variant="default"
              disabled={shiftStatus !== "DANG_MO" || !don.length}
              onClick={handlePay}
              className="h-12 w-full gap-2 text-base font-bold shadow-md hover:opacity-95"
            >
              THANH TOÁN <kbd className="font-mono text-xs opacity-75">(F9)</kbd>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </aside>
      </main>

      {/* Variant Selection Modal (When clicking a product card) */}
      <Dialog
        open={selectedProductForVariant !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedProductForVariant(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogTitle className="text-base font-bold leading-snug">
            Chọn biến thể size & màu sắc
          </DialogTitle>
          <DialogDescription className="text-xs">
            {selectedProductForVariant?.name} · SKU: {selectedProductForVariant?.sku}
          </DialogDescription>

          {loadingVariants ? (
            <div className="py-8 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin text-accent" />
              Đang tải danh sách biến thể SKU…
            </div>
          ) : productVariants.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Không có biến thể khả dụng cho sản phẩm này.
            </p>
          ) : (
            <div className="space-y-3 pt-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Danh sách biến thể có sẵn trong kho ({productVariants.length}):
              </p>
              <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                {productVariants.map((v) => {
                  const rem = tonCon({ ton: v.stock, variantId: v.variantId, maQuanLy: v.sku });
                  const isOut = rem <= 0;
                  return (
                    <div
                      key={v.variantId || v.sku}
                      onClick={() => !isOut && addVariantToCart(v, selectedProductForVariant)}
                      className={`flex items-center justify-between rounded-lg border p-3 transition-all ${
                        isOut
                          ? "opacity-50 border-border bg-surface-muted cursor-not-allowed"
                          : "border-border bg-surface hover:border-accent hover:bg-accent-subtle cursor-pointer"
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm">Size {v.size}</span>
                          <span className="text-xs text-muted-foreground">· Màu {v.colorName}</span>
                          {v.colors && (
                            <span
                              className="h-3 w-3 rounded-full border border-black/20"
                              style={{ backgroundColor: v.colors.split(",")[0] }}
                            />
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-muted-foreground">SKU: {v.sku}</p>
                      </div>

                      <div className="text-right">
                        <p className="font-mono font-bold text-sm text-accent-hover">
                          {vnd(Number(v.salePrice || v.price || 0))}
                        </p>
                        <span
                          className={`text-[11px] font-semibold flex items-center gap-1 justify-end ${
                            isOut ? "text-destructive" : rem <= 5 ? "text-warning" : "text-success"
                          }`}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          {isOut ? "Hết hàng" : `Còn ${rem} chiếc`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Open Shift Modal (when shift is not yet opened in database) */}
      <Dialog open={openShiftModal} onOpenChange={setOpenShiftModal}>
        <DialogContent className="max-w-md">
          <DialogTitle className="text-lg font-bold">Mở ca làm việc thu ngân</DialogTitle>
          <DialogDescription className="text-xs">
            Hệ thống cơ sở dữ liệu yêu cầu mở ca để bắt đầu ghi nhận các giao dịch bán hàng POS.
          </DialogDescription>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleOpenShift();
            }}
            className="space-y-4 pt-3"
          >
            <label className="block space-y-1.5 text-xs font-semibold">
              Tiền mặt đầu ca (VNĐ)
              <input
                type="number"
                min="0"
                step="1000"
                value={openingAmountInput}
                onChange={(e) => setOpeningAmountInput(e.target.value)}
                className="h-11 w-full rounded-md border border-border bg-surface px-3 font-mono text-lg font-bold outline-none focus:border-primary"
              />
            </label>
            <div className="flex gap-2">
              {[1000000, 2000000, 3000000].map((v) => (
                <Button
                  type="button"
                  variant="outline"
                  key={v}
                  onClick={() => setOpeningAmountInput(String(v))}
                  className="flex-1 text-xs"
                >
                  {v / 1000000} triệu
                </Button>
              ))}
            </div>
            <Button type="submit" disabled={openingShiftLoading} className="h-11 w-full gap-2 font-bold">
              {openingShiftLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Xác nhận mở ca làm việc
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Action Dialogs (Loyalty, O2O, Payment, Operations, Stock) */}
      <Dialog
        open={panel !== null}
        onOpenChange={(open) => {
          if (!open) setPanel(null);
        }}
      >
        <DialogContent className={panel === "loyalty" ? "max-w-xl" : "max-w-4xl"}>
          <DialogTitle className="pr-10 text-lg leading-snug">
            {panel === "loyalty"
              ? "Tra cứu khách hàng CRM & Chương trình thân thiết (F2)"
              : panel === "o2o"
              ? "Tra cứu phiên thử đồ ảo O2O (F1)"
              : panel === "payment"
              ? "Thanh toán bán lẻ tại quầy (F9)"
              : panel === "stock"
              ? "Kiểm tồn kho (F8)"
              : "Quản lý đơn hàng & Kết ca"}
          </DialogTitle>
          <DialogDescription>
            YoFaSo Shop · POS Terminal · Thu ngân {user.name}
          </DialogDescription>

          {panel === "loyalty" && <Loyalty payable={tong} onAssign={assignCustomer} />}
          {panel === "o2o" && <O2O onLoad={loadO2OSet} />}
          {panel === "payment" && (
            <Payment
              draft={currentDraftOrder}
              onComplete={completePayment}
              onPrint={printReceipt}
              onClose={() => setPanel(null)}
            />
          )}
          {panel === "operations" && (
            <Operations
              initialTab={operationsTab}
              orders={[]}
              catalog={[]}
              shiftId={activeShift?.shiftId}
              shiftStatus={shiftStatus}
              onPrint={printReceipt}
              onCloseShift={async (counts, note) => {
                if (!activeShift) return;
                try {
                  const totalCounted = Object.entries(counts).reduce((sum, [d, c]) => sum + Number(d) * Number(c), 0);
                  await api(`/pos/shifts/${encodeURIComponent(activeShift.shiftId)}/close`, "POST", {
                    amount: totalCounted,
                    note,
                  });
                  setShiftStatus("DA_DONG_CHO_DUYET");
                  setPanel(null);
                  pushToast({
                    tone: "success",
                    title: `Đã nộp báo cáo kết ca ${activeShift.shiftId} thành công!`,
                    detail: "Ca đã chuyển trạng thái sang Chờ chủ shop phê duyệt",
                  });
                  fetchShift();
                } catch (err: any) {
                  pushToast({
                    tone: "error",
                    title: "Không thể nộp báo cáo kết ca",
                    detail: err.message || "Vui lòng kiểm tra lại.",
                  });
                }
              }}
              onOrderUpdated={() => {
                fetchProducts();
                fetchShift();
                refreshPendingCodCount();
              }}
            />
          )}
          {panel === "stock" && (
            <div className="space-y-4">
              {loadingStock ? (
                <div className="py-8 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin text-accent" />
                  Đang truy vấn dữ liệu tồn kho…
                </div>
              ) : stockLowList.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Kho đang ở mức tồn an toàn, không có biến thể nào dưới ngưỡng cảnh báo.
                </p>
              ) : (
                <div className="overflow-auto max-h-96 rounded-lg border border-border">
                  <table className="w-full text-xs">
                    <thead className="bg-surface-muted text-left sticky top-0">
                      <tr>
                        <th className="p-3">SKU</th>
                        <th className="p-3">Kích cỡ / Màu</th>
                        <th className="p-3">Vị trí giá kệ</th>
                        <th className="p-3 text-right">Tồn kho Single Pool</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stockLowList.map((p) => (
                        <tr key={p.variantId || p.sku} className="border-b border-border hover:bg-muted/30">
                          <td className="p-3">
                            <div className="font-mono font-bold">{p.sku}</div>
                            {p.productName && (
                              <div className="mt-0.5 text-[11px] text-muted-foreground">{p.productName}</div>
                            )}
                          </td>
                          <td className="p-3">
                            Size {p.size} · {p.colorName}
                          </td>
                          <td className="p-3 font-mono text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3 w-3 text-accent" />
                              {p.shelf || "Kệ chính"}
                            </span>
                          </td>
                          <td className="text-right p-3 font-mono font-bold text-destructive">
                            {p.stock ?? p.soLuongTonKho ?? 0}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Cancel Cart Confirm Dialog */}
      <ConfirmDialog
        open={cancelCartOpen}
        title="Xác nhận hủy hóa đơn hiện tại?"
        description="Toàn bộ sản phẩm, mã giảm giá và khách hàng đã chọn trên quầy sẽ được làm trống."
        confirmLabel="Hủy hóa đơn"
        cancelLabel="Giữ lại"
        tone="danger"
        onConfirm={() => {
          setCancelCartOpen(false);
          resetOrder("Đã hủy hóa đơn đang soạn trên quầy");
        }}
        onClose={() => setCancelCartOpen(false)}
      />

      {/* Printing Sheet (browser print fallback, centered on A4) */}
      {now &&
        printOrder &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="print-sheet">
            <Receipt order={printOrder} />
          </div>,
          document.body
        )}
    </div>
  );
}
