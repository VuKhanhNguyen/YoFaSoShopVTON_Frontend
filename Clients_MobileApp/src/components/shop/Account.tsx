import { memo, useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import { File as ExpoFile } from "expo-file-system";
import { Ionicons } from "@expo/vector-icons";
import { useSession } from "@/lib/session";
import { useAppUpdater } from "@/lib/app-updater";
import { useResource } from "@/hooks/use-resource";
import { api, publicUrl } from "@/lib/api";
import type { Row, User } from "@/lib/models";
import { Colors, Fonts, Radii, Shadows } from "@/constants/theme";
import {
  formatMembershipBadge,
  formatMembershipRank,
  formatVND,
  getMembershipProgress,
  getMembershipVisual,
} from "@/lib/catalog-data";
import { ShopHeader } from "@/components/shop/ShopHeader";
import { Sheet } from "@/components/shop/ui";
import {
  AnimatedProgressBar,
  AnimatedToast,
  ScalePressable,
  SlidingTabs,
} from "@/components/shop/MotionPrimitives";

interface ApiWalletVoucher {
  code: string;
  name: string;
  type: string;
  value: number;
  minimumTotal: number;
  maxDiscount: number | null;
  quantity: number;
  usedCount: number;
  usedPercent: number;
  startsAt: string;
  expiresAt: string;
  status: string;
  collected: boolean;
  used: boolean;
  usedOrderId: string | null;
  isOrderProcessing: boolean;
  eligible: boolean;
  ineligibleReason: string | null;
}

function formatPromoDate(raw: unknown): string {
  if (!raw) return "—";
  const m = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(raw);
}

export const Account = memo(function Account() {
  const { user, setUser, signOut } = useSession();
  const {
    installedVersion,
    availableUpdate,
    status: updateStatus,
    checkForUpdate,
    openUpdateModal,
  } = useAppUpdater();
  const ordersState = useResource<Row[]>(user ? "/orders" : null);
  const promotionsState = useResource<Row[]>(user ? "/promotions?channel=ONLINE" : null);

  const [toast, setToast] = useState("");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [voucherSheetOpen, setVoucherSheetOpen] = useState(false);
  const [voucherTab, setVoucherTab] = useState<"ALL" | "READY" | "USED">("ALL");
  const [loyaltySheetOpen, setLoyaltySheetOpen] = useState(false);
  const [loyaltyHistory, setLoyaltyHistory] = useState<Array<{
    id?: string;
    orderId?: string | null;
    type?: string;
    typeLabel?: string;
    delta?: number;
    balanceAfter?: number;
    note?: string | null;
    createdAt?: string | null;
  }>>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const { reloadIfStale: reloadOrdersIfStale } = ordersState;
  const { reloadIfStale: reloadPromotionsIfStale, reload: reloadPromotions } = promotionsState;
  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      reloadOrdersIfStale(15000);
      reloadPromotionsIfStale(15000);
      void api<User>("/me", "GET")
        .then((fresh) => {
          if (fresh?.userId) setUser(fresh);
        })
        .catch(() => {});
    }, [user?.userId, setUser, reloadOrdersIfStale, reloadPromotionsIfStale]),
  );

  const openLoyaltyHistory = useCallback(async () => {
    setLoyaltySheetOpen(true);
    setLoadingHistory(true);
    try {
      const res = await api<any>("/me/loyalty-history?page=0&size=50");
      const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
      setLoyaltyHistory(list);
    } catch {
      setLoyaltyHistory([]);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const orders = useMemo(() => ordersState.data || [], [ordersState.data]);

  const userVouchers: ApiWalletVoucher[] = useMemo(() => {
    const raw = promotionsState.data || [];
    return raw
      .filter((r: any) => Boolean(r.collected) || Boolean(r.used))
      .map((r: any) => {
        const quantity = Number(r.quantity ?? 0);
        const usedCount = Number(r.usedCount ?? 0);
        const usedPercent =
          r.usedPercent !== undefined && r.usedPercent !== null
            ? Number(r.usedPercent)
            : quantity > 0
            ? Math.min(100, Math.round((usedCount / quantity) * 100))
            : 0;
        return {
          code: String(r.code || ""),
          name: String(r.name || r.code || "Mã khuyến mãi"),
          type: String(r.type || "TIEN_MAT_TRUC_TIEP"),
          value: Number(r.value ?? 0),
          minimumTotal: Number(r.minimumTotal ?? 0),
          maxDiscount: r.maxDiscount !== undefined && r.maxDiscount !== null ? Number(r.maxDiscount) : null,
          quantity,
          usedCount,
          usedPercent,
          startsAt: formatPromoDate(r.startsAt),
          expiresAt: formatPromoDate(r.expiresAt),
          status: String(r.status || "DANG_DIEN_RA"),
          collected: Boolean(r.collected),
          used: Boolean(r.used),
          usedOrderId: r.usedOrderId ? String(r.usedOrderId) : null,
          isOrderProcessing: Boolean(r.isOrderProcessing),
          eligible: r.eligible !== false,
          ineligibleReason: r.ineligibleReason ? String(r.ineligibleReason) : null,
        };
      });
  }, [promotionsState.data]);

  const readyVouchers = useMemo(
    () =>
      userVouchers.filter(
        (v) =>
          !v.used &&
          !v.isOrderProcessing &&
          v.eligible &&
          v.status === "DANG_DIEN_RA" &&
          v.usedPercent < 100,
      ),
    [userVouchers],
  );

  const usedVouchers = useMemo(
    () => userVouchers.filter((v) => v.used && !v.isOrderProcessing),
    [userVouchers],
  );

  const displayedVouchers = useMemo(() => {
    if (voucherTab === "READY") return readyVouchers;
    if (voucherTab === "USED") return usedVouchers;
    return userVouchers;
  }, [voucherTab, readyVouchers, usedVouchers, userVouchers]);

  const showSoon = () => {
    setToast("Tính năng sẽ sớm ra mắt");
    setTimeout(() => setToast(""), 1800);
  };

  const handleCheckUpdate = useCallback(async () => {
    if (updateStatus === "downloading" || availableUpdate) {
      openUpdateModal();
      return;
    }
    const res = await checkForUpdate({ manual: true });
    if (res.status === "up-to-date" || res.status === "error" || res.status === "unsupported") {
      setToast(res.message);
      setTimeout(() => setToast(""), 3200);
    }
  }, [availableUpdate, checkForUpdate, openUpdateModal, updateStatus]);

  const updateRowSub =
    updateStatus === "checking"
      ? "Đang kiểm tra phiên bản mới..."
      : availableUpdate
        ? `Có bản mới v${availableUpdate.versionName} · Chạm để cập nhật`
        : `Phiên bản hiện tại: v${installedVersion.versionName}`;

  const getInitials = (name?: string) => {
    if (!name) return "KH";
    const parts = name.trim().split(" ");
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  const handlePickAvatar = async () => {
    if (!user) {
      router.push("/auth");
      return;
    }

    const pickFromGallery = async () => {
      try {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== "granted") {
          setToast("Cần cấp quyền thư viện để chọn ảnh đại diện.");
          return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.85,
        });
        if (!result.canceled && result.assets[0]) {
          const asset = result.assets[0];
          await uploadAvatarFile(asset.uri, asset.mimeType);
        }
      } catch (e: any) {
        setToast(e.message || "Không thể chọn ảnh.");
      }
    };

    const takePhoto = async () => {
      try {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== "granted") {
          setToast("Cần cấp quyền máy ảnh để chụp ảnh đại diện.");
          return;
        }
        const result = await ImagePicker.launchCameraAsync({
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.85,
        });
        if (!result.canceled && result.assets[0]) {
          const asset = result.assets[0];
          await uploadAvatarFile(asset.uri, asset.mimeType);
        }
      } catch (e: any) {
        setToast(e.message || "Không thể chụp ảnh.");
      }
    };

    if (Platform.OS === "web") {
      await pickFromGallery();
    } else {
      Alert.alert(
        "Thay đổi ảnh đại diện",
        "Chọn phương thức tải ảnh đại diện ",
        [
          { text: "Chụp ảnh mới", onPress: takePhoto },
          { text: "Chọn từ thư viện ảnh", onPress: pickFromGallery },
          { text: "Hủy", style: "cancel" },
        ],
        { cancelable: true }
      );
    }
  };

  const uploadAvatarFile = async (uri: string, mime?: string | null) => {
    setUploadingAvatar(true);
    setToast("Đang tải ảnh đại diện lên Cloudflare R2...");
    try {
      const form = new FormData();
      const ext = (uri.split(".").pop() || "").toLowerCase();
      const isPng = ext === "png" || mime?.includes("png");
      const mimeType = isPng ? "image/png" : "image/jpeg";
      const fileName = isPng ? "avatar.png" : "avatar.jpg";

      if (Platform.OS === "web") {
        const res = await fetch(uri);
        const blob = await res.blob();
        form.append("file", blob, fileName);
      } else {
        try {
          const file = new ExpoFile(uri);
          form.append("file", file as unknown as Blob, fileName);
        } catch {
          form.append("file", {
            uri,
            type: mimeType,
            name: fileName,
          } as any);
        }
      }

      const updatedUser = await api<User>("/me/avatar", "POST", form);
      if (updatedUser && updatedUser.userId) {
        setUser(updatedUser);
        setAvatarError(false);
        setToast("Cập nhật ảnh đại diện thành công!");
      } else {
        const freshUser = await api<User>("/me", "GET");
        setUser(freshUser);
        setAvatarError(false);
        setToast("Cập nhật ảnh đại diện thành công!");
      }
    } catch (e: any) {
      console.warn("[Upload avatar error]", e);
      setToast(e.message || "Tải ảnh đại diện thất bại.");
    } finally {
      setUploadingAvatar(false);
      setTimeout(() => setToast(""), 3000);
    }
  };

  return (
    <View style={st.container}>
      {/* Reusable Shop Header */}
      <ShopHeader
        showLogo
        title="YoFaSo"
        badgeText="Your Fashion, Your Own Soul"
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={st.scrollContent}>
        {user ? (
          /* ================= LOGGED IN USER PROFILE ================= */
          <>
            {/* User Profile Header */}
            <View style={st.profileHeader}>
              <Pressable
                onPress={handlePickAvatar}
                accessibilityRole="button"
                accessibilityLabel="Đổi ảnh đại diện"
                style={st.avatarWrapper}
              >
                {(() => {
                  const avatarUri = user.avatarDirectUrl || (user.avatarUrl ? publicUrl(user.avatarUrl) : null);
                  return avatarUri && !avatarError ? (
                    <Image
                      key={avatarUri}
                      source={{ uri: avatarUri }}
                      style={st.avatarImage}
                      onError={() => setAvatarError(true)}
                    />
                  ) : (
                    <View style={st.avatarCircle}>
                      <Text style={st.avatarInitials}>{getInitials(user.fullName)}</Text>
                    </View>
                  );
                })()}

                {uploadingAvatar ? (
                  <View style={st.avatarLoadingOverlay}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  </View>
                ) : (
                  <View style={st.cameraIconBadge}>
                    <Ionicons name="camera" size={12} color="#FFFFFF" />
                  </View>
                )}
              </Pressable>

              <View style={{ flex: 1 }}>
                <Text style={st.userName}>{user.fullName}</Text>
                <View style={st.profileBadgesRow}>
                  {/* Trạng thái giới tính (icon + text badge) */}
                  <View style={st.genderBadge}>
                    <Ionicons
                      name={
                        user.gender === "NAM"
                          ? "male"
                          : user.gender === "NU"
                          ? "female"
                          : "transgender-outline"
                      }
                      size={11}
                      color={user.gender === "NAM" ? "#2563EB" : user.gender === "NU" ? "#DB2777" : Colors.champagneDeep}
                    />
                    <Text
                      style={[
                        st.genderBadgeText,
                        {
                          color:
                            user.gender === "NAM"
                              ? "#2563EB"
                              : user.gender === "NU"
                              ? "#DB2777"
                              : Colors.champagneDeep,
                        },
                      ]}
                    >
                      {user.gender === "NAM" ? "Nam" : user.gender === "NU" ? "Nữ" : user.gender === "KHAC" ? "Khác" : "Nữ"}
                    </Text>
                  </View>

                  {/* Badge hạng thành viên (icon kim cương đổi màu theo Đồng / Bạc / Vàng / Kim cương) */}
                  {(() => {
                    const tier = getMembershipVisual(user.membership, user.membershipLabel);
                    return (
                      <View
                        accessible
                        accessibilityLabel={`Hội viên ${tier.rankLabel}`}
                        style={[
                          st.membershipBadge,
                          { backgroundColor: tier.bgColor, borderColor: tier.borderColor },
                        ]}
                      >
                        <Ionicons name="diamond" size={11} color={tier.iconColor} />
                        <Text style={[st.membershipBadgeText, { color: tier.textColor }]}>
                          {tier.rankLabel}
                        </Text>
                      </View>
                    );
                  })()}
                </View>
                {user.phone ? (
                  <Text style={st.userPhone}>{user.phone}</Text>
                ) : (
                  <Pressable onPress={() => router.push("/settings")}>
                    <Text style={[st.userPhone, { color: Colors.champagneDeep }]}>
                      Chưa cập nhật SĐT, bổ sung ngay →
                    </Text>
                  </Pressable>
                )}
                <Text style={st.userEmail}>{user.email || "Chưa cập nhật email"}</Text>
                <Pressable onPress={() => router.push("/settings")} style={st.editProfileBtn}>
                  <Text style={st.editProfileText}>Chỉnh sửa hồ sơ</Text>
                </Pressable>
              </View>
            </View>

            {/* VIP Card for Logged In User */}
            {(() => {
              const tier = getMembershipVisual(user.membership, user.membershipLabel);
              const spendablePts = Number(user.loyaltyPoints || 0);
              const tierPts = Number(user.tierPoints ?? spendablePts);
              const convertiblePts = Math.floor(Math.min(500, spendablePts) / 10) * 10;
              const progress = getMembershipProgress(tierPts, user.membership);
              return (
                <View style={st.vipCard}>
                  <View style={st.vipDashedBorder} pointerEvents="none" />
                  <View style={st.vipHeaderRow}>
                    <Text style={st.vipBrandText}>YoFaSo</Text>
                    <View style={st.vipTierBadge}>
                      <Ionicons name="diamond" size={11} color={tier.cardIconColor} />
                      <Text style={st.vipTierText}>
                        {formatMembershipBadge(user.membership, user.membershipLabel)}
                      </Text>
                    </View>
                  </View>
                  <Text style={st.vipTierSub}>
                    {formatMembershipRank(user.membership, user.membershipLabel)} · Thẻ Hội Viên Thân Thiết
                  </Text>

                  <View style={st.pointsBlock}>
                    <Text style={st.pointsNumber}>
                      {spendablePts.toLocaleString("vi-VN")}
                    </Text>
                    <Text style={st.pointsLabel}>Điểm thưởng khả dụng</Text>
                  </View>
                  <Text style={st.pointsEquivText}>
                    {convertiblePts >= 10
                      ? `Đổi tối đa ${convertiblePts} điểm = ${(convertiblePts * 100).toLocaleString("vi-VN")}đ/đơn (bội số 10 điểm)`
                      : "Quy đổi bội số 10 điểm = 1.000đ (tối đa 500 điểm/đơn)"}
                  </Text>

                  <AnimatedProgressBar
                    percent={progress.percent}
                    fillColor={Colors.champagne}
                    trackColor="rgba(255, 255, 255, 0.15)"
                    height={5}
                    borderRadius={2.5}
                    style={{ marginTop: 14 }}
                  />
                  <View style={st.tierProgressLabelsRow}>
                    <Text style={st.tierProgressLeft}>
                      Điểm xét hạng: {tierPts.toLocaleString("vi-VN")} điểm
                    </Text>
                    <Text style={st.tierProgressRight}>{progress.nextHint}</Text>
                  </View>
                </View>
              );
            })()}

            {/* Order Status Strip */}
            <View style={st.orderStripCard}>
              <View style={st.orderStripHeader}>
                <Text style={st.orderStripTitle}>Đơn hàng của tôi</Text>
                <Pressable onPress={() => router.push("/orders")}>
                  <Text style={st.orderStripAllLink}>
                    Xem tất cả ({ordersState.data?.length ?? 0}) →
                  </Text>
                </Pressable>
              </View>

              <View style={st.statusIconsRow}>
                {(() => {
                  const waitingConfirmCount = orders.filter((o) => o.status === "CHO_XAC_NHAN").length;
                  const packingCount = orders.filter((o) => o.status === "DANG_DONG_GOI").length;
                  const shippingCount = orders.filter((o) => o.status === "DANG_GIAO_HANG").length;
                  const pendingReviewCount = orders
                    .filter((o) => o.status === "HOAN_TAT")
                    .reduce((sum, o) => {
                      const lines = Array.isArray(o.items) ? (o.items as any[]) : [];
                      return sum + lines.filter((it) => !it.reviewId).length;
                    }, 0);
                  const cancelReturnCount = orders.filter(
                    (o) => o.status === "DA_HUY" || o.status === "TRA_HANG"
                  ).length;
                  return [
                    { icon: "card-outline" as const, label: "Chờ xác nhận", count: waitingConfirmCount },
                    { icon: "cube-outline" as const, label: "Đang đóng gói", count: packingCount },
                    { icon: "bicycle-outline" as const, label: "Đang giao", count: shippingCount },
                    { icon: "star-outline" as const, label: "Chờ đánh giá", count: pendingReviewCount },
                    { icon: "repeat-outline" as const, label: "Đổi trả / Hủy", count: cancelReturnCount },
                  ];
                })().map((s, idx) => (
                  <ScalePressable key={idx} activeScale={0.92} onPress={() => router.push("/orders")} style={st.statusIconItem}>
                    <View style={st.statusIconCircle}>
                      <Ionicons name={s.icon} size={18} color={Colors.primary} />
                      {s.count > 0 && (
                        <View style={st.statusBadge}>
                          <Text style={st.statusBadgeText}>{s.count}</Text>
                        </View>
                      )}
                    </View>
                    <Text style={st.statusLabelText}>{s.label}</Text>
                  </ScalePressable>
                ))}
              </View>
            </View>

            {/* Menu Groups for Logged In User */}
            <View style={st.menuGroupBlock}>
              <Text style={st.menuGroupHeader}>TIỆN ÍCH THỜI TRANG & AI</Text>
              <View style={st.menuItemsContainer}>
                {[
                  {
                    icon: "shirt-outline" as const,
                    title: "Tủ đồ VTON & Vé O2O Fitting Pass",
                    sub: "Xem lại ảnh ướm thử và mã đối soát quầy",
                    action: () => router.push("/(shop)/wardrobe"),
                  },
                  {
                    icon: "ticket-outline" as const,
                    title: "Kho Voucher & Mã Khuyến Mãi",
                    sub:
                      readyVouchers.length > 0
                        ? `${readyVouchers.length} mã ưu đãi sẵn sàng áp dụng`
                        : "Mã ưu đãi thành viên đã thu thập trong ví",
                    action: () => {
                      setVoucherSheetOpen(true);
                      reloadPromotions();
                    },
                  },
                  {
                    icon: "sparkles-outline" as const,
                    title: "Lịch sử Điểm thưởng & Đổi quà",
                    sub: "Sổ cái tích điểm, đổi giảm giá và hoàn điểm",
                    action: () => void openLoyaltyHistory(),
                  },
                ].map((m, i) => (
                  <ScalePressable key={i} activeScale={0.98} onPress={m.action} style={[st.menuRow, i > 0 && st.menuRowDivider]}>
                    <Ionicons name={m.icon} size={20} color={Colors.champagneDeep} />
                    <View style={{ flex: 1 }}>
                      <Text style={st.menuRowTitle}>{m.title}</Text>
                      <Text style={st.menuRowSub}>{m.sub}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
                  </ScalePressable>
                ))}
              </View>
            </View>

            <View style={st.menuGroupBlock}>
              <Text style={st.menuGroupHeader}>TÀI KHOẢN & HỖ TRỢ</Text>
              <View style={st.menuItemsContainer}>
                {[
                  {
                    icon: "location-outline" as const,
                    title: "Sổ địa chỉ nhận hàng",
                    sub: "Quản lý địa chỉ giao nhận của bạn",
                    action: () => router.push("/addresses"),
                  },
                  {
                    icon: "notifications-outline" as const,
                    title: "Hộp thư thông báo",
                    sub: "Cập nhật đơn hàng và khuyến mãi mới",
                    action: () => router.push("/inbox"),
                  },
                  {
                    icon: "shield-checkmark-outline" as const,
                    title: "Hồ sơ và bảo mật",
                    sub: "Đổi mật khẩu, avatar và thông tin cá nhân",
                    action: () => router.push("/settings"),
                  },
                  {
                    icon: "chatbubble-ellipses-outline" as const,
                    title: "Trung tâm Hỗ trợ & Showroom",
                    sub: "Hotline / Zalo 0795 605 214",
                    action: () => router.push("/support"),
                  },
                  ...(Platform.OS === "android"
                    ? [
                        {
                          icon: "cloud-download-outline" as const,
                          title: "Cập nhật ứng dụng",
                          sub: updateRowSub,
                          highlight: Boolean(availableUpdate),
                          action: () => void handleCheckUpdate(),
                        },
                      ]
                    : []),
                ].map((m, i) => (
                  <ScalePressable key={i} activeScale={0.98} onPress={m.action} style={[st.menuRow, i > 0 && st.menuRowDivider]}>
                    <Ionicons
                      name={m.icon}
                      size={20}
                      color={"highlight" in m && m.highlight ? Colors.champagneDeep : Colors.primary}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={st.menuRowTitle}>{m.title}</Text>
                      <Text
                        style={[
                          st.menuRowSub,
                          "highlight" in m && m.highlight && { color: Colors.champagneDeep, fontFamily: Fonts.sansSemiBold },
                        ]}
                      >
                        {m.sub}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
                  </ScalePressable>
                ))}
              </View>
            </View>

            {/* Logout CTA */}
            <ScalePressable
              accessibilityRole="button"
              accessibilityLabel="Đăng xuất tài khoản"
              onPress={async () => {
                await signOut();
                router.replace("/auth");
              }}
              style={st.logoutBtn}
            >
              <Ionicons name="log-out-outline" size={18} color={Colors.statusDanger} />
              <Text style={st.logoutText}>ĐĂNG XUẤT TÀI KHOẢN</Text>
            </ScalePressable>
          </>
        ) : (
          /* ================= GUEST (KHÁCH VÃNG LAI) VIEW ================= */
          <>
            {/* Guest Welcome Header Card */}
            <View style={st.guestHeaderCard}>
              <View style={st.guestAvatarCircle}>
                <Ionicons name="person-outline" size={34} color={Colors.champagneDeep} />
              </View>
              <Text style={st.guestGreetingTitle}>Chào mừng quý khách đến với YoFaSo</Text>
              <Text style={st.guestGreetingSub}>
                Đăng nhập hoặc tạo tài khoản mới để trải nghiệm đầy đủ các tính năng thử đồ AI VTON, lưu đơn hàng và nhận đặc quyền hội viên.
              </Text>
              <Pressable
                onPress={() => router.push("/auth")}
                style={st.guestLoginPrimaryBtn}
              >
                <Ionicons name="log-in-outline" size={18} color="#FFFFFF" />
                <Text style={st.guestLoginPrimaryText}>ĐĂNG NHẬP / ĐĂNG KÝ NGAY</Text>
              </Pressable>
            </View>

            {/* Luxury Member Privileges Showcase Card */}
            <View style={st.vipCard}>
              <View style={st.vipDashedBorder} pointerEvents="none" />
              <View style={st.vipHeaderRow}>
                <Text style={st.vipBrandText}>YoFaSo Privileges </Text>
                <View style={[st.vipTierBadge, {marginTop: 5}]}>
                  <Ionicons name="sparkles" size={11} color={Colors.champagne} />
                  <Text style={st.vipTierText}>ĐẶC QUYỀN HỘI VIÊN</Text>
                </View>
              </View>
              <Text style={st.vipTierSub}>Những quyền lợi độc quyền khi đăng ký tài khoản</Text>

              <View style={st.guestPerksList}>
                {[
                  {
                    icon: "shirt-outline" as const,
                    title: "Phòng thử đồ ảo AI VTON",
                    desc: "Ướm thử trang phục tức thì lên vóc dáng thực và lưu vào tủ đồ cá nhân.",
                  },
                  {
                    icon: "diamond-outline" as const,
                    title: "Tích điểm & Đổi Voucher giảm giá",
                    desc: "Tích lũy điểm thưởng trên từng đơn hàng để đổi voucher chiết khấu tiền mặt.",
                  },
                  {
                    icon: "cube-outline" as const,
                    title: "Theo dõi đơn hàng thời gian thực",
                    desc: "Quản lý lịch sử mua hàng, tra cứu tiến độ đóng gói và giao hàng tận nơi.",
                  },
                  {
                    icon: "gift-outline" as const,
                    title: "Quà tặng sinh nhật độc quyền",
                    desc: "Tặng ngay voucher giảm 15% trong tháng sinh nhật và tham gia Private Sale.",
                  },
                ].map((perk, i) => (
                  <View key={i} style={st.guestPerkRow}>
                    <View style={st.guestPerkIconWrap}>
                      <Ionicons name={perk.icon} size={18} color={Colors.champagne} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={st.guestPerkTitle}>{perk.title}</Text>
                      <Text style={st.guestPerkDesc}>{perk.desc}</Text>
                    </View>
                  </View>
                ))}
              </View>

              <Pressable onPress={() => router.push("/auth")} style={st.guestJoinCtaBtn}>
                <Text style={st.guestJoinCtaText}>Tham gia hội viên ngay →</Text>
              </Pressable>
            </View>

            {/* Guest Utility & Support Menu */}
            <View style={st.menuGroupBlock}>
              <Text style={st.menuGroupHeader}>THÔNG TIN & DỊCH VỤ CHUNG</Text>
              <View style={st.menuItemsContainer}>
                {[
                  {
                    icon: "call-outline" as const,
                    title: "Tổng đài hỗ trợ khách hàng",
                    sub: "Hotline / Zalo 0795 605 214 (8:00 - 22:00)",
                    action: () => router.push({ pathname: "/support", params: { section: "hotline" } }),
                  },
                  {
                    icon: "business-outline" as const,
                    title: "Hệ thống Showroom YoFaSo",
                    sub: "Tìm cửa hàng & địa chỉ quầy thử đồ gần bạn",
                    action: () => router.push({ pathname: "/support", params: { section: "showroom" } }),
                  },
                  {
                    icon: "refresh-circle-outline" as const,
                    title: "Chính sách đổi trả & Bảo hành O2O",
                    sub: "Đổi trả linh hoạt tại Showroom & Online trong vòng 7 ngày",
                    action: () => router.push({ pathname: "/support", params: { section: "policy" } }),
                  },
                  {
                    icon: "information-circle-outline" as const,
                    title: "Về thương hiệu YoFaSo Shop",
                    sub: "Tiên phong thời trang thông minh tích hợp AI VTON",
                    action: () => router.push({ pathname: "/support", params: { section: "about" } }),
                  },
                  ...(Platform.OS === "android"
                    ? [
                        {
                          icon: "cloud-download-outline" as const,
                          title: "Cập nhật ứng dụng",
                          sub: updateRowSub,
                          highlight: Boolean(availableUpdate),
                          action: () => void handleCheckUpdate(),
                        },
                      ]
                    : []),
                ].map((m, i) => (
                  <Pressable key={i} onPress={m.action} style={[st.menuRow, i > 0 && st.menuRowDivider]}>
                    <Ionicons
                      name={m.icon}
                      size={20}
                      color={"highlight" in m && m.highlight ? Colors.champagneDeep : Colors.primary}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={st.menuRowTitle}>{m.title}</Text>
                      <Text
                        style={[
                          st.menuRowSub,
                          "highlight" in m && m.highlight && { color: Colors.champagneDeep, fontFamily: Fonts.sansSemiBold },
                        ]}
                      >
                        {m.sub}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
                  </Pressable>
                ))}
              </View>
            </View>
          </>
        )}

        <Text style={st.footerVersionText}>
          YoFaSo Shop Mobile v{installedVersion.versionName} · Powered by Vision AI  Trải nghiệm thời trang thông minh tích hợp AI VTON
        </Text>
      
      </ScrollView>

      {/* Kho Voucher & Mã Khuyến Mãi Sheet */}
      <Sheet
        visible={voucherSheetOpen}
        onClose={() => setVoucherSheetOpen(false)}
        title="Kho Voucher & Mã Khuyến Mãi"
        headerExtra={
          <SlidingTabs
            options={[
              { id: "ALL" as const, label: `Tất cả (${userVouchers.length})` },
              { id: "READY" as const, label: `Sẵn sàng (${readyVouchers.length})` },
              { id: "USED" as const, label: `Đã dùng (${usedVouchers.length})` },
            ]}
            value={voucherTab}
            onChange={setVoucherTab}
            variant="obsidian"
            textStyle={{ fontSize: 11.5 }}
          />
        }
        scrollable={false}
      >
        <ScrollView
          showsVerticalScrollIndicator={true}
          style={st.voucherSheetScrollContainer}
          contentContainerStyle={st.voucherSheetList}
          nestedScrollEnabled={true}
        >
          {promotionsState.loading && !promotionsState.data ? (
            <View style={{ paddingVertical: 28, alignItems: "center", gap: 8 }}>
              <ActivityIndicator color={Colors.champagneDeep} />
              <Text style={{ fontSize: 12, fontFamily: "Jakarta", color: Colors.textMuted }}>
                Đang đồng bộ kho voucher…
              </Text>
            </View>
          ) : displayedVouchers.length === 0 ? (
            <View style={{ paddingVertical: 28, alignItems: "center", gap: 8, paddingHorizontal: 16 }}>
              <Ionicons name="ticket-outline" size={30} color={Colors.champagneDeep} />
              <Text style={{ fontSize: 13.5, fontFamily: "JakartaSemiBold", color: Colors.primary, textAlign: "center" }}>
                {voucherTab === "USED"
                  ? "Chưa có mã ưu đãi nào đã sử dụng"
                  : voucherTab === "READY"
                  ? "Chưa có mã sẵn sàng áp dụng ngay"
                  : "Ví voucher của bạn đang trống"}
              </Text>
              <Text style={{ fontSize: 12, fontFamily: "Jakarta", color: Colors.textMuted, textAlign: "center" }}>
                {voucherTab === "USED"
                  ? "Các mã đã hoàn tất thanh toán trên đơn hàng sẽ hiển thị tại đây."
                  : "Ghé Trạm Thu Thập Voucher ở mục Khám phá để lưu thêm mã ưu đãi."}
              </Text>
              {voucherTab !== "USED" && (
                <Pressable
                  onPress={() => {
                    setVoucherSheetOpen(false);
                    router.push("/(shop)");
                  }}
                  style={[st.voucherUseBtn, { marginTop: 4, paddingHorizontal: 16 }]}
                >
                  <Text style={st.voucherUseBtnText}>Săn voucher ngay</Text>
                </Pressable>
              )}
            </View>
          ) : (
            displayedVouchers.map((v) => {
              const isUsed = v.used && !v.isOrderProcessing;
              const isProcessing = v.used && v.isOrderProcessing;
              const isPaused = v.status !== "DANG_DIEN_RA";
              const isIneligible = !v.eligible && !v.used;
              const isPercent = v.type === "PHAN_TRAM";
              const isShipping = v.type === "MIEN_PHI_VAN_CHUYEN";

              const percentUsed = v.usedPercent;
              const isSoldOut = percentUsed >= 100;
              const isDisabled = isPaused || isUsed || isProcessing || isSoldOut || isIneligible;

              return (
                <View
                  key={v.code}
                  style={[
                    st.voucherWalletCard,
                    (isPaused || isUsed || isProcessing || isIneligible) && st.voucherWalletCardPaused,
                  ]}
                >
                  {/* Left Coupon Badge */}
                  <View
                    style={[
                      st.voucherWalletLeft,
                      isShipping && { backgroundColor: "#ECFDF5" },
                      (isUsed || isProcessing || isIneligible) && { backgroundColor: "#F1F5F9" },
                    ]}
                  >
                    <Ionicons
                      name={isShipping ? "car-outline" : isPercent ? "pricetag-outline" : "cash-outline"}
                      size={20}
                      color={
                        isUsed || isProcessing || isIneligible
                          ? Colors.textMuted
                          : isShipping
                          ? Colors.statusSuccess
                          : Colors.champagneDeep
                      }
                    />
                    <Text
                      style={[
                        st.voucherWalletType,
                        isShipping && { color: Colors.statusSuccess },
                        (isUsed || isProcessing || isIneligible) && { color: Colors.textMuted },
                      ]}
                    >
                      {isShipping ? "FREESHIP" : isPercent ? "GIẢM %" : "TIỀN MẶT"}
                    </Text>
                  </View>

                  {/* Middle Info */}
                  <View style={st.voucherWalletMid}>
                    <Text style={st.voucherWalletTitle} numberOfLines={1}>
                      {v.name}
                    </Text>
                    <Text style={st.voucherWalletDiscount}>
                      {isShipping
                        ? `Miễn phí vận chuyển ${formatVND(v.value || 30000)}`
                        : isPercent
                        ? `Giảm ${v.value}% ${v.maxDiscount ? `(tối đa ${formatVND(v.maxDiscount)})` : ""}`
                        : `Giảm ${formatVND(v.value)}`}
                    </Text>
                    <Text style={st.voucherWalletCondition}>
                      {v.minimumTotal > 0 ? `Đơn tối thiểu: ${formatVND(v.minimumTotal)}` : "Áp dụng cho mọi đơn hàng"}
                    </Text>

                    <View style={st.voucherWalletMetaRow}>
                      <Text style={st.voucherWalletDate}>
                        HSD: {v.startsAt} - {v.expiresAt}
                      </Text>
                    </View>

                    {/* Real usage progress bar from KhuyenMai.SoLuongDaDung / SoLuongPhatHanh */}
                    <View style={st.shopeeUsageRow}>
                      <View style={st.shopeeTrack}>
                        <View
                          style={[
                            st.shopeeFill,
                            { width: `${percentUsed}%` },
                            percentUsed >= 85 && { backgroundColor: "#EF4444" },
                          ]}
                        />
                      </View>
                      <Text style={[st.shopeeText, percentUsed >= 85 && { color: "#EF4444" }]}>
                        {isSoldOut ? "Hết 100%" : `Đã dùng ${percentUsed}%`}
                      </Text>
                    </View>

                    {isUsed && (
                      <Text style={st.voucherUsedOrderText}>
                        ✓ Đã dùng{v.usedOrderId ? ` cho đơn ${v.usedOrderId}` : ""}
                      </Text>
                    )}
                    {isProcessing && (
                      <Text style={[st.voucherUsedOrderText, { color: Colors.champagneDeep }]}>
                        ⏳ Đang áp dụng{v.usedOrderId ? ` cho đơn ${v.usedOrderId}` : ""}
                      </Text>
                    )}
                    {isIneligible && v.ineligibleReason && (
                      <Text style={[st.voucherUsedOrderText, { color: Colors.champagneDeep }]}>
                        {v.ineligibleReason}
                      </Text>
                    )}
                  </View>

                  {/* Right Action */}
                  <View style={st.voucherWalletRight}>
                    <View style={st.voucherCodeBadge}>
                      <Text style={st.voucherCodeText}>{v.code}</Text>
                    </View>
                    <Pressable
                      disabled={isDisabled}
                      onPress={() => {
                        setVoucherSheetOpen(false);
                        setToast(`Đã chọn mã ${v.code}`);
                        setTimeout(() => setToast(""), 2000);
                        router.push({
                          pathname: "/cart",
                          params: { voucher: v.code },
                        });
                      }}
                      style={[
                        st.voucherUseBtn,
                        isDisabled && st.voucherUseBtnDisabled,
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          st.voucherUseBtnText,
                          isDisabled && { color: Colors.textMuted },
                        ]}
                      >
                        {isUsed
                          ? "Đã dùng"
                          : isProcessing
                          ? "Đang xử lý"
                          : isSoldOut
                          ? "Hết lượt"
                          : isPaused
                          ? "Tạm dừng"
                          : isIneligible
                          ? "Chưa đủ ĐK"
                          : "Dùng ngay"}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </Sheet>

      {/* Loyalty History Sheet (GET /api/v1/me/loyalty-history) */}
      <Sheet
        visible={loyaltySheetOpen}
        onClose={() => setLoyaltySheetOpen(false)}
        title="Lịch sử Điểm thưởng"
      >
        <ScrollView style={{ maxHeight: 440 }} contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
          {loadingHistory ? (
            <View style={{ paddingVertical: 28, alignItems: "center", gap: 8 }}>
              <ActivityIndicator color={Colors.champagneDeep} />
              <Text style={{ fontSize: 12, fontFamily: "Jakarta", color: Colors.textMuted }}>
                Đang tải sổ cái điểm thưởng…
              </Text>
            </View>
          ) : loyaltyHistory.length === 0 ? (
            <View style={{ paddingVertical: 28, alignItems: "center", gap: 6 }}>
              <Ionicons name="sparkles-outline" size={28} color={Colors.champagneDeep} />
              <Text style={{ fontSize: 13, fontFamily: "JakartaSemiBold", color: Colors.primary }}>
                Chưa có giao dịch điểm thưởng
              </Text>
              <Text style={{ fontSize: 12, fontFamily: "Jakarta", color: Colors.textMuted, textAlign: "center" }}>
                Mua sắm mỗi 10.000đ nhận 1 điểm · Đổi bội số 10 điểm = 1.000đ giảm trực tiếp vào đơn hàng.
              </Text>
            </View>
          ) : (
            loyaltyHistory.map((row, idx) => {
              const delta = Number(row.delta ?? 0);
              const isPositive = delta >= 0;
              const typeMap: Record<string, string> = {
                CONG_MUA_HANG: "Tích điểm mua hàng",
                DOI_GIAM_GIA: "Đổi điểm giảm giá",
                HOAN_DOI_DIEM: "Hoàn điểm đã đổi",
                THU_HOI_CONG_DIEM: "Thu hồi điểm đã cộng",
              };
              const label = row.typeLabel || (row.type ? typeMap[row.type] : "") || "Biến động điểm";
              const formattedDate = row.createdAt
                ? new Date(String(row.createdAt).replace(" ", "T")).toLocaleString("vi-VN")
                : "";
              return (
                <View
                  key={row.id || `lh-${idx}`}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    padding: 12,
                    borderRadius: Radii.md,
                    borderWidth: 1,
                    borderColor: Colors.borderHairline,
                    backgroundColor: Colors.surface,
                  }}
                >
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: isPositive ? "#ECFDF5" : "#FEF2F2",
                    }}
                  >
                    <Ionicons
                      name={isPositive ? "arrow-up-circle" : "arrow-down-circle"}
                      size={18}
                      color={isPositive ? Colors.statusSuccess : Colors.statusDanger}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontFamily: "JakartaSemiBold", color: Colors.primary }}>
                      {label}
                    </Text>
                    {!!(row.note || row.orderId) && (
                      <Text style={{ fontSize: 11.5, fontFamily: "Jakarta", color: Colors.textSecondary, marginTop: 2 }}>
                        {row.note || `Đơn hàng #${row.orderId}`}
                      </Text>
                    )}
                    <Text style={{ fontSize: 10.5, fontFamily: "Jakarta", color: Colors.textMuted, marginTop: 2 }}>
                      {formattedDate}
                      {row.balanceAfter !== undefined ? ` · Số dư: ${Number(row.balanceAfter).toLocaleString("vi-VN")} điểm` : ""}
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontSize: 14,
                      fontFamily: "Mono",
                      fontWeight: "700",
                      color: isPositive ? Colors.statusSuccess : Colors.statusDanger,
                    }}
                  >
                    {isPositive ? `+${delta}` : String(delta)}
                  </Text>
                </View>
              );
            })
          )}
        </ScrollView>
      </Sheet>

      {/* Toast Feedback */}
      <AnimatedToast message={toast} tone="info" position="top" offset={52} />
    </View>
  );
});

