import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  InputAccessoryView,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Extrapolation,
  LinearTransition,
  SlideOutLeft,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { api, ApiError, publicUrl } from "@/lib/api";
import { useResource } from "@/hooks/use-resource";
import { useSession } from "@/lib/session";
import type { Row } from "@/lib/models";
import { Colors, Radii, Shadows } from "@/constants/theme";
import { formatVND, isVoucherInUseOrUsed } from "@/lib/catalog-data";
import { Button, EmptyState, Sheet } from "@/components/shop/ui";
import {
  AnimatedToast,
  SPRING_SNAPPY,
  ScalePressable,
} from "@/components/shop/MotionPrimitives";
import { ListCardSkeleton, SmartImage } from "@/components/shop/Skeleton";

const SWIPE_DELETE_WIDTH = 86;
const SWIPE_MAX_OVERSHOOT = 114;
const MAX_CART_QTY = 9999;
const QTY_KEYBOARD_ACCESSORY_ID = "yofaso-cart-qty-done";

interface SwipeableCartRowProps {
  itemId: string;
  itemName: string;
  isOpen: boolean;
  isBusy: boolean;
  onSwipeStart: (id: string) => void;
  onOpenChange: (id: string, open: boolean) => void;
  onDelete: () => void;
  children: ReactNode;
}

/**
 * Shopee-style swipe-left-to-reveal-delete row running 100% on the UI thread (60fps).
 */
