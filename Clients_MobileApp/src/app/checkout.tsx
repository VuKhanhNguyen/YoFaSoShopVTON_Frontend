import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Clipboard,
  Image,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import QRCode from "react-native-qrcode-svg";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { api, publicUrl, requestKey } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useResource } from "@/hooks/use-resource";
import { money, type Row, type User } from "@/lib/models";
import { Colors, Radii, Shadows } from "@/constants/theme";
import { formatVND } from "@/lib/catalog-data";
import { Button, Notice, Sheet } from "@/components/shop/ui";
import { ListCardSkeleton, SmartImage } from "@/components/shop/Skeleton";

export default function CheckoutScreen() {
  const { user, setUser } = useSession();
  const cart = useResource<Row[]>("/cart");
  const addresses = useResource<Row[]>("/me/addresses");

  const params = useLocalSearchParams<{
    paymentMethod?: string;
    voucher?: string;
    selectedVariantIds?: string;
  }>();
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(false);
  const [requestedPoints, setRequestedPoints] = useState<number>(0); // 0 = auto max multiple of 10
  const [quote, setQuote] = useState<{
    subtotal: number;
    comboDiscount: number;
    comboSessionId?: string | null;
    voucherDiscount: number;
    pointsDiscount?: number;
    availablePoints?: number;
    maxRedeemablePoints?: number;
    redeemedPoints?: number;
    vietQrAllowed?: boolean;
    discount: number;
    shippingFee: number;
    shippingZone?: string | null;
    shippingZoneLabel?: string | null;
    shippingFreeReason?: string | null;
    total: number;
    discountDetails?: Array<{ code: string; label: string; kind: string; amount: number }>;
  } | null>(null);
  const [discountExpanded, setDiscountExpanded] = useState(true);
  const [quickPhone, setQuickPhone] = useState("");
  const [showPhoneInput, setShowPhoneInput] = useState(false);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneMsg, setPhoneMsg] = useState("");
  const [phoneErr, setPhoneErr] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"COD" | "VIETQR">(
    params.paymentMethod === "VIETQR" ? "VIETQR" : "COD"
  );
  const [vietQrModalVisible, setVietQrModalVisible] = useState(false);
  const [createdOrderId, setCreatedOrderId] = useState<string>("");
  const [createdOrderTotal, setCreatedOrderTotal] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [downloadingQr, setDownloadingQr] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState("");

  const isFirstMountRef = useRef(true);
  const prevListRef = useRef<Row[]>([]);

  const userId = user?.userId;
  const refreshMe = useCallback(() => {
    if (!userId) return;
    void api<User>("/me", "GET")
      .then((fresh) => {
        if (fresh?.userId) setUser(fresh);
      })
      .catch(() => {});
  }, [userId, setUser]);

  // Refresh /me ngay khi mở Checkout để số dư điểm thưởng luôn chính xác
  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  // Auto-reload addresses, cart & /me whenever returning to Checkout
  useFocusEffect(
    useCallback(() => {
      if (isFirstMountRef.current) {
        isFirstMountRef.current = false;
        return;
      }
      addresses.reload();
      cart.reload();
      refreshMe();
    }, [addresses.reload, cart.reload, refreshMe])
  );

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    addresses.reload();
    cart.reload();
    refreshMe();
  }, [addresses.reload, cart.reload, refreshMe]);

  useEffect(() => {
    if (!addresses.loading && !cart.loading) {
      setRefreshing(false);
    }
  }, [addresses.loading, cart.loading]);

  useEffect(() => {
    if (params.paymentMethod === "VIETQR" || params.paymentMethod === "COD") {
      setPaymentMethod(params.paymentMethod);
    }
  }, [params.paymentMethod]);

  const addressList = addresses.data || [];
  const selectedAddress = addressList.find((a) => String(a.addressId) === selectedAddressId);

  const handleSaveQuickPhone = async (rawPhone: string) => {
    const cleanPhone = rawPhone.replace(/[\s.-]/g, "");
    if (!/^[0-9+]{9,15}$/.test(cleanPhone)) {
      setPhoneErr("Số điện thoại cần gồm 9 đến 15 chữ số hợp lệ.");
      return;
    }
    setPhoneBusy(true);
    setPhoneErr("");
    setPhoneMsg("");
    try {
      const updated = await api<User>("/me", "PATCH", {
        fullName: user?.fullName || "Khách hàng YoFaSo",
        phone: cleanPhone,
      });
      setUser(updated);
      setQuickPhone("");
      setShowPhoneInput(false);
      setPhoneMsg("Đã cập nhật số điện thoại thành viên thành công!");
      setTimeout(() => setPhoneMsg(""), 3000);
    } catch (e: any) {
      setPhoneErr(e?.message || "Không thể lưu số điện thoại.");
    } finally {
      setPhoneBusy(false);
    }
  };

  useEffect(() => {
    if (addressList.length > 0) {
      const prevList = prevListRef.current;
      const isNewAdded = prevList.length > 0 && addressList.length > prevList.length;

      if (!selectedAddressId || !addressList.some((a) => String(a.addressId) === selectedAddressId)) {
        const def = addressList.find((a) => a.defaultAddress) || addressList[0];
        setSelectedAddressId(String(def.addressId));
      } else if (isNewAdded) {
        // Auto-select newly added address if user just returned from address management
        const newlyAdded = addressList.find(
          (a) => !prevList.some((p) => String(p.addressId) === String(a.addressId))
        );
        if (newlyAdded) {
          setSelectedAddressId(String(newlyAdded.addressId));
        }
      }
    } else {
      setSelectedAddressId("");
    }
    prevListRef.current = addressList;
  }, [addressList]);

  const selectedFilterSet = useMemo(() => {
    const raw = (params.selectedVariantIds || "").trim();
    if (!raw) return null;
    return new Set(raw.split(",").map((s) => s.trim()).filter(Boolean));
  }, [params.selectedVariantIds]);

  const cartItems = useMemo(() => {
    const all = cart.data || [];
    if (!selectedFilterSet) return all;
    return all.filter((r) => selectedFilterSet.has(String(r.variantId)));
  }, [cart.data, selectedFilterSet]);

  const hasStockIssue = useMemo(
    () =>
      cartItems.some((item) => {
        const stock = item.stock !== undefined && item.stock !== null ? Number(item.stock) : 99;
        const vStatus = item.variantStatus ? String(item.variantStatus) : "";
        const pStatus = item.productStatus ? String(item.productStatus) : "";
        const unavailable =
          (Boolean(vStatus) && vStatus !== "DANG_BAN") ||
          (Boolean(pStatus) && pStatus !== "DANG_KINH_DOANH");
        return unavailable || stock <= 0 || Number(item.quantity || 1) > stock;
      }),
    [cartItems],
  );

  const voucherCode = params.voucher;
  const selectedProvince = selectedAddress?.province ? String(selectedAddress.province) : "";
  const quoteKey = useMemo(
    () =>
      JSON.stringify({
        items: cartItems.map((r) => ({ variantId: String(r.variantId), quantity: Number(r.quantity || 1) })),
        voucher: voucherCode || "",
        useLoyaltyPoints,
        requestedPoints,
        addressId: selectedAddressId || "",
        province: selectedProvince,
      }),
    [cartItems, voucherCode, useLoyaltyPoints, requestedPoints, selectedAddressId, selectedProvince]
  );

  useEffect(() => {
    if (cartItems.length === 0) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    api<NonNullable<typeof quote>>("/promotions/quote", "POST", {
      items: cartItems.map((r) => ({ variantId: String(r.variantId), quantity: Number(r.quantity || 1) })),
      ...(voucherCode ? { voucher: voucherCode } : {}),
      ...(selectedAddressId ? { addressId: selectedAddressId } : {}),
      ...(selectedProvince ? { province: selectedProvince } : {}),
      useLoyaltyPoints,
      ...(useLoyaltyPoints && requestedPoints > 0 ? { redeemPoints: requestedPoints } : {}),
    })
      .then((res) => {
        if (!cancelled) setQuote(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [quoteKey, cartItems.length, voucherCode, useLoyaltyPoints, requestedPoints, selectedAddressId, selectedProvince]);

  const localSubtotal = cartItems.reduce(
    (sum, r) => sum + Number(r.unitPrice || 0) * Number(r.quantity || 1),
    0
  );
  const subtotal = quote ? Number(quote.subtotal ?? localSubtotal) : localSubtotal;
  const availablePoints = quote?.availablePoints ?? Number(user?.loyaltyPoints || 0);
  const fallbackAfterVoucher = Math.max(
    0,
    subtotal - Number(quote?.comboDiscount ?? 0) - Number(quote?.voucherDiscount ?? 0),
  );
  const maxRedeemablePoints =
    quote?.maxRedeemablePoints ??
    Math.floor(Math.min(availablePoints, 500, Math.floor(fallbackAfterVoucher / 100)) / 10) * 10;
  const appliedPoints = useLoyaltyPoints
    ? quote?.redeemedPoints !== undefined
      ? Number(quote.redeemedPoints)
      : Math.floor(
          Math.min(
            maxRedeemablePoints,
            requestedPoints > 0 ? requestedPoints : maxRedeemablePoints,
          ) / 10,
        ) * 10
    : 0;
  const discount = quote
    ? Number(quote.discount ?? 0)
    : appliedPoints * 100;
  const shippingFee = quote
    ? Number(quote.shippingFee ?? 0)
    : localSubtotal >= 1000000 || localSubtotal === 0
    ? 0
    : 30000;
  const total = quote
    ? Number(quote.total ?? Math.max(0, subtotal - discount + shippingFee))
    : Math.max(0, subtotal - discount + shippingFee);
  const isZeroTotal = cartItems.length > 0 && total <= 0;
  const isZeroByPoints = isZeroTotal && appliedPoints > 0;
  const vietQrBlocked =
    !isZeroTotal && (quote?.vietQrAllowed === false || (total > 0 && total < 10000));
  const discountDetails = quote?.discountDetails || [];

  useEffect(() => {
    if (vietQrBlocked && paymentMethod === "VIETQR") {
      setPaymentMethod("COD");
    }
  }, [vietQrBlocked, paymentMethod]);

  useEffect(() => {
    if (maxRedeemablePoints < 10 && useLoyaltyPoints) {
      setUseLoyaltyPoints(false);
      setRequestedPoints(0);
    }
  }, [maxRedeemablePoints, useLoyaltyPoints]);

  const handlePlaceOrder = async () => {
    if (cartItems.length === 0) {
      setError("Túi đồ của bạn đang trống. Vui lòng thêm sản phẩm trước khi đặt hàng.");
      return;
    }
    if (hasStockIssue) {
      setError("Một số sản phẩm trong đơn đã hết hàng hoặc vượt tồn kho. Vui lòng quay lại túi đồ để điều chỉnh.");
      return;
    }
    if (!selectedAddressId) {
      setError("Vui lòng chọn hoặc thêm địa chỉ nhận hàng.");
      return;
    }
    if (!isZeroTotal && paymentMethod === "VIETQR" && vietQrBlocked) {
      setError("Chuyển khoản VietQR áp dụng cho đơn từ 10.000đ trở lên. Vui lòng chọn COD hoặc giảm điểm đổi.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      const items = cartItems.map((r) => ({
        variantId: String(r.variantId),
        quantity: Number(r.quantity || 1),
      }));

      const res = await api<Row>(
        "/orders",
        "POST",
        {
          items,
          addressId: selectedAddressId,
          ...(selectedProvince ? { province: selectedProvince } : {}),
          paymentMethod: isZeroByPoints
            ? "DIEM_THUONG"
            : isZeroTotal
            ? "COD_TIEN_MAT_KHI_NHAN"
            : paymentMethod === "VIETQR"
            ? "VIETQR_CHUYEN_KHOAN_ONLINE"
            : "COD_TIEN_MAT_KHI_NHAN",
          voucher: voucherCode,
          useLoyaltyPoints: useLoyaltyPoints && appliedPoints > 0,
          ...(useLoyaltyPoints && appliedPoints > 0 ? { redeemPoints: appliedPoints } : {}),
          ...(quote?.comboSessionId ? { sessionId: quote.comboSessionId } : {}),
        },
        requestKey()
      );

      const realOrderId = String(res.orderId || res.MaDonHang || "");
      if (!realOrderId) {
        throw new Error("Không nhận được mã đơn hàng từ hệ thống.");
      }
      const serverTotal = Number(res.total ?? total);
      setCreatedOrderId(realOrderId);
      setCreatedOrderTotal(serverTotal);
      refreshMe();

      if (!isZeroTotal && paymentMethod === "VIETQR" && serverTotal >= 10000) {
        setVietQrModalVisible(true);
      } else {
        router.replace({
          pathname: "/order/[id]",
          params: { id: realOrderId },
        });
      }
    } catch (e: any) {
      if (e?.code === "STOCK_INSUFFICIENT" || e?.code === "PRODUCT_UNAVAILABLE") {
        cart.reload();
      }
      setError(
        e?.message ||
          "Không thể tạo đơn hàng. Vui lòng kiểm tra lại kết nối và thử lại."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmVietQrPaid = async () => {
    if (!createdOrderId) return;
    setVietQrModalVisible(false);
    router.replace({ pathname: "/order/[id]", params: { id: createdOrderId } });
  };

  const copyToClipboard = (text: string) => {
    if (Platform.OS === "web") {
      navigator.clipboard?.writeText(text);
    } else {
      Clipboard.setString(text);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const qrAmount = createdOrderTotal > 0 ? createdOrderTotal : total;

  const handleDownloadQr = async () => {
    if (!createdOrderId) return;
    const qrUrl = `https://img.vietqr.io/image/TCB-19038917693011-compact2.png?amount=${qrAmount}&addInfo=${encodeURIComponent(
      createdOrderId
    )}&accountName=${encodeURIComponent("NGUYEN VU KHANH")}`;

    setDownloadingQr(true);
    setDownloadNotice("");
    try {
      if (Platform.OS === "web") {
        const response = await fetch(qrUrl);
        if (!response.ok) throw new Error("Không tải được ảnh mã QR.");
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `vietqr-${createdOrderId}.png`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setDownloadNotice("Đã tải mã QR về máy thành công!");
      } else {
        if (!FileSystem.cacheDirectory) {
          throw new Error("Không có thư mục lưu tạm.");
        }
        const local = `${FileSystem.cacheDirectory}vietqr-${createdOrderId}.png`;
        const response = await FileSystem.downloadAsync(qrUrl, local);
        if (response.status !== 200) {
          throw new Error("Không tải được ảnh mã QR.");
        }
        const MediaLibrary = await import("expo-media-library");
        const { granted } = await MediaLibrary.requestPermissionsAsync(true);
        if (granted) {
          await MediaLibrary.Asset.create(local);
          setDownloadNotice("Đã lưu mã QR vào thư viện ảnh!");
          Alert.alert("Thành công", "Đã lưu mã QR thanh toán vào thư viện ảnh của bạn!");
        } else if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(local, {
            mimeType: "image/png",
            dialogTitle: "Lưu hoặc chia sẻ mã QR thanh toán",
          });
          setDownloadNotice("Đã mở chia sẻ mã QR.");
        } else {
          throw new Error("Chưa cấp quyền lưu ảnh vào thư viện.");
        }
      }
    } catch (e: any) {
      setDownloadNotice(e?.message || "Không thể tải mã QR.");
    } finally {
      setDownloadingQr(false);
      setTimeout(() => setDownloadNotice(""), 3000);
    }
  };

  return (
    <View style={st.container}>
      <Stack.Screen
        options={{
          title: "Xác nhận đặt hàng",
          headerTitleStyle: { fontFamily: "Editorial", fontSize: 20 },
          headerTintColor: Colors.primary,
          headerStyle: { backgroundColor: Colors.canvas },
        }}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={st.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={Colors.champagneDeep}
            colors={[Colors.champagneDeep]}
          />
        }
      >
        {/* Address Selection */}
        <View style={st.sectionBlock}>
          <View style={st.sectionHeaderRow}>
            <Text style={st.sectionTitle}>Địa chỉ nhận hàng</Text>
            <Pressable onPress={() => router.push("/addresses")}>
              <Text style={st.sectionLink}>
                {addressList.length > 0 ? "Thay đổi / Thêm" : "+ Thêm địa chỉ"}
              </Text>
            </Pressable>
          </View>

          {addresses.loading && !addresses.data ? (
            <ListCardSkeleton variant="rows" count={1} />
          ) : addressList.length === 0 ? (
            <Pressable
              onPress={() => router.push("/addresses")}
              style={[
                st.addressCard,
                {
                  borderStyle: "dashed",
                  alignItems: "center",
                  justifyContent: "center",
                  paddingVertical: 20,
                  gap: 6,
                },
              ]}
            >
              <Ionicons name="location-outline" size={26} color={Colors.champagneDeep} />
              <View style={{ flexDirection: "column" }}>
              <Text
                style={{
                  fontFamily: "JakartaSemiBold",
                  fontSize: 14,
                  color: Colors.primary,
                }}
              >
                Bạn chưa có địa chỉ nhận hàng
              </Text>
              <Text
                style={{
                  fontFamily: "Jakarta",
                  fontSize: 12,
                  color: Colors.champagneDeep,
                }}
              >
                + Nhấn vào đây để thêm địa chỉ & số điện thoại nhận hàng
              </Text>
              </View>
            </Pressable>
          ) : (
            addressList.map((addr) => {
              const on = selectedAddressId === String(addr.addressId);
              return (
                <Pressable
                  key={String(addr.addressId)}
                  onPress={() => setSelectedAddressId(String(addr.addressId))}
                  style={[st.addressCard, on && st.addressCardActive]}
                >
                  <View style={[st.radioCircle, on && st.radioCircleActive]}>
                    {on && <View style={st.radioInner} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Text style={st.recipientName}>{String(addr.recipientName || "")}</Text>
                      <Text style={st.recipientPhone}>{String(addr.phone || "")}</Text>
                    </View>
                    <Text style={st.addressText}>
                      {String(addr.street || "")}, {String(addr.ward || "")}, {String(addr.city || "")}
                    </Text>
                  </View>
                </Pressable>
              );
            })
          )}
        </View>

        {/* Bổ sung SĐT thành viên ngay tại Checkout nếu tài khoản đăng nhập bằng Google/Facebook chưa có SĐT */}
        {user && !user.phone && (
          <View style={st.phoneSyncCard}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
              <Ionicons name="call-outline" size={18} color={Colors.champagneDeep} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={st.phoneSyncTitle}>Bổ sung số điện thoại thành viên</Text>
                <Text style={st.phoneSyncSub}>
                  Tài khoản Google/Facebook của bạn chưa có SĐT hồ sơ. Bổ sung để tích điểm O2O tại cửa hàng và đồng bộ đơn hàng.
                </Text>
              </View>
            </View>

            {!!phoneErr && <Text style={st.phoneSyncErr}>{phoneErr}</Text>}

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {selectedAddress?.phone ? (
                <Pressable
                  disabled={phoneBusy}
                  onPress={() => void handleSaveQuickPhone(String(selectedAddress.phone))}
                  style={({ pressed }) => [st.phoneSyncPrimaryBtn, pressed && { opacity: 0.8 }]}
                >
                  <Text style={st.phoneSyncPrimaryBtnText}>
                    {phoneBusy ? "Đang lưu..." : `Dùng SĐT nhận hàng (${String(selectedAddress.phone)})`}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                disabled={phoneBusy}
                onPress={() => {
                  setShowPhoneInput((v) => !v);
                  setPhoneErr("");
                }}
                style={({ pressed }) => [st.phoneSyncSecondaryBtn, pressed && { opacity: 0.8 }]}
              >
                <Text style={st.phoneSyncSecondaryBtnText}>
                  {showPhoneInput ? "Ẩn ô nhập" : "Nhập SĐT khác"}
                </Text>
              </Pressable>
            </View>

            {showPhoneInput && (
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <TextInput
                  style={st.phoneSyncInput}
                  value={quickPhone}
                  onChangeText={(v) => {
                    setQuickPhone(v);
                    if (phoneErr) setPhoneErr("");
                  }}
                  placeholder="Ví dụ: 0912345678"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="phone-pad"
                />
                <Pressable
                  disabled={phoneBusy}
                  onPress={() => void handleSaveQuickPhone(quickPhone)}
                  style={({ pressed }) => [st.phoneSyncSaveBtn, pressed && { opacity: 0.8 }]}
                >
                  <Text style={st.phoneSyncPrimaryBtnText}>{phoneBusy ? "..." : "Lưu"}</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}

        {!!phoneMsg && <Notice success>{phoneMsg}</Notice>}

        {/* Order Items Preview */}
        <View style={st.sectionBlock}>
          <Text style={st.sectionTitle}>Kiện hàng ({cartItems.length} món)</Text>
          <View style={st.orderPreviewBox}>
            {cart.loading && !cart.data ? (
              <ListCardSkeleton variant="rows" count={2} />
            ) : cartItems.length === 0 ? (
              <Text style={{ fontSize: 13, color: Colors.textMuted, fontStyle: "italic" }}>
                Chưa có sản phẩm nào trong túi đồ.
              </Text>
            ) : (
              cartItems.map((item, idx) => {
                const itemStock = item.stock !== undefined && item.stock !== null ? Number(item.stock) : 99;
                const itemQty = Number(item.quantity || 1);
                const itemUnavail =
                  (Boolean(item.variantStatus) && String(item.variantStatus) !== "DANG_BAN") ||
                  (Boolean(item.productStatus) && String(item.productStatus) !== "DANG_KINH_DOANH");
                const itemOut = itemStock <= 0 || itemUnavail;
                const itemExceeds = !itemOut && itemQty > itemStock;
                return (
                <View
                  key={String(item.variantId || idx)}
                  style={[
                    { flexDirection: "row", alignItems: "center", gap: 12 },
                    idx > 0 && {
                      borderTopWidth: 1,
                      borderTopColor: Colors.borderHairline,
                      paddingTop: 10,
                      marginTop: 10,
                    },
                  ]}
                >
                  <SmartImage
                    source={item.coverUrl ? publicUrl(String(item.coverUrl)) : null}
                    style={st.previewThumb}
                    contentFit="cover"
                    borderRadius={Radii.md}
                    iconSize={20}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={st.previewName} numberOfLines={1}>
                      {String(item.productName || "Sản phẩm YoFaSo")}
                    </Text>
                    <Text style={st.previewSub}>
                      {String(item.colorName || "")} · Size {String(item.size || "")} · ×{itemQty}
                    </Text>
                    <Text style={st.previewPrice}>
                      {formatVND(Number(item.unitPrice || 0) * itemQty)}
                    </Text>
                    {(itemOut || itemExceeds) && (
                      <Text style={{ fontSize: 11, fontFamily: "JakartaSemiBold", color: "#DC2626", marginTop: 3 }}>
                        {itemOut
                          ? "Sản phẩm hiện đã hết hàng hoặc ngừng kinh doanh."
                          : `Chỉ còn ${itemStock} sản phẩm trong kho (đang đặt ${itemQty}).`}
                      </Text>
                    )}
                  </View>
                </View>
                );
              })
            )}
          </View>
        </View>

        {/* Loyalty Points Redemption Card */}
        {user && (
          <View style={st.sectionBlock}>
            <Text style={st.sectionTitle}>Dùng điểm tích lũy</Text>
            <View
              style={[
                st.payCard,
                { flexDirection: "column", alignItems: "stretch", gap: 10 },
                useLoyaltyPoints && maxRedeemablePoints >= 10 && st.payCardActive,
                maxRedeemablePoints < 10 && { opacity: 0.65 },
              ]}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Ionicons name="sparkles" size={20} color={Colors.champagneDeep} />
                <View style={{ flex: 1 }}>
                  <Text style={st.payTitle}>
                    Có {availablePoints.toLocaleString("vi-VN")} điểm thưởng
                  </Text>
                  <Text style={st.paySub}>
                    {maxRedeemablePoints >= 10
                      ? availablePoints > 500
                        ? `Trừ trực tiếp vào tiền hàng · Tối đa ${maxRedeemablePoints} điểm = ${formatVND(maxRedeemablePoints * 100)}/đơn (bội số 10)`
                        : `Trừ trực tiếp vào tiền hàng · Đổi tối đa ${maxRedeemablePoints} điểm = ${formatVND(maxRedeemablePoints * 100)} (bội số 10)`
                      : "Cần tối thiểu 10 điểm (1.000đ) và tiền hàng sau voucher ≥ 1.000đ"}
                  </Text>
                </View>
                <Switch
                  value={useLoyaltyPoints && maxRedeemablePoints >= 10}
                  disabled={maxRedeemablePoints < 10}
                  onValueChange={(next) => {
                    setUseLoyaltyPoints(next);
                    setRequestedPoints(0);
                  }}
                  trackColor={{ false: Colors.borderHairline, true: Colors.champagne }}
                  thumbColor={useLoyaltyPoints ? Colors.primary : "#FFFFFF"}
                />
              </View>

              {useLoyaltyPoints && maxRedeemablePoints >= 10 && (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    borderTopWidth: 1,
                    borderTopColor: Colors.borderHairline,
                    paddingTop: 10,
                  }}
                >
                  <View>
                    <Text style={{ fontSize: 12, fontFamily: "JakartaSemiBold", color: Colors.primary }}>
                      Đang đổi {appliedPoints} điểm (−{formatVND(appliedPoints * 100)})
                    </Text>
                    <Text style={{ fontSize: 11, fontFamily: "Jakarta", color: Colors.textMuted }}>
                      Điều chỉnh theo từng bậc 10 điểm
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Pressable
                      disabled={appliedPoints <= 10}
                      onPress={() => setRequestedPoints(Math.max(10, appliedPoints - 10))}
                      style={[
                        st.phoneSyncSecondaryBtn,
                        { paddingHorizontal: 10, paddingVertical: 6 },
                        appliedPoints <= 10 && { opacity: 0.35 },
                      ]}
                    >
                      <Text style={st.phoneSyncSecondaryBtnText}>−10</Text>
                    </Pressable>
                    <Pressable
                      disabled={appliedPoints >= maxRedeemablePoints}
                      onPress={() => setRequestedPoints(Math.min(maxRedeemablePoints, appliedPoints + 10))}
                      style={[
                        st.phoneSyncSecondaryBtn,
                        { paddingHorizontal: 10, paddingVertical: 6 },
                        appliedPoints >= maxRedeemablePoints && { opacity: 0.35 },
                      ]}
                    >
                      <Text style={st.phoneSyncSecondaryBtnText}>+10</Text>
                    </Pressable>
                    {appliedPoints < maxRedeemablePoints && (
                      <Pressable
                        onPress={() => setRequestedPoints(0)}
                        style={[st.phoneSyncPrimaryBtn, { paddingHorizontal: 10, paddingVertical: 6 }]}
                      >
                        <Text style={st.phoneSyncPrimaryBtnText}>Tối đa</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              )}
            </View>
          </View>
        )}

        {/* Payment Method (3 VietQR Thresholds) */}
        <View style={st.sectionBlock}>
          <Text style={st.sectionTitle}>Hình thức thanh toán</Text>

          {isZeroTotal ? (
            <View style={[st.payCard, st.payCardActive]}>
              <Ionicons name="sparkles" size={22} color={Colors.statusSuccess} />
              <View style={{ flex: 1 }}>
                <Text style={st.payTitle}>
                  {isZeroByPoints
                    ? "Đã trừ hết bằng điểm thưởng (0đ)"
                    : "Ưu đãi đã giảm 100% đơn hàng (0đ)"}
                </Text>
                <Text style={st.paySub}>
                  {isZeroByPoints
                    ? "Điểm thưởng & ưu đãi đã trừ giá trị đơn về 0đ — chốt đơn trực tiếp không cần thanh toán thêm."
                    : "Mã ưu đãi đã trừ 100% giá trị đơn hàng về 0đ — chốt đơn trực tiếp không cần thanh toán thêm."}
                </Text>
              </View>
            </View>
          ) : (
            <>
              <Pressable
                onPress={() => setPaymentMethod("COD")}
                style={[st.payCard, paymentMethod === "COD" && st.payCardActive]}
              >
                <View style={[st.radioCircle, paymentMethod === "COD" && st.radioCircleActive]}>
                  {paymentMethod === "COD" && <View style={st.radioInner} />}
                </View>
                <Ionicons name="cash-outline" size={22} color={Colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={st.payTitle}>Thanh toán tiền mặt khi nhận hàng (COD)</Text>
                  <Text style={st.paySub}>Kiểm tra hàng trước khi thanh toán cho Shipper</Text>
                </View>
              </Pressable>

              <Pressable
                disabled={vietQrBlocked}
                onPress={() => !vietQrBlocked && setPaymentMethod("VIETQR")}
                style={[
                  st.payCard,
                  paymentMethod === "VIETQR" && !vietQrBlocked && st.payCardActive,
                  vietQrBlocked && { opacity: 0.48 },
                ]}
              >
                <View style={[st.radioCircle, paymentMethod === "VIETQR" && !vietQrBlocked && st.radioCircleActive]}>
                  {paymentMethod === "VIETQR" && !vietQrBlocked && <View style={st.radioInner} />}
                </View>
                <Ionicons name="qr-code-outline" size={22} color={vietQrBlocked ? Colors.textMuted : Colors.champagneDeep} />
                <View style={{ flex: 1 }}>
                  <Text style={st.payTitle}>Chuyển khoản VietQR (Napas247 tự động)</Text>
                  <Text style={st.paySub}>
                    {vietQrBlocked
                      ? "VietQR áp dụng cho số tiền thanh toán từ 10.000đ. Hãy chọn COD hoặc giảm điểm đổi."
                      : "Xác nhận thanh toán tức thì qua Webhook ngân hàng"}
                  </Text>
                </View>
              </Pressable>
            </>
          )}
        </View>

        {/* Bill Breakdown */}
        <View style={st.breakdownCard}>
          <View style={st.breakdownRow}>
            <Text style={st.breakdownLabel}>Tiền hàng ({cartItems.length} món)</Text>
            <Text style={st.breakdownVal}>{formatVND(subtotal)}</Text>
          </View>
          <Pressable
            onPress={() => discountDetails.length > 0 && setDiscountExpanded((v) => !v)}
            style={st.breakdownRow}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={st.breakdownLabel}>Tổng ưu đãi giảm giá</Text>
              {discountDetails.length > 0 && (
                <Ionicons
                  name={discountExpanded ? "chevron-up" : "chevron-down"}
                  size={13}
                  color={Colors.champagneDeep}
                />
              )}
            </View>
            <Text style={[st.breakdownVal, discount > 0 && { color: Colors.statusSuccess }]}>
              {discount > 0 ? `−${formatVND(discount)}` : "Không áp dụng"}
            </Text>
          </Pressable>
          {discountExpanded && discountDetails.length > 0 && (
            <View
              style={{
                backgroundColor: Colors.surfaceMuted,
                borderRadius: Radii.md,
                borderWidth: 1,
                borderColor: Colors.borderHairline,
                padding: 10,
                gap: 6,
              }}
            >
              {discountDetails.map((d, i) => (
                <View key={`${d.code}-${i}`} style={st.breakdownRow}>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 11.5,
                      fontFamily: "Jakarta",
                      color: Colors.textSecondary,
                      paddingRight: 8,
                    }}
                  >
                    • {d.label}
                  </Text>
                  <Text style={{ fontSize: 12, fontFamily: "Mono", color: Colors.statusSuccess }}>
                    −{formatVND(Number(d.amount || 0))}
                  </Text>
                </View>
              ))}
            </View>
          )}
          <View style={st.breakdownRow}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={st.breakdownLabel}>
                Phí vận chuyển{quote?.shippingZoneLabel ? ` · ${quote.shippingZoneLabel}` : " giao tận nơi"}
              </Text>
              {!!quote?.shippingFreeReason && shippingFee === 0 && subtotal > 0 && (
                <Text style={{ fontSize: 11, fontFamily: "Jakarta", color: Colors.statusSuccess, marginTop: 2 }}>
                  {quote.shippingFreeReason}
                </Text>
              )}
            </View>
            <Text style={[st.breakdownVal, shippingFee === 0 && subtotal > 0 && { color: Colors.statusSuccess }]}>
              {shippingFee === 0 ? "Miễn phí" : formatVND(shippingFee)}
            </Text>
          </View>
          <View style={st.divider} />
          <View style={[st.breakdownRow, { alignItems: "baseline" }]}>
            <Text style={st.totalLabel}>TỔNG THANH TOÁN</Text>
            <Text style={st.totalVal}>{formatVND(total)}</Text>
          </View>
        </View>

        {!!error && <Notice error>{error}</Notice>}

        <Button
          title={
            busy
              ? "Đang tạo đơn hàng..."
              : hasStockIssue
              ? "TỒN KHO KHÔNG ĐỦ — QUAY LẠI TÚI ĐỒ"
              : isZeroTotal
              ? "XÁC NHẬN ĐẶT HÀNG (0đ)"
              : paymentMethod === "COD"
              ? "XÁC NHẬN ĐẶT HÀNG (COD)"
              : "QUÉT MÃ VIETQR THANH TOÁN"
          }
          disabled={hasStockIssue || (!isZeroTotal && paymentMethod === "VIETQR" && vietQrBlocked)}
          loading={busy}
          onPress={handlePlaceOrder}
          style={{ height: 54, marginTop: 10 }}
        />
      </ScrollView>

      {/* Dynamic VietQR Payment Sheet */}
      <Sheet
        visible={vietQrModalVisible}
        onClose={() => {
          setVietQrModalVisible(false);
          router.replace({
            pathname: "/order/[id]",
            params: { id: createdOrderId },
          });
        }}
        title="Quét mã VietQR Napas247"
      >
        <View style={st.vietQrContainer}>
          <Text style={st.qrInstruction}>
            Quét mã và thanh toán đơn #{createdOrderId} trong 15 phút. Shop sẽ xác nhận sau khi đối soát tiền về.
          </Text>

          <View style={st.qrBox}>
            {createdOrderId ? (
              <Image
                source={{
                  uri: `https://img.vietqr.io/image/TCB-19038917693011-compact2.png?amount=${qrAmount}&addInfo=${encodeURIComponent(
                    createdOrderId
                  )}&accountName=${encodeURIComponent("NGUYEN VU KHANH")}`,
                }}
                style={{ width: 220, height: 220, borderRadius: Radii.sm }}
                resizeMode="contain"
              />
            ) : (
              <QRCode
                value={`2|99|19038917693011|NGUYEN VU KHANH||0|0|${qrAmount}|${createdOrderId}|transfer_myqr`}
                size={190}
                color={Colors.primary}
                backgroundColor="#FFFFFF"
              />
            )}
          </View>

          <Pressable
            onPress={handleDownloadQr}
            disabled={downloadingQr}
            style={st.downloadQrBtn}
          >
            <Ionicons
              name={downloadingQr ? "hourglass-outline" : "download-outline"}
              size={18}
              color={Colors.primary}
            />
            <Text style={st.downloadQrBtnText}>
              {downloadingQr ? "Đang tải ảnh mã QR..." : "Tải mã QR thanh toán về máy"}
            </Text>
          </Pressable>

          {!!downloadNotice && (
            <Text
              style={{
                textAlign: "center",
                color: downloadNotice.includes("lưu") || downloadNotice.includes("tải")
                  ? Colors.statusSuccess
                  : "#DC2626",
                fontSize: 12,
                fontFamily: "JakartaSemiBold",
              }}
            >
              {downloadNotice}
            </Text>
          )}

          <View style={st.bankInfoCard}>
            <View style={st.bankInfoRow}>
              <Text style={st.bankInfoLabel}>Ngân hàng thụ hưởng:</Text>
              <Text style={st.bankInfoVal}>Techcombank (Ngân hàng Kỹ Thương)</Text>
            </View>
            <View style={st.bankInfoRow}>
              <Text style={st.bankInfoLabel}>Số tài khoản:</Text>
              <Pressable
                onPress={() => copyToClipboard("19038917693011")}
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={st.bankInfoValMono}>19038917693011</Text>
                <Ionicons name="copy-outline" size={14} color={Colors.champagneDeep} />
              </Pressable>
            </View>
            <View style={st.bankInfoRow}>
              <Text style={st.bankInfoLabel}>Chủ tài khoản:</Text>
              <Text style={st.bankInfoVal}>NGUYEN VU KHANH</Text>
            </View>
            <View style={st.bankInfoRow}>
              <Text style={st.bankInfoLabel}>Số tiền:</Text>
              <Text style={[st.bankInfoValMono, { color: Colors.statusSuccess }]}>
                {formatVND(qrAmount)}
              </Text>
            </View>
            <View style={st.bankInfoRow}>
              <Text style={st.bankInfoLabel}>Nội dung:</Text>
              <Text style={st.bankInfoValMono}>{createdOrderId}</Text>
            </View>
          </View>

          {copied && (
            <Text style={{ textAlign: "center", color: Colors.statusSuccess, fontSize: 12, fontFamily: "JakartaSemiBold" }}>
              Đã sao chép vào bộ nhớ tạm!
            </Text>
          )}

          <Button
            title="XEM ĐƠN VÀ TRẠNG THÁI ĐỐI SOÁT"
            accent
            disabled={busy}
            onPress={handleConfirmVietQrPaid}
            style={{ marginTop: 14 }}
          />
        </View>
      </Sheet>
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
    paddingBottom: 40,
    gap: 16,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontSize: 14,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  sectionLink: {
    fontSize: 12.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  addressCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    borderRadius: Radii.lg,
    padding: 14,
    ...Shadows.dock,
  },
  addressCardActive: {
    borderColor: Colors.primary,
    borderWidth: 1.5,
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Colors.borderHairline,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  radioCircleActive: {
    borderColor: Colors.primary,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.primary,
  },
  recipientName: {
    fontSize: 13.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  recipientPhone: {
    fontSize: 12,
    fontFamily: "Mono",
    color: Colors.textSecondary,
  },
  addressText: {
    fontSize: 12.5,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    lineHeight: 18,
    marginTop: 3,
  },
  orderPreviewBox: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 12,
  },
  previewThumb: {
    width: 60,
    height: 72,
    borderRadius: Radii.md,
    backgroundColor: Colors.surfaceMuted,
  },
  previewName: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  previewSub: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: Colors.textMuted,
    marginTop: 2,
  },
  previewPrice: {
    fontSize: 13,
    fontFamily: "Mono",
    color: Colors.primary,
    marginTop: 4,
  },
  payCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    borderRadius: Radii.lg,
    padding: 14,
  },
  payCardActive: {
    borderColor: Colors.primary,
    borderWidth: 1.5,
  },
  payTitle: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  paySub: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  breakdownCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 16,
    gap: 10,
    ...Shadows.dock,
  },
  breakdownRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  breakdownLabel: {
    fontSize: 13,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
  },
  breakdownVal: {
    fontSize: 13,
    fontFamily: "Mono",
    color: Colors.primary,
  },
  divider: {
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
    fontSize: 19,
    fontFamily: "Mono",
    color: Colors.statusSuccess,
  },
  vietQrContainer: {
    paddingVertical: 10,
    gap: 14,
  },
  qrInstruction: {
    fontSize: 12.5,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    textAlign: "center",
    lineHeight: 18,
  },
  qrBox: {
    backgroundColor: "#FFFFFF",
    padding: 16,
    borderRadius: Radii.lg,
    alignSelf: "center",
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    ...Shadows.dock,
  },
  downloadQrBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: Radii.md,
    backgroundColor: Colors.canvas,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    marginTop: -2,
    width: "100%",
  },
  downloadQrBtnText: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  bankInfoCard: {
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 14,
    gap: 8,
  },
  bankInfoRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  bankInfoLabel: {
    fontSize: 12,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
  },
  bankInfoVal: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  bankInfoValMono: {
    fontSize: 12,
    fontFamily: "Mono",
    color: Colors.primary,
  },
  phoneSyncCard: {
    backgroundColor: Colors.champagneSubtle,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: Colors.champagne,
    padding: 14,
    gap: 10,
  },
  phoneSyncTitle: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  phoneSyncSub: {
    fontSize: 11.5,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    lineHeight: 16,
    marginTop: 2,
  },
  phoneSyncErr: {
    fontSize: 11.5,
    fontFamily: "Jakarta",
    color: Colors.statusDanger,
  },
  phoneSyncPrimaryBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: Radii.sm,
  },
  phoneSyncPrimaryBtnText: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
  },
  phoneSyncSecondaryBtn: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: Radii.sm,
  },
  phoneSyncSecondaryBtnText: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  phoneSyncInput: {
    flex: 1,
    height: 42,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    borderRadius: Radii.sm,
    paddingHorizontal: 12,
    fontSize: 13,
    fontFamily: "Jakarta",
    color: Colors.primary,
  },
  phoneSyncSaveBtn: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: Radii.sm,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
});