const st = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  scrollContent: {
    padding: 18,
    paddingTop: 16,
    paddingBottom: 110,
    gap: 16,
  },
  headerSettingsBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.borderHairline,
  },
  profileHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  avatarWrapper: {
    width: 72,
    height: 72,
    borderRadius: 36,
    padding: 2,
    borderWidth: 2,
    borderColor: Colors.champagne,
    position: "relative",
  },
  avatarCircle: {
    width: "100%",
    height: "100%",
    borderRadius: 34,
    backgroundColor: Colors.champagneSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: {
    fontSize: 22,
    fontFamily: "Editorial",
    color: Colors.champagneDeep,
  },
  cameraIconBadge: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    borderWidth: 2,
    borderColor: Colors.canvas,
    alignItems: "center",
    justifyContent: "center",
  },
  userName: {
    fontSize: 20,
    fontFamily: "Editorial",
    color: Colors.primary,
    letterSpacing: -0.3,
  },
  userPhone: {
    fontSize: 12,
    fontFamily: "Mono",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  userEmail: {
    fontSize: 12,
    fontFamily: "Jakarta",
    color: Colors.textMuted,
  },
  editProfileBtn: {
    alignSelf: "flex-start",
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    backgroundColor: Colors.surface,
  },
  editProfileText: {
    fontSize: 11,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  profileBadgesRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
    marginBottom: 2,
  },
  genderBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radii.full,
    backgroundColor: Colors.canvas,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
  },
  genderBadgeText: {
    fontSize: 10,
    fontFamily: Fonts.sansSemiBold,
  },
  membershipBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radii.full,
    borderWidth: 1,
  },
  membershipBadgeText: {
    fontSize: 10,
    fontFamily: Fonts.sansSemiBold,
  },
  vipCard: {
    backgroundColor: Colors.primary,
    borderRadius: Radii.xl,
    padding: 20,
    position: "relative",
    borderWidth: 1,
    borderColor: Colors.champagne,
    ...Shadows.dock,
  },
  vipDashedBorder: {
    position: "absolute",
    top: 6,
    left: 6,
    right: 6,
    bottom: 6,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "rgba(197, 168, 128, 0.25)",
  },
  vipHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  vipBrandText: {
    fontSize: 20,
    fontFamily: "Editorial",
    color: Colors.champagne,
  },
  vipTierBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.6)",
  },
  vipTierText: {
    fontSize: 6.5,
    fontFamily: "Mono",
    color: Colors.champagne,
    letterSpacing: 1.2,
  },
  vipTierSub: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: "rgba(255, 255, 255, 0.6)",
    marginTop: 2,
  },
  pointsBlock: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    marginTop: 14,
  },
  pointsNumber: {
    fontSize: 28,
    fontFamily: "Mono",
    fontWeight: "700",
    color: "#FFFFFF",
  },
  pointsLabel: {
    fontSize: 12.5,
    fontFamily: "Jakarta",
    color: "rgba(255, 255, 255, 0.75)",
  },
  pointsEquivText: {
    fontSize: 11,
    fontFamily: "Mono",
    color: Colors.champagne,
    marginTop: 2,
  },
  tierProgressTrack: {
    height: 5,
    backgroundColor: "rgba(255, 255, 255, 0.15)",
    borderRadius: 2.5,
    marginTop: 14,
    overflow: "hidden",
  },
  tierProgressFill: {
    height: "100%",
    backgroundColor: Colors.champagne,
  },
  tierProgressLabelsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 5,
  },
  tierProgressLeft: {
    fontSize: 10,
    fontFamily: "Mono",
    color: "rgba(255, 255, 255, 0.6)",
  },
  tierProgressRight: {
    fontSize: 10,
    fontFamily: "Jakarta",
    color: "rgba(255, 255, 255, 0.6)",
  },
  orderStripCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 16,
    gap: 14,
    ...Shadows.dock,
  },
  orderStripHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  orderStripTitle: {
    fontSize: 15,
    fontFamily: "Editorial",
    color: Colors.primary,
  },
  orderStripAllLink: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: Colors.textSecondary,
  },
  statusIconsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  statusIconItem: {
    alignItems: "center",
    width: 60,
    gap: 4,
  },
  statusIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  statusBadge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: Colors.statusDanger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  statusBadgeText: {
    fontSize: 9,
    fontFamily: "Mono",
    color: "#FFFFFF",
    fontWeight: "700",
  },
  statusLabelText: {
    fontSize: 10,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    textAlign: "center",
    lineHeight: 12,
  },
  menuGroupBlock: {
    gap: 6,
  },
  menuGroupHeader: {
    fontSize: 10.5,
    fontFamily: "Mono",
    color: Colors.textMuted,
    letterSpacing: 1.2,
    marginLeft: 4,
  },
  menuItemsContainer: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    overflow: "hidden",
    ...Shadows.dock,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
  },
  menuRowDivider: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderHairline,
  },
  menuRowTitle: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  menuRowSub: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  logoutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 48,
    borderRadius: Radii.md,
    backgroundColor: Colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    marginTop: 6,
  },
  logoutText: {
    fontSize: 12.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.statusDanger,
    letterSpacing: 0.5,
  },
  footerVersionText: {
    fontSize: 10.5,
    fontFamily: "Mono",
    color: Colors.textMuted,
    textAlign: "center",
    marginTop: 8,
    lineHeight: 15,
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
  avatarImage: {
    width: "100%",
    height: "100%",
    borderRadius: 34,
  },
  avatarLoadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0, 0, 0, 0.4)",
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  guestHeaderCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.xl,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 24,
    alignItems: "center",
    ...Shadows.dock,
  },
  guestAvatarCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: Colors.champagneSubtle,
    borderWidth: 2,
    borderColor: Colors.champagne,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  guestGreetingTitle: {
    fontSize: 18,
    fontFamily: "Editorial",
    color: Colors.primary,
    textAlign: "center",
    marginBottom: 6,
  },
  guestGreetingSub: {
    fontSize: 12.5,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    textAlign: "center",
    lineHeight: 18,
    marginBottom: 18,
    paddingHorizontal: 8,
  },
  guestLoginPrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    paddingHorizontal: 22,
    paddingVertical: 13,
    borderRadius: Radii.full,
    width: "100%",
    ...Shadows.md,
  },
  guestLoginPrimaryText: {
    fontSize: 12.5,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
    letterSpacing: 0.6,
  },
  guestPerksList: {
    marginTop: 16,
    gap: 12,
  },
  guestPerkRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  guestPerkIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(197, 168, 128, 0.15)",
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.35)",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  guestPerkTitle: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
  },
  guestPerkDesc: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: "rgba(255, 255, 255, 0.7)",
    marginTop: 2,
    lineHeight: 15,
  },
  guestJoinCtaBtn: {
    marginTop: 16,
    alignSelf: "center",
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: Radii.full,
    backgroundColor: "rgba(197, 168, 128, 0.2)",
    borderWidth: 1,
    borderColor: Colors.champagne,
  },
  guestJoinCtaText: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagne,
  },
  voucherSheetTabsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 4,
  },
  voucherSheetTab: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: Radii.full,
    backgroundColor: Colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
  },
  voucherSheetTabActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  voucherSheetTabText: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: Colors.textSecondary,
  },
  voucherSheetTabTextActive: {
    color: "#FFFFFF",
  },
  voucherSheetScrollContainer: {
    maxHeight: 500,
  },
  voucherSheetList: {
    gap: 12,
    paddingBottom: 28,
  },
  voucherWalletCard: {
    flexDirection: "row",
    backgroundColor: Colors.surface,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.35)",
    overflow: "hidden",
    ...Shadows.dock,
  },
  voucherWalletCardPaused: {
    opacity: 0.65,
    backgroundColor: "#F8FAFC",
  },
  voucherWalletLeft: {
    width: 65,
    backgroundColor: "#FAF7F2",
    alignItems: "center",
    justifyContent: "center",
    padding: 8,
    borderRightWidth: 1,
    borderRightColor: Colors.borderHairline,
    borderStyle: "dashed",
  },
  voucherWalletType: {
    fontSize: 8.5,
    fontFamily: "Mono",
    color: Colors.champagneDeep,
    fontWeight: "700",
    marginTop: 4,
  },
  voucherWalletMid: {
    flex: 1,
    padding: 10,
    justifyContent: "center",
    gap: 2,
  },
  voucherWalletTitle: {
    fontSize: 12.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  voucherWalletDiscount: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  voucherWalletCondition: {
    fontSize: 10.5,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
  },
  voucherWalletMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  voucherWalletDate: {
    fontSize: 9.5,
    fontFamily: "Mono",
    color: Colors.textMuted,
  },
  voucherUsedOrderText: {
    fontSize: 9.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
    marginTop: 2,
  },
  shopeeUsageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 3,
  },
  shopeeTrack: {
    flex: 1,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#F1F5F9",
    overflow: "hidden",
  },
  shopeeFill: {
    height: "100%",
    borderRadius: 3,
    backgroundColor: Colors.champagneDeep,
  },
  shopeeText: {
    fontSize: 9.5,
    fontFamily: "Jakarta",
    color: Colors.textMuted,
  },
  voucherWalletRight: {
    width: 104,
    alignItems: "center",
    justifyContent: "center",
    padding: 6,
    borderLeftWidth: 1,
    borderLeftColor: Colors.borderHairline,
    gap: 6,
  },
  voucherCodeBadge: {
    backgroundColor: Colors.surfaceMuted,
    paddingVertical: 3,
    paddingHorizontal: 6,
    borderRadius: Radii.sm,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    alignItems: "center",
    maxWidth: 96,
  },
  voucherCodeText: {
    fontSize: 10,
    fontFamily: "Mono",
    color: Colors.primary,
    fontWeight: "700",
    textAlign: "center",
  },
  voucherUseBtn: {
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: Radii.sm,
    backgroundColor: Colors.primary,
    minWidth: 82,
    alignItems: "center",
    justifyContent: "center",
  },
  voucherUseBtnDisabled: {
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: Colors.borderHairline,
  },
  voucherUseBtnText: {
    fontSize: 11,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
    textAlign: "center",
  },
});