const SwipeableCartRow = memo(function SwipeableCartRow({
  itemId,
  itemName,
  isOpen,
  isBusy,
  onSwipeStart,
  onOpenChange,
  onDelete,
  children,
}: SwipeableCartRowProps) {
  const reducedMotion = useReducedMotion();
  const translateX = useSharedValue(0);
  const startX = useSharedValue(0);

  // Sync external close (e.g. another card opened, list scrolled, or row tapped)
  useEffect(() => {
    const target = isOpen ? -SWIPE_DELETE_WIDTH : 0;
    translateX.set(
      reducedMotion
        ? withTiming(target, { duration: 120 })
        : withSpring(target, SPRING_SNAPPY),
    );
  }, [isOpen, reducedMotion, translateX]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!isBusy)
        .activeOffsetX([-10, 10])
        .failOffsetY([-10, 10])
        .onStart(() => {
          startX.set(translateX.get());
          runOnJS(onSwipeStart)(itemId);
        })
        .onUpdate((e) => {
          const raw = startX.get() + e.translationX;
          if (raw >= 0) {
            translateX.set(0);
            return;
          }
          if (raw >= -SWIPE_DELETE_WIDTH) {
            translateX.set(raw);
            return;
          }
          // Soft rubber-band resistance past the delete button width
          const extra = Math.abs(raw + SWIPE_DELETE_WIDTH);
          translateX.set(Math.max(-SWIPE_MAX_OVERSHOOT, -SWIPE_DELETE_WIDTH - extra * 0.24));
        })
        .onEnd((e) => {
          const projected = translateX.get() + e.velocityX * 0.08;
          const shouldOpen = projected < -SWIPE_DELETE_WIDTH * 0.42;
          const target = shouldOpen ? -SWIPE_DELETE_WIDTH : 0;
          translateX.set(
            reducedMotion
              ? withTiming(target, { duration: 120 })
              : withSpring(target, { ...SPRING_SNAPPY, velocity: e.velocityX }),
          );
          runOnJS(onOpenChange)(itemId, shouldOpen);
        }),
    [isBusy, itemId, onOpenChange, onSwipeStart, reducedMotion, startX, translateX],
  );

  const cardAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.get() }],
  }));

  // Fade red underlay from 0 when closed so rounded corners never show red edge bleed
  const underlayAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateX.get(), [-8, 0], [1, 0], Extrapolation.CLAMP),
  }));

  const actionContentAnimatedStyle = useAnimatedStyle(() => {
    const progress = -translateX.get() / SWIPE_DELETE_WIDTH;
    return {
      opacity: interpolate(progress, [0.12, 0.75], [0.2, 1], Extrapolation.CLAMP),
      transform: [
        { translateX: interpolate(progress, [0, 1], [14, 0], Extrapolation.CLAMP) },
        { scale: interpolate(progress, [0, 0.9, 1.3], [0.76, 1, 1.08], Extrapolation.CLAMP) },
      ],
    };
  });

  return (
    <Animated.View
      layout={reducedMotion ? undefined : LinearTransition.springify().damping(20).stiffness(260)}
      exiting={reducedMotion ? undefined : SlideOutLeft.duration(220)}
      style={st.swipeShadowWrap}
    >
      <View style={st.swipeClipWrap}>
        {/* Revealed red Delete action behind the card */}
        <Animated.View style={[st.swipeDeleteUnderlay, underlayAnimatedStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Xóa ${itemName} khỏi túi đồ`}
            disabled={isBusy}
            onPress={onDelete}
            style={({ pressed }) => [
              st.swipeDeleteBtn,
              pressed && st.swipeDeleteBtnPressed,
            ]}
          >
            <Animated.View style={[st.swipeDeleteContent, actionContentAnimatedStyle]}>
              {isBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="trash-outline" size={20} color="#FFFFFF" />
                  <Text style={st.swipeDeleteLabel}>Xóa</Text>
                </>
              )}
            </Animated.View>
          </Pressable>
        </Animated.View>

        {/* Foreground swipeable card (opaque surface prevents red bleed on dimmed unchecked/OOS items) */}
        <GestureDetector gesture={panGesture}>
          <Animated.View style={[st.swipeCardSurface, cardAnimatedStyle]}>
            {children}
            {isOpen && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Đóng thao tác xóa"
                onPress={() => onOpenChange(itemId, false)}
                style={StyleSheet.absoluteFill}
              />
            )}
          </Animated.View>
        </GestureDetector>
      </View>
    </Animated.View>
  );
});

interface LocalCartItem {
  variantId: string;
  name: string;
  colorName: string;
  size: string;
  unitPrice: number;
  quantity: number;
  stock: number;
  variantStatus?: string;
  productStatus?: string;
  unavailable: boolean;
  image: any;
}

interface DiscountDetailItem {
  code: string;
  label: string;
  kind: "COMBO_VTON" | "VOUCHER" | "SHIPPING" | string;
  amount: number;
}

interface QuoteResponse {
  subtotal: number;
  comboDiscount: number;
  comboVariantIds?: string[];
  comboSessionId?: string | null;
  voucherDiscount: number;
  voucherCode?: string | null;
  voucherName?: string | null;
  voucherType?: string | null;
  discount: number;
  shippingFee: number;
  shippingFreeReason?: string | null;
  total: number;
  discountDetails?: DiscountDetailItem[];
  voucherWarning?: string | null;
}

function normalizeVn(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
}

export default function CartScreen() {
  const { user } = useSession();
  const state = useResource<Row[]>(user ? "/cart" : null);
  const ordersState = useResource<Row[]>(user ? "/orders" : null);
  const promotionsState = useResource<Row[]>("/promotions?channel=ONLINE");
  const userOrders = ordersState.data || [];
  const availablePromos = promotionsState.data || [];
  const params = useLocalSearchParams<{ voucher?: string }>();

  const [localCart, setLocalCart] = useState<LocalCartItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const knownIdsRef = useRef<Set<string>>(new Set());

  const [voucherCode, setVoucherCode] = useState("");
  const [voucherDraft, setVoucherDraft] = useState("");
  const [voucherApplied, setVoucherApplied] = useState(false);
  const [voucherSheetOpen, setVoucherSheetOpen] = useState(false);
  const [discountExpanded, setDiscountExpanded] = useState(true);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [quoting, setQuoting] = useState(false);

  const [paymentMethod, setPaymentMethod] = useState<"COD" | "VIETQR">("COD");
  const [toast, setToast] = useState<{ message: string; tone: "success" | "info" | "warning" | "error" }>({
    message: "",
    tone: "success",
  });
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const qtyDraftsRef = useRef<Record<string, string>>({});
  const [focusedQtyId, setFocusedQtyId] = useState<string | null>(null);

  const handleSwipeStart = useCallback((id: string) => {
    setOpenSwipeId((curr) => (curr && curr !== id ? null : curr));
  }, []);

  const handleSwipeOpenChange = useCallback((id: string, open: boolean) => {
    setOpenSwipeId((curr) => (open ? id : curr === id ? null : curr));
  }, []);

  const showToast = useCallback(
    (message: string, tone: "success" | "info" | "warning" | "error" = "success", duration = 2200) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast({ message, tone });
      toastTimerRef.current = setTimeout(() => {
        setToast((prev) => ({ ...prev, message: "" }));
      }, duration);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Sync voucher from router params if explicitly passed
  useEffect(() => {
    if (params.voucher !== undefined) {
      const code = params.voucher.trim().toUpperCase();
      if (code) {
        setVoucherCode(code);
        setVoucherDraft(code);
        setVoucherApplied(true);
      } else {
        setVoucherApplied(false);
        setVoucherCode("");
        setVoucherDraft("");
      }
    }
  }, [params.voucher]);

  // If selected voucher is already used/in-use in user orders, disable it
  useEffect(() => {
    if (userOrders.length > 0 && voucherApplied && voucherCode) {
      const usage = isVoucherInUseOrUsed(voucherCode, userOrders);
      if (usage.inUse) {
        setVoucherApplied(false);
        setVoucherCode("");
      }
    }
  }, [userOrders, voucherApplied, voucherCode]);

  const { reloadIfStale: reloadCartIfStale } = state;
  const { reloadIfStale: reloadOrdersIfStale } = ordersState;
  const { reloadIfStale: reloadPromosIfStale } = promotionsState;

  useFocusEffect(
    useCallback(() => {
      reloadCartIfStale(15000);
      reloadOrdersIfStale(15000);
      reloadPromosIfStale(30000);
    }, [reloadCartIfStale, reloadOrdersIfStale, reloadPromosIfStale])
  );

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    promotionsState.reload();
    if (user) {
      state.reload();
      ordersState.reload();
    } else {
      setTimeout(() => setRefreshing(false), 500);
    }
  }, [user, state.reload, ordersState.reload, promotionsState.reload]);

  useEffect(() => {
    if (!state.loading) {
      setRefreshing(false);
    }
  }, [state.loading]);

  const rawCart = user ? state.data || [] : localCart;
  const cartItems: LocalCartItem[] = useMemo(
    () =>
      rawCart.map((r: any) => {
        const variantStatus = r.variantStatus ? String(r.variantStatus) : undefined;
        const productStatus = r.productStatus ? String(r.productStatus) : undefined;
        const unavailable =
          Boolean(r.unavailable) ||
          (Boolean(variantStatus) && variantStatus !== "DANG_BAN") ||
          (Boolean(productStatus) && productStatus !== "DANG_KINH_DOANH");
        return {
          variantId: String(r.variantId),
          name: String(r.productName || r.name || r.productId || "Sản phẩm YoFaSo"),
          colorName: String(r.colorName || "Tiêu chuẩn"),
          size: String(r.size || "M"),
          unitPrice: Number(r.unitPrice || 0),
          quantity: Number(r.quantity || 1),
          stock: r.stock !== undefined && r.stock !== null ? Number(r.stock) : 99,
          variantStatus,
          productStatus,
          unavailable,
          image: r.coverUrl ? publicUrl(r.coverUrl) : r.image ?? null,
        };
      }),
    [rawCart]
  );

  // Sync checkbox selection: auto-select newly appeared in-stock items & remove deleted/out-of-stock ones
  useEffect(() => {
    const inStockIds = new Set(
      cartItems.filter((i) => i.stock > 0 && !i.unavailable).map((i) => i.variantId),
    );
    setSelectedIds((prev) => {
      const kept = prev.filter((id) => inStockIds.has(id));
      const newlyAdded: string[] = [];
      for (const item of cartItems) {
        if (!knownIdsRef.current.has(item.variantId)) {
          knownIdsRef.current.add(item.variantId);
          if (item.stock > 0 && !item.unavailable && !kept.includes(item.variantId)) {
            newlyAdded.push(item.variantId);
          }
        }
      }
      // Cleanup deleted ids from knownIdsRef
      for (const known of Array.from(knownIdsRef.current)) {
        if (!cartItems.some((c) => c.variantId === known)) {
          knownIdsRef.current.delete(known);
        }
      }
      return newlyAdded.length > 0 || kept.length !== prev.length ? [...kept, ...newlyAdded] : prev;
    });
  }, [cartItems]);

  const inStockItems = useMemo(
    () => cartItems.filter((i) => i.stock > 0 && !i.unavailable),
    [cartItems],
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedItems = useMemo(
    () => cartItems.filter((i) => selectedSet.has(i.variantId) && i.stock > 0 && !i.unavailable),
    [cartItems, selectedSet]
  );
  const hasSelectedStockIssue = useMemo(
    () =>
      selectedItems.some((i) => {
        const maxQty = Math.min(MAX_CART_QTY, Math.max(0, i.stock));
        return i.unavailable || maxQty <= 0 || i.quantity > maxQty;
      }),
    [selectedItems],
  );
  const allSelected = inStockItems.length > 0 && selectedItems.length === inStockItems.length;

  const toggleItem = (variantId: string, outOfStock: boolean) => {
    if (outOfStock) return;
    setSelectedIds((prev) =>
      prev.includes(variantId) ? prev.filter((id) => id !== variantId) : [...prev, variantId]
    );
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(inStockItems.map((i) => i.variantId));
    }
  };

  const isInitialLoading = Boolean(user && state.loading && !state.data);

  // Real server quote for selected items (Combo VTON -5% + Voucher on remaining + unified shipping)
  const quoteSignature = useMemo(
    () =>
      JSON.stringify({
        items: selectedItems.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
        voucher: voucherApplied ? voucherCode : "",
      }),
    [selectedItems, voucherApplied, voucherCode]
  );

  useEffect(() => {
    if (selectedItems.length === 0) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setQuoting(true);
      try {
        const res = await api<QuoteResponse>("/promotions/quote", "POST", {
          items: selectedItems.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
          ...(voucherApplied && voucherCode ? { voucher: voucherCode } : {}),
        });
        if (!cancelled) setQuote(res);
      } catch {
        if (!cancelled) setQuote(null);
      } finally {
        if (!cancelled) setQuoting(false);
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [quoteSignature, selectedItems.length, voucherApplied, voucherCode]);

  const localSubtotal = selectedItems.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0);
  const subtotal = quote ? Number(quote.subtotal ?? localSubtotal) : localSubtotal;
  const comboDiscount = quote ? Number(quote.comboDiscount ?? 0) : 0;
  const voucherDiscount = quote ? Number(quote.voucherDiscount ?? 0) : 0;
  const discount = quote ? Number(quote.discount ?? comboDiscount + voucherDiscount) : 0;
  const shippingFee = quote
    ? Number(quote.shippingFee ?? 0)
    : localSubtotal === 0 || localSubtotal >= 1000000
    ? 0
    : 30000;
  const total = quote
    ? Number(quote.total ?? Math.max(0, subtotal - discount + shippingFee))
    : Math.max(0, subtotal - discount + shippingFee);
  const comboVariantSet = useMemo(() => new Set(quote?.comboVariantIds || []), [quote?.comboVariantIds]);
  const discountDetails = quote?.discountDetails || [];

  const updateQuantity = async (item: LocalCartItem, requestedQty: number) => {
    const { variantId } = item;
    if (busyIds[variantId]) return;
    const maxQty = Math.min(MAX_CART_QTY, Math.max(0, item.stock));

    if (requestedQty < 1) {
      setBusyIds((prev) => ({ ...prev, [variantId]: true }));
      try {
        if (user) {
          await api(`/cart/items/${encodeURIComponent(variantId)}`, "DELETE");
          state.reload();
        } else {
          setLocalCart((prev) => prev.filter((i) => i.variantId !== variantId));
        }
        setSelectedIds((prev) => prev.filter((id) => id !== variantId));
        setOpenSwipeId((curr) => (curr === variantId ? null : curr));
        showToast("Đã xóa sản phẩm khỏi túi đồ", "info", 1800);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : "Không thể xóa sản phẩm khỏi túi đồ.",
          "error",
        );
        if (user) state.reload();
      } finally {
        setBusyIds((prev) => ({ ...prev, [variantId]: false }));
      }
      return;
    }

    if (item.unavailable || maxQty <= 0) {
      showToast("Sản phẩm hiện đã hết hàng hoặc ngừng kinh doanh.", "warning");
      return;
    }

    const clampedQty = Math.min(maxQty, requestedQty);
    if (requestedQty > maxQty) {
      showToast(`Chỉ còn tối đa ${maxQty} sản phẩm trong kho.`, "warning");
      if (item.quantity >= maxQty) return;
    }

    setBusyIds((prev) => ({ ...prev, [variantId]: true }));
    try {
      if (user) {
        await api<Row[]>("/cart/items", "PUT", { variantId, quantity: clampedQty });
        state.reload();
      } else {
        setLocalCart((prev) =>
          prev.map((i) => (i.variantId === variantId ? { ...i, quantity: clampedQty } : i)),
        );
      }
    } catch (err) {
      if (err instanceof ApiError && (err.code === "STOCK_INSUFFICIENT" || err.code === "PRODUCT_UNAVAILABLE")) {
        const avail = err.details?.availableStock;
        showToast(
          typeof avail === "number"
            ? avail <= 0
              ? "Sản phẩm vừa hết hàng trong kho."
              : `Tồn kho vừa thay đổi — chỉ còn ${avail} sản phẩm.`
            : err.message,
          "warning",
          2800,
        );
      } else {
        showToast(
          err instanceof Error ? err.message : "Không thể cập nhật số lượng.",
          "error",
        );
      }
      if (user) state.reload();
    } finally {
      setBusyIds((prev) => ({ ...prev, [variantId]: false }));
    }
  };

  const clearQtyDraft = useCallback((variantId: string) => {
    if (qtyDraftsRef.current[variantId] === undefined) return;
    delete qtyDraftsRef.current[variantId];
    setQtyDrafts((prev) => {
      if (prev[variantId] === undefined) return prev;
      const next = { ...prev };
      delete next[variantId];
      return next;
    });
    setFocusedQtyId((curr) => (curr === variantId ? null : curr));
  }, []);

  const handleQtyFocus = useCallback(
    (item: LocalCartItem) => {
      if (openSwipeId) setOpenSwipeId(null);
      const initial = String(item.quantity);
      qtyDraftsRef.current[item.variantId] = initial;
      setQtyDrafts((prev) => ({ ...prev, [item.variantId]: initial }));
      setFocusedQtyId(item.variantId);
    },
    [openSwipeId],
  );

  const handleQtyChange = useCallback((variantId: string, raw: string) => {
    const digitsOnly = raw.replace(/\D/g, "").slice(0, 4);
    qtyDraftsRef.current[variantId] = digitsOnly;
    setQtyDrafts((prev) => ({ ...prev, [variantId]: digitsOnly }));
  }, []);

  const commitQtyDraft = (item: LocalCartItem): boolean => {
    const raw = qtyDraftsRef.current[item.variantId];
    if (raw === undefined) return false;
    clearQtyDraft(item.variantId);

    const trimmed = raw.trim();
    if (!trimmed) return false;

    const parsed = parseInt(trimmed, 10);
    if (!Number.isFinite(parsed)) return false;

    if (parsed < 1) {
      showToast("Số lượng tối thiểu là 1 (nhấn − hoặc vuốt trái để xóa).", "info", 2400);
      return false;
    }

    if (parsed === item.quantity) return false;
    void updateQuantity(item, parsed);
    return true;
  };

  const handleStepQuantity = (item: LocalCartItem, nextQty: number) => {
    clearQtyDraft(item.variantId);
    Keyboard.dismiss();
    void updateQuantity(item, nextQty);
  };

  const handleCheckout = () => {
    const pendingVariantId = Object.keys(qtyDraftsRef.current)[0];
    if (pendingVariantId) {
      const pendingItem = cartItems.find((i) => i.variantId === pendingVariantId);
      Keyboard.dismiss();
      if (pendingItem && commitQtyDraft(pendingItem)) {
        return;
      }
    }
    if (selectedItems.length === 0) {
      showToast("Vui lòng chọn ít nhất 1 sản phẩm để thanh toán", "warning", 2000);
      return;
    }
    if (hasSelectedStockIssue) {
      showToast("Có sản phẩm vượt tồn kho hiện tại. Vui lòng điều chỉnh số lượng trước khi đặt hàng.", "warning", 2600);
      return;
    }
    const validVoucher = voucherApplied && voucherCode && !quote?.voucherWarning ? voucherCode : undefined;
    router.push({
      pathname: "/checkout",
      params: {
        paymentMethod,
        voucher: validVoucher,
        selectedVariantIds: selectedItems.map((i) => i.variantId).join(","),
      },
    });
  };

  return (
    <View style={st.container}>
      <Stack.Screen
        options={{
          title: "Túi đồ của bạn",
          headerTitleStyle: { fontFamily: "Editorial", fontSize: 20 },
          headerTintColor: Colors.primary,
          headerStyle: { backgroundColor: Colors.canvas },
        }}
      />

      {isInitialLoading ? (
        <View style={{ padding: 18 }}>
          <ListCardSkeleton variant="rows" count={3} />
        </View>
      ) : cartItems.length === 0 ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ flexGrow: 1 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={Colors.champagneDeep}
              colors={[Colors.champagneDeep]}
            />
          }
        >
          <EmptyState
            title="Túi đồ của bạn đang trống"
            body="Khám phá các thiết kế thời trang chuẩn phom VTON và ướm thử trên cơ thể bạn ngay hôm nay."
            cta="Khám phá bộ sưu tập"
            onCta={() => router.replace("/(shop)")}
            icon={<Ionicons name="bag-handle-outline" size={38} color={Colors.champagneDeep} />}
          />
        </ScrollView>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={Platform.OS === "ios" ? 88 : 0}
        >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={st.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onScrollBeginDrag={() => {
            if (openSwipeId) setOpenSwipeId(null);
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={Colors.champagneDeep}
              colors={[Colors.champagneDeep]}
            />
          }
        >
          {/* Select All Header Bar */}
          <View style={st.selectAllBar}>
            <Pressable
              onPress={toggleAll}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: allSelected }}
              style={st.selectAllLeft}
            >
              <View style={[st.checkboxBox, allSelected && st.checkboxBoxChecked]}>
                {allSelected && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
              </View>
              <Text style={st.selectAllLabel}>
                Chọn tất cả ({selectedItems.length}/{inStockItems.length} sản phẩm)
              </Text>
            </Pressable>
            <View style={st.swipeHintPill}>
              <Ionicons name="arrow-back" size={11} color={Colors.textMuted} />
              <Text style={st.swipeHintText}>Vuốt trái xóa</Text>
            </View>
          </View>

          {/* Cart Items List */}
          <View style={st.itemsList}>
            {cartItems.map((item) => {
              const maxQty = Math.min(MAX_CART_QTY, Math.max(0, item.stock));
              const outOfStock = item.stock <= 0 || item.unavailable;
              const exceedsStock = !outOfStock && item.quantity > maxQty;
              const atMaxStock = !outOfStock && item.quantity >= maxQty;
              const isBusy = Boolean(busyIds[item.variantId]);
              const plusDisabled = atMaxStock || outOfStock || isBusy;
              const checked = !outOfStock && selectedSet.has(item.variantId);
              const isComboItem = comboVariantSet.has(item.variantId);
              const nextMinusQty = item.quantity > maxQty ? maxQty : item.quantity - 1;
              const qtyValue = qtyDrafts[item.variantId] ?? String(item.quantity);
              const isQtyFocused = focusedQtyId === item.variantId;
              return (
              <SwipeableCartRow
                key={item.variantId}
                itemId={item.variantId}
                itemName={item.name}
                isOpen={openSwipeId === item.variantId}
                isBusy={isBusy}
                onSwipeStart={handleSwipeStart}
                onOpenChange={handleSwipeOpenChange}
                onDelete={() => void updateQuantity(item, 0)}
              >
              <View
                style={[
                  st.itemCard,
                  !checked && !outOfStock && { opacity: 0.72 },
                  outOfStock && { opacity: 0.55 },
                  exceedsStock && { borderColor: Colors.statusWarning },
                ]}
              >
                <Pressable
                  onPress={() => toggleItem(item.variantId, outOfStock)}
                  disabled={outOfStock}
                  hitSlop={8}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked, disabled: outOfStock }}
                  style={st.itemCheckboxHit}
                >
                  <View
                    style={[
                      st.checkboxBox,
                      checked && st.checkboxBoxChecked,
                      outOfStock && st.checkboxBoxDisabled,
                    ]}
                  >
                    {checked && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
                  </View>
                </Pressable>
                <SmartImage
                  source={item.image}
                  style={st.itemImage}
                  contentFit="cover"
                  borderRadius={Radii.md}
                  iconSize={22}
                />
                <View style={st.itemInfo}>
                  <Text numberOfLines={2} style={st.itemName}>
                    {item.name}
                  </Text>
                  <View style={st.itemPillsRow}>
                    <View style={st.itemPill}>
                      <Text style={st.itemPillText}>{item.colorName}</Text>
                    </View>
                    <View style={st.itemPill}>
                      <Text style={st.itemPillText}>Size {item.size}</Text>
                    </View>
                    {isComboItem && (
                      <View style={st.comboBadgePill}>
                        <Ionicons name="sparkles" size={10} color={Colors.champagneDeep} />
                        <Text style={st.comboBadgeText}>Combo VTON -5%</Text>
                      </View>
                    )}
                    {outOfStock && (
                      <View style={st.outOfStockPill}>
                        <Text style={st.outOfStockText}>
                          {item.unavailable && item.stock > 0 ? "Ngừng bán" : "Hết hàng"}
                        </Text>
                      </View>
                    )}
                    {exceedsStock && (
                      <View style={st.exceedsStockPill}>
                        <Text style={st.exceedsStockText}>Chỉ còn {item.stock} sản phẩm</Text>
                      </View>
                    )}
                  </View>
                  <View style={st.itemBottomRow}>
                    <Text numberOfLines={1} style={st.itemPrice}>
                      {formatVND(item.unitPrice)}
                    </Text>
                    {/* Stepper with direct keyboard quantity input */}
                    <View
                      style={[
                        st.stepperContainer,
                        isQtyFocused && st.stepperContainerFocused,
                      ]}
                    >
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Giảm số lượng"
                        accessibilityState={{ disabled: isBusy }}
                        disabled={isBusy}
                        hitSlop={6}
                        onPress={() => handleStepQuantity(item, nextMinusQty)}
                        style={[st.stepBtn, isBusy && { opacity: 0.35 }]}
                      >
                        <Ionicons
                          name="remove"
                          size={14}
                          color={isBusy ? Colors.textMuted : Colors.primary}
                        />
                      </Pressable>
                      <TextInput
                        value={qtyValue}
                        onFocus={() => handleQtyFocus(item)}
                        onChangeText={(text) => handleQtyChange(item.variantId, text)}
                        onBlur={() => commitQtyDraft(item)}
                        onSubmitEditing={() => commitQtyDraft(item)}
                        editable={!outOfStock && !isBusy}
                        keyboardType={Platform.OS === "web" ? "numeric" : "number-pad"}
                        inputMode="numeric"
                        returnKeyType="done"
                        selectTextOnFocus
                        maxLength={4}
                        inputAccessoryViewID={
                          Platform.OS === "ios" ? QTY_KEYBOARD_ACCESSORY_ID : undefined
                        }
                        accessibilityLabel={`Số lượng ${item.name}`}
                        accessibilityHint={`Nhập số lượng từ 1 đến ${maxQty}`}
                        style={[
                          st.stepQtyInput,
                          isQtyFocused && st.stepQtyInputFocused,
                          (outOfStock || isBusy) && { opacity: 0.45 },
                        ]}
                      />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Tăng số lượng"
                        accessibilityState={{ disabled: plusDisabled }}
                        disabled={plusDisabled}
                        hitSlop={6}
                        onPress={() => handleStepQuantity(item, item.quantity + 1)}
                        style={[st.stepBtn, plusDisabled && { opacity: 0.35 }]}
                      >
                        <Ionicons
                          name="add"
                          size={14}
                          color={plusDisabled ? Colors.textMuted : Colors.primary}
                        />
                      </Pressable>
                    </View>
                  </View>
                  {exceedsStock ? (
                    <View style={st.stockHintRow}>
                      <Text style={st.stockWarnText}>
                        Vượt tồn kho ({item.quantity}/{maxQty})
                      </Text>
                      <Pressable
                        disabled={isBusy}
                        onPress={() => void updateQuantity(item, maxQty)}
                        style={st.adjustQtyBtn}
                      >
                        <Text style={st.adjustQtyBtnText}>Chỉnh về {maxQty}</Text>
                      </Pressable>
                    </View>
                  ) : atMaxStock ? (
                    <Text style={st.stockMaxText}>Đã đạt tối đa tồn kho ({maxQty})</Text>
                  ) : null}
                </View>
              </View>
              </SwipeableCartRow>
              );
            })}
          </View>

          {/* Voucher Card */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Chọn mã giảm giá"
            onPress={() => {
              setVoucherDraft(voucherCode);
              setVoucherSheetOpen(true);
            }}
            style={st.voucherCard}
          >
            <Ionicons name="ticket-outline" size={20} color={Colors.champagneDeep} />
            <View style={{ flex: 1 }}>
              <Text style={st.voucherTitle}>
                {voucherApplied && voucherCode ? (
                  <Text style={{ fontFamily: "Mono" }}>{voucherCode}</Text>
                ) : (
                  "Chọn hoặc nhập mã ưu đãi"
                )}
              </Text>
              <Text style={st.voucherSub}>
                {voucherApplied && voucherCode
                  ? quote?.voucherWarning
                    ? quote.voucherWarning
                    : quote?.voucherName || "Mã khuyến mãi đang áp dụng"
                  : "Nhấn để chọn mã giảm giá hoặc freeship từ hệ thống"}
              </Text>
            </View>
            {voucherApplied && voucherCode ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                {voucherDiscount > 0 && (
                  <Text style={st.voucherDiscountText}>−{formatVND(voucherDiscount)}</Text>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Hủy chọn voucher"
                  onPress={(e) => {
                    e.stopPropagation();
                    setVoucherApplied(false);
                    setVoucherCode("");
                    setVoucherDraft("");
                    showToast("Đã hủy chọn voucher", "info", 1800);
                  }}
                  hitSlop={8}
                  style={st.unselectVoucherBtn}
                >
                  <Ionicons name="close-circle" size={20} color={Colors.textMuted} />
                </Pressable>
              </View>
            ) : (
              <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
            )}
          </Pressable>

          {/* Price Calculation Summary with Collapsible Discount Breakdown */}
          <View style={st.summaryCard}>
            <View style={st.summaryRow}>
              <Text style={st.summaryLabel}>
                Tạm tính ({selectedItems.length} sản phẩm đã chọn)
              </Text>
              <Text style={st.summaryVal}>{formatVND(subtotal)}</Text>
            </View>

            <Pressable
              onPress={() => discountDetails.length > 0 && setDiscountExpanded((v) => !v)}
              style={st.summaryRow}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={st.summaryLabel}>Ưu đãi giảm giá</Text>
                {discountDetails.length > 0 && (
                  <View style={st.breakdownTogglePill}>
                    <Text style={st.breakdownToggleText}>
                      {discountDetails.length} ưu đãi
                    </Text>
                    <Ionicons
                      name={discountExpanded ? "chevron-up" : "chevron-down"}
                      size={12}
                      color={Colors.champagneDeep}
                    />
                  </View>
                )}
              </View>
              <Text style={[st.summaryVal, discount > 0 && { color: Colors.statusSuccess }]}>
                {discount > 0 ? `−${formatVND(discount)}` : "0 đ"}
              </Text>
            </Pressable>

            {discountExpanded && discountDetails.length > 0 && (
              <View style={st.discountDropdownBox}>
                {discountDetails.map((d, i) => (
                  <View key={`${d.code}-${i}`} style={st.discountDetailRow}>
                    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Ionicons
                        name={
                          d.kind === "COMBO_VTON"
                            ? "sparkles-outline"
                            : d.kind === "SHIPPING"
                            ? "bicycle-outline"
                            : "ticket-outline"
                        }
                        size={13}
                        color={Colors.champagneDeep}
                      />
                      <Text style={st.discountDetailLabel} numberOfLines={2}>
                        {d.label}
                      </Text>
                    </View>
                    <Text style={st.discountDetailAmt}>−{formatVND(Number(d.amount || 0))}</Text>
                  </View>
                ))}
                {comboDiscount > 0 && voucherDiscount > 0 && (
                  <Text style={st.stackingFootnote}>
                    Combo VTON -5% tính trước, Voucher tính trên phần còn lại sau combo.
                  </Text>
                )}
              </View>
            )}

            <View style={st.summaryRow}>
              <Text style={st.summaryLabel}>Phí vận chuyển</Text>
              <Text style={[st.summaryVal, shippingFee === 0 && subtotal > 0 && { color: Colors.statusSuccess }]}>
                {subtotal === 0 ? "0 đ" : shippingFee === 0 ? "Miễn phí" : formatVND(shippingFee)}
              </Text>
            </View>
            {!!quote?.shippingFreeReason && subtotal > 0 && shippingFee === 0 && (
              <Text style={st.shippingFreeNote}>{quote.shippingFreeReason}</Text>
            )}

            <View style={st.dividerHairline} />
            <View style={[st.summaryRow, { alignItems: "baseline", marginTop: 4 }]}>
              <Text style={st.totalLabel}>TỔNG THANH TOÁN</Text>
              <Text style={st.totalVal}>
                {quoting ? "..." : formatVND(total)}
              </Text>
            </View>
          </View>

          {/* Payment Method Selector */}
          <View style={st.paySection}>
            <Text style={st.paySectionTitle}>Phương thức thanh toán</Text>

            <Pressable
              onPress={() => setPaymentMethod("COD")}
              style={[
                st.payOptionCard,
                paymentMethod === "COD" && st.payOptionCardActive,
              ]}
            >
              <View
                style={[
                  st.payRadioCircle,
                  paymentMethod === "COD" && st.payRadioCircleActive,
                ]}
              >
                {paymentMethod === "COD" && <View style={st.payRadioInner} />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.payOptionTitle}>Thanh toán khi nhận hàng (COD)</Text>
                <Text style={st.payOptionSub}>Thanh toán tiền mặt cho Shipper khi nhận kiện hàng</Text>
              </View>
              <Ionicons name="cash-outline" size={20} color={Colors.textSecondary} />
            </Pressable>

            <Pressable
              onPress={() => setPaymentMethod("VIETQR")}
              style={[
                st.payOptionCard,
                paymentMethod === "VIETQR" && st.payOptionCardActive,
              ]}
            >
              <View
                style={[
                  st.payRadioCircle,
                  paymentMethod === "VIETQR" && st.payRadioCircleActive,
                ]}
              >
                {paymentMethod === "VIETQR" && <View style={st.payRadioInner} />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.payOptionTitle}>Quét mã VietQR (Xác nhận tự động)</Text>
                <Text style={st.payOptionSub}>Tạo mã QR Napas247 có sẵn số tiền và mã đơn</Text>
              </View>
              <Ionicons name="qr-code-outline" size={20} color={Colors.champagneDeep} />
            </Pressable>
          </View>
        </ScrollView>
        </KeyboardAvoidingView>
      )}

      {/* Floating Bottom Order Bar */}
      {cartItems.length > 0 && (
        <View style={st.bottomOrderDock}>
          <View style={{ flex: 1 }}>
            <Text style={st.dockSubLabel}>
              Đã chọn {selectedItems.length} món · Tổng cộng:
            </Text>
            <Text style={st.dockTotalAmount}>{formatVND(total)}</Text>
          </View>
          <ScalePressable
            accessibilityRole="button"
            accessibilityLabel="Tiến hành đặt hàng"
            disabled={selectedItems.length === 0 || hasSelectedStockIssue}
            onPress={handleCheckout}
            style={[
              st.orderProceedBtn,
              (selectedItems.length === 0 || hasSelectedStockIssue) && { opacity: 0.45 },
            ]}
          >
            <Text style={st.orderProceedText}>
              {selectedItems.length === 0
                ? "CHỌN SẢN PHẨM"
                : hasSelectedStockIssue
                ? "CHỈNH TỒN KHO"
                : paymentMethod === "COD"
                ? `ĐẶT HÀNG (${selectedItems.length})`
                : `VIETQR (${selectedItems.length})`}
            </Text>
            <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
          </ScalePressable>
        </View>
      )}

      {/* Voucher Drawer Sheet */}
      <Sheet
        visible={voucherSheetOpen}
        onClose={() => setVoucherSheetOpen(false)}
        title="Kho Voucher & Mã Khuyến Mãi"
      >
        <View style={{ gap: 14 }}>
          <View style={st.voucherInputRow}>
            <TextInput
              placeholder="Nhập mã ưu đãi (VD: YOFASO10, FREESHIP)"
              placeholderTextColor={Colors.textMuted}
              value={voucherDraft}
              onChangeText={setVoucherDraft}
              autoCapitalize="characters"
              style={st.voucherInput}
            />
            <Button
              title="Áp dụng"
              accent
              onPress={() => {
                const trimmed = voucherDraft.trim().toUpperCase();
                if (!trimmed) {
                  setVoucherApplied(false);
                  setVoucherCode("");
                  setVoucherSheetOpen(false);
                  showToast("Đã hủy chọn voucher", "info", 1800);
                  return;
                }
                const matchedPromo = availablePromos.find(
                  (p: any) => String(p.code || "").toUpperCase() === trimmed,
                );
                if (matchedPromo && matchedPromo.used === true) {
                  const usedRef = matchedPromo.usedOrderId ? ` trong đơn #${matchedPromo.usedOrderId}` : "";
                  showToast(
                    String(matchedPromo.ineligibleReason || `Mã ${trimmed} đã được sử dụng${usedRef}`),
                    "warning",
                    2500,
                  );
                  return;
                }
                const usage = isVoucherInUseOrUsed(trimmed, userOrders);
                if (usage.inUse) {
                  const msg = usage.isCompleted
                    ? `Mã ${trimmed} đã dùng trong đơn #${usage.orderId}`
                    : `Mã ${trimmed} đang áp dụng trong đơn #${usage.orderId}`;
                  showToast(msg, "warning", 2500);
                  return;
                }
                setVoucherCode(trimmed);
                setVoucherApplied(true);
                setVoucherSheetOpen(false);
                showToast(`Đã áp dụng mã ${trimmed}`, "success", 2000);
              }}
              style={{ minHeight: 46, paddingHorizontal: 16 }}
            />
          </View>

          {(() => {
            const needle = normalizeVn(voucherDraft);
            const filteredPromos = needle
              ? availablePromos.filter((p: any) =>
                  normalizeVn(`${String(p.code || "")} ${String(p.name || "")}`).includes(needle),
                )
              : availablePromos;
            return (
              <>
          <Text style={{ fontSize: 13, fontFamily: "JakartaSemiBold", color: Colors.primary }}>
            Mã khuyến mãi đang hiệu lực ({filteredPromos.length})
          </Text>

          {filteredPromos.length === 0 ? (
            <Text style={{ fontSize: 12, fontFamily: "Jakarta", color: Colors.textMuted }}>
              {needle
                ? `Không tìm thấy mã ưu đãi khớp "${voucherDraft.trim()}". Bạn vẫn có thể bấm Áp dụng nếu có mã riêng.`
                : "Hiện chưa có mã voucher khả dụng. Combo phối đồ AI VTON (-5%) vẫn tự động áp dụng khi chọn đủ cặp món đã thử!"}
            </Text>
          ) : (
            filteredPromos.map((p: any) => {
              const code = String(p.code || "");
              const isSelected = voucherApplied && voucherCode.toUpperCase() === code.toUpperCase();
              const usage = isVoucherInUseOrUsed(code, userOrders);
              const beUsed = p.used === true;
              const beUsedOrderId = p.usedOrderId ? String(p.usedOrderId) : usage.orderId;
              const minTotal = Number(p.minimumTotal || 0);
              const belowMin = minTotal > 0 && subtotal < minTotal;
              const beIneligible = p.eligible === false && !beUsed;
              const isUsedBlocked = beUsed || usage.inUse;
              const isBlocked = isUsedBlocked || beIneligible || belowMin;
              const blockReason = isUsedBlocked
                ? String(
                    p.ineligibleReason ||
                      (usage.isCompleted
                        ? `Mã ${code} đã dùng trong đơn #${beUsedOrderId || ""}`
                        : `Mã ${code} đang áp dụng trong đơn #${beUsedOrderId || ""}`),
                  )
                : beIneligible
                ? String(p.ineligibleReason || "Chưa đủ điều kiện áp dụng mã này")
                : `Cần đơn từ ${formatVND(minTotal)}`;
              const tag =
                p.type === "MIEN_PHI_VAN_CHUYEN"
                  ? "Freeship"
                  : p.type === "PHAN_TRAM"
                  ? `-${Number(p.value || 0)}%`
                  : `-${formatVND(Number(p.value || 0))}`;
              const minLabel =
                minTotal > 0
                  ? ` · Đơn từ ${formatVND(minTotal)}`
                  : "";

              return (
                <Pressable
                  key={code}
                  onPress={() => {
                    if (isBlocked) {
                      showToast(blockReason, "warning", 2400);
                      return;
                    }
                    if (isSelected) {
                      setVoucherApplied(false);
                      setVoucherCode("");
                      setVoucherDraft("");
                      setVoucherSheetOpen(false);
                      showToast("Đã hủy chọn mã voucher", "info", 1800);
                    } else {
                      setVoucherCode(code);
                      setVoucherDraft(code);
                      setVoucherApplied(true);
                      setVoucherSheetOpen(false);
                      showToast(`Đã áp dụng mã ${code}`, "success", 2000);
                    }
                  }}
                  style={[
                    st.availableVoucherItem,
                    isSelected && st.availableVoucherItemActive,
                    isBlocked && st.availableVoucherItemBlocked,
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text style={[st.availCodeText, isBlocked && { color: Colors.textMuted }]}>
                        {code}
                      </Text>
                      <View style={st.availTagPill}>
                        <Text style={st.availTagText}>{tag}</Text>
                      </View>
                    </View>
                    <Text style={[st.availDescText, isBlocked && { color: Colors.textMuted }]}>
                      {String(p.name || code)}
                      {minLabel}
                    </Text>
                    {isBlocked && !isUsedBlocked && (
                      <Text style={{ fontSize: 10.5, color: Colors.champagneDeep, fontFamily: "Jakarta", marginTop: 2 }}>
                        {blockReason}
                      </Text>
                    )}
                  </View>

                  {isUsedBlocked ? (
                    <View style={{ alignItems: "flex-end", gap: 2 }}>
                      <Text style={[st.useVoucherBtnText, { color: Colors.textMuted }]}>
                        {usage.isCompleted || beUsed ? "Đã dùng" : "Đang xử lý"}
                      </Text>
                      {!!beUsedOrderId && (
                        <Text style={{ fontSize: 10, color: Colors.textMuted, fontFamily: "Jakarta" }}>
                          Đơn #{beUsedOrderId}
                        </Text>
                      )}
                    </View>
                  ) : isBlocked ? (
                    <Text style={[st.useVoucherBtnText, { color: Colors.textMuted }]}>Chưa đủ ĐK</Text>
                  ) : isSelected ? (
                    <View style={{ alignItems: "flex-end", gap: 2 }}>
                      <Text style={[st.useVoucherBtnText, { color: Colors.champagneDeep }]}>
                        Đang chọn ✓
                      </Text>
                      <Text style={{ fontSize: 10, color: Colors.textMuted, fontFamily: "Jakarta" }}>
                        Chạm để hủy
                      </Text>
                    </View>
                  ) : (
                    <Text style={st.useVoucherBtnText}>Dùng ngay</Text>
                  )}
                </Pressable>
              );
            })
          )}
              </>
            );
          })()}
        </View>
      </Sheet>

      {/* iOS numeric keypad "Xong" accessory bar */}
      {Platform.OS === "ios" && (
        <InputAccessoryView nativeID={QTY_KEYBOARD_ACCESSORY_ID}>
          <View style={st.keyboardAccessoryBar}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Hoàn tất nhập số lượng"
              onPress={() => Keyboard.dismiss()}
              hitSlop={8}
              style={st.keyboardAccessoryBtn}
            >
              <Text style={st.keyboardAccessoryBtnText}>Xong</Text>
            </Pressable>
          </View>
        </InputAccessoryView>
      )}

      {/* Toast Feedback */}
      <AnimatedToast message={toast.message} tone={toast.tone} offset={96} />
    </View>
  );
}

const st = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 110,
    gap: 16,
  },
  tipText: {
    fontSize: 11.5,
    fontFamily: "Jakarta",
    color: Colors.textMuted,
  },
  selectAllBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.surface,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  selectAllLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  selectAllLabel: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  swipeHintPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  swipeHintText: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: Colors.textMuted,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.borderHairline,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxBoxChecked: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  checkboxBoxDisabled: {
    backgroundColor: Colors.surfaceMuted,
    borderColor: Colors.borderHairline,
  },
  itemCheckboxHit: {
    alignSelf: "center",
    paddingRight: 2,
  },
  itemsList: {
    gap: 12,
  },
  swipeShadowWrap: {
    borderRadius: Radii.lg,
    ...Shadows.dock,
  },
  swipeClipWrap: {
    borderRadius: Radii.lg,
    overflow: "hidden",
    backgroundColor: Colors.surface,
  },
  swipeDeleteUnderlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.statusDanger,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  swipeDeleteBtn: {
    width: SWIPE_DELETE_WIDTH,
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  swipeDeleteBtnPressed: {
    backgroundColor: "#B91C1C",
  },
  swipeDeleteContent: {
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  swipeDeleteLabel: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
    letterSpacing: 0.2,
  },
  swipeCardSurface: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.lg,
  },
  itemCard: {
    flexDirection: "row",
    backgroundColor: Colors.surface,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 12,
    gap: 10,
  },
  itemImage: {
    width: 78,
    height: 96,
    borderRadius: Radii.md,
    backgroundColor: Colors.surfaceMuted,
  },
  itemInfo: {
    flex: 1,
    justifyContent: "space-between",
  },
  itemName: {
    fontSize: 13.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
    lineHeight: 18,
  },
  itemPillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginVertical: 4,
  },
  itemPill: {
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radii.sm,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
  },
  itemPillText: {
    fontSize: 10.5,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
  },
  comboBadgePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: Colors.champagneSubtle,
    borderWidth: 1,
    borderColor: Colors.champagne,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radii.sm,
  },
  comboBadgeText: {
    fontSize: 10,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  outOfStockPill: {
    backgroundColor: Colors.statusDangerSubtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radii.sm,
  },
  outOfStockText: {
    fontSize: 10,
    fontFamily: "JakartaSemiBold",
    color: Colors.statusDanger,
  },
  exceedsStockPill: {
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#F59E0B",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radii.sm,
  },
  exceedsStockText: {
    fontSize: 10,
    fontFamily: "JakartaSemiBold",
    color: "#B45309",
  },
  stockHintRow: {
    marginTop: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  stockWarnText: {
    fontSize: 11,
    fontFamily: "JakartaSemiBold",
    color: "#B45309",
  },
  adjustQtyBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.sm,
    backgroundColor: Colors.champagneSubtle,
    borderWidth: 1,
    borderColor: Colors.champagne,
  },
  adjustQtyBtnText: {
    fontSize: 10.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  stockMaxText: {
    marginTop: 4,
    fontSize: 10.5,
    fontFamily: "Jakarta",
    color: Colors.textMuted,
  },
  itemBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  itemPrice: {
    flexShrink: 1,
    fontSize: 14,
    fontFamily: "Mono",
    color: Colors.primary,
  },
  stepperContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    borderRadius: Radii.full,
    backgroundColor: Colors.surface,
    paddingHorizontal: 3,
    paddingVertical: 2,
  },
  stepperContainerFocused: {
    borderColor: Colors.champagneDeep,
  },
  stepBtn: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  stepQtyInput: {
    minWidth: 38,
    maxWidth: 56,
    height: 26,
    fontSize: 13,
    fontFamily: "Mono",
    color: Colors.primary,
    textAlign: "center",
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radii.sm,
    paddingHorizontal: 4,
    paddingVertical: 0,
    includeFontPadding: false,
  },
  stepQtyInputFocused: {
    backgroundColor: Colors.champagneSubtle,
  },
  keyboardAccessoryBar: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.borderHairline,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  keyboardAccessoryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  keyboardAccessoryBtnText: {
    fontSize: 14,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  voucherCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.champagneSubtle,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.champagne,
    borderRadius: Radii.lg,
    padding: 14,
  },
  voucherTitle: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  voucherSub: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  voucherDiscountText: {
    fontSize: 13,
    fontFamily: "Mono",
    color: Colors.statusSuccess,
  },
  breakdownTogglePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radii.full,
    backgroundColor: Colors.champagneSubtle,
  },
  breakdownToggleText: {
    fontSize: 10.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  discountDropdownBox: {
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 10,
    gap: 6,
  },
  discountDetailRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  discountDetailLabel: {
    flex: 1,
    fontSize: 11.5,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
  },
  discountDetailAmt: {
    fontSize: 12,
    fontFamily: "Mono",
    color: Colors.statusSuccess,
  },
  stackingFootnote: {
    fontSize: 10.5,
    fontFamily: "Jakarta",
    color: Colors.textMuted,
    marginTop: 2,
  },
  shippingFreeNote: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: Colors.statusSuccess,
    textAlign: "right",
    marginTop: -4,
  },
  summaryCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 16,
    gap: 10,
    ...Shadows.dock,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  summaryLabel: {
    fontSize: 13,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
  },
  summaryVal: {
    fontSize: 13,
    fontFamily: "Mono",
    color: Colors.primary,
  },
  dividerHairline: {
    height: 1,
    backgroundColor: Colors.borderHairline,
    marginVertical: 4,
  },
  totalLabel: {
    fontSize: 12.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
    letterSpacing: 0.5,
  },
  totalVal: {
    fontSize: 20,
    fontFamily: "Mono",
    color: Colors.statusSuccess,
  },
  paySection: {
    gap: 10,
    marginTop: 4,
  },
  paySectionTitle: {
    fontSize: 14,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  payOptionCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    borderRadius: Radii.lg,
    padding: 14,
  },
  payOptionCardActive: {
    borderColor: Colors.primary,
    borderWidth: 1.5,
  },
  payRadioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Colors.borderHairline,
    alignItems: "center",
    justifyContent: "center",
  },
  payRadioCircleActive: {
    borderColor: Colors.primary,
  },
  payRadioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.primary,
  },
  payOptionTitle: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  payOptionSub: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  bottomOrderDock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    borderTopWidth: 1,
    borderTopColor: Colors.borderHairline,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === "ios" ? 28 : 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    ...Shadows.sheet,
  },
  dockSubLabel: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: Colors.textMuted,
  },
  dockTotalAmount: {
    fontSize: 18,
    fontFamily: "Mono",
    color: Colors.statusSuccess,
  },
  orderProceedBtn: {
    flex: 1.4,
    height: 52,
    borderRadius: Radii.lg,
    backgroundColor: Colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    ...Shadows.glow,
  },
  orderProceedText: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
    letterSpacing: 0.5,
  },
  voucherInputRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  voucherInput: {
    flex: 1,
    height: 46,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    borderRadius: Radii.md,
    paddingHorizontal: 12,
    fontSize: 13,
    fontFamily: "Mono",
  },
  availableVoucherItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    borderRadius: Radii.md,
    backgroundColor: Colors.surfaceMuted,
  },
  availableVoucherItemActive: {
    borderColor: Colors.champagneDeep,
    backgroundColor: "#FDF8F3",
  },
  availableVoucherItemBlocked: {
    opacity: 0.6,
    backgroundColor: "#F1F5F9",
  },
  unselectVoucherBtn: {
    padding: 4,
    justifyContent: "center",
    alignItems: "center",
  },
  availCodeText: {
    fontSize: 13,
    fontFamily: "Mono",
    color: Colors.primary,
  },
  availTagPill: {
    backgroundColor: Colors.champagneSubtle,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Radii.sm,
  },
  availTagText: {
    fontSize: 9.5,
    fontFamily: "Mono",
    color: Colors.champagneDeep,
  },
  availDescText: {
    fontSize: 11.5,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  useVoucherBtnText: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  toastPopup: {
    position: "absolute",
    top: 50,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    ...Shadows.toast,
  },
  toastPopupText: {
    fontSize: 12.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
});
