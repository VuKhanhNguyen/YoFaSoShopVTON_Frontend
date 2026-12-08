import { memo, useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Page, Product, Row } from "@/lib/models";
import { Colors, Radii, Shadows } from "@/constants/theme";
import { EditorialImages, formatVND } from "@/lib/catalog-data";
import { ShopHeader } from "./ShopHeader";
import { ProductCard, mapApiProduct, type UnifiedProduct } from "./ProductCard";
import { AnimatedToast, ScalePressable, SlidingTabs } from "./MotionPrimitives";
import { EditorialRepSkeleton, ProductGridSkeleton, SmartImage } from "./Skeleton";

const EDITORIAL_GENDER_TABS = [
  { id: "NU" as const, label: "👗 Thời trang Nữ" },
  { id: "NAM" as const, label: "👔 Thời trang Nam" },
];

type VoucherCategory = "ALL" | "NEW" | "SHIPPING" | "VTON" | "VIP";

interface ExplorePromo {
  code: string;
  name: string;
  type: string;
  value: number;
  minimumTotal: number;
  expiresAt: string;
  usedPercent: number;
  collected: boolean;
  used: boolean;
  isOrderProcessing: boolean;
  audience: string;
  category: Exclude<VoucherCategory, "ALL">;
  tag: string;
}

function formatPromoDate(raw: unknown): string {
  if (!raw) return "—";
  const m = String(raw).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(raw);
}

function mapApiPromotion(r: Row): ExplorePromo {
  const code = String(r.code || "");
  const type = String(r.type || "TIEN_MAT_TRUC_TIEP");
  const audience = String(r.audience || "PUBLIC");
  const quantity = Number(r.quantity ?? 0);
  const usedCount = Number(r.usedCount ?? 0);
  const usedPercent =
    r.usedPercent !== undefined && r.usedPercent !== null
      ? Number(r.usedPercent)
      : quantity > 0
      ? Math.min(100, Math.round((usedCount / quantity) * 100))
      : 0;

  let category: Exclude<VoucherCategory, "ALL"> = "NEW";
  let tag = "Ưu đãi hot";
  if (type === "MIEN_PHI_VAN_CHUYEN") {
    category = "SHIPPING";
    tag = "Freeship";
  } else if (audience === "VTON" || code.toUpperCase().includes("VTON")) {
    category = "VTON";
    tag = "Đặc quyền VTON";
  } else if (audience === "VIP" || audience === "BIRTHDAY") {
    category = "VIP";
    tag = audience === "BIRTHDAY" ? "Sinh nhật" : "Hội viên VIP";
  } else if (audience === "FIRST_ORDER") {
    category = "NEW";
    tag = "Đơn đầu tiên";
  }

  return {
    code,
    name: String(r.name || code),
    type,
    value: Number(r.value ?? 0),
    minimumTotal: Number(r.minimumTotal ?? 0),
    expiresAt: formatPromoDate(r.expiresAt),
    usedPercent,
    collected: Boolean(r.collected),
    used: Boolean(r.used),
    isOrderProcessing: Boolean(r.isOrderProcessing),
    audience,
    category,
    tag,
  };
}

export const Explore = memo(function Explore() {
  const reducedMotion = useReducedMotion();
  const { user } = useSession();
  // Quick Search input in Explore header
  const [q, setQ] = useState("");

  // Editorial tab: Women vs Men
  const [editorialTab, setEditorialTab] = useState<"NU" | "NAM">("NU");

  // Voucher programs collection state (backed by real /promotions & /promotions/{code}/collect)
  const [voucherCategory, setVoucherCategory] = useState<VoucherCategory>("ALL");
  const [promotions, setPromotions] = useState<ExplorePromo[]>([]);
  const [promosLoading, setPromosLoading] = useState(true);
  const [collectingCode, setCollectingCode] = useState<string | null>(null);
  const [exploreToast, setExploreToast] = useState("");

  const showExploreToast = useCallback((msg: string) => {
    setExploreToast(msg);
    setTimeout(() => setExploreToast(""), 2400);
  }, []);

  const handleCollectVoucher = async (promo: ExplorePromo) => {
    if (promo.used || promo.collected || collectingCode === promo.code) return;
    if (!user) {
      showExploreToast("Vui lòng đăng nhập để lưu mã ưu đãi vào ví.");
      router.push("/auth");
      return;
    }
    setCollectingCode(promo.code);
    try {
      await api(`/promotions/${encodeURIComponent(promo.code)}/collect`, "POST");
      setPromotions((prev) =>
        prev.map((item) => (item.code === promo.code ? { ...item, collected: true } : item)),
      );
      showExploreToast(`Đã lưu mã ${promo.code} vào Kho Voucher của bạn!`);
    } catch (err) {
      showExploreToast(err instanceof Error ? err.message : "Không thể lưu mã ưu đãi lúc này.");
    } finally {
      setCollectingCode(null);
    }
  };

  // Explore featured data lists
  const [newestItems, setNewestItems] = useState<UnifiedProduct[]>([]);
  const [womenItems, setWomenItems] = useState<UnifiedProduct[]>([]);
  const [menItems, setMenItems] = useState<UnifiedProduct[]>([]);
  const [bestSellerItems, setBestSellerItems] = useState<UnifiedProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Fetch Explore data from Catalog & Promotions APIs
  const fetchExploreData = useCallback(async () => {
    try {
      const [newestRes, womenRes, menRes, bestSellerRes, promosRes] = await Promise.allSettled([
        api<Page<Product>>("/catalog/products?sort=newest&limit=6"),
        api<Page<Product>>("/catalog/products?gender=NU&limit=3"),
        api<Page<Product>>("/catalog/products?gender=NAM&limit=3"),
        api<Page<Product>>("/catalog/products?sort=best_selling&limit=4"),
        api<Row[]>("/promotions?channel=ONLINE"),
      ]);

      if (newestRes.status === "fulfilled" && newestRes.value?.items) {
        setNewestItems(newestRes.value.items.map((p, i) => mapApiProduct(p, i)));
      }
      if (womenRes.status === "fulfilled" && womenRes.value?.items) {
        setWomenItems(womenRes.value.items.map((p, i) => mapApiProduct(p, i)));
      }
      if (menRes.status === "fulfilled" && menRes.value?.items) {
        setMenItems(menRes.value.items.map((p, i) => mapApiProduct(p, i)));
      }
      if (bestSellerRes.status === "fulfilled" && bestSellerRes.value?.items) {
        setBestSellerItems(bestSellerRes.value.items.map((p, i) => mapApiProduct(p, i)));
      }
      if (promosRes.status === "fulfilled" && Array.isArray(promosRes.value)) {
        setPromotions(promosRes.value.map(mapApiPromotion));
      }
    } catch {
      // Retain existing items if any network interruption occurs
    } finally {
      setLoading(false);
      setPromosLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchExploreData();
  }, [fetchExploreData, user?.userId]);

  useFocusEffect(
    useCallback(() => {
      void api<Row[]>("/promotions?channel=ONLINE")
        .then((rows) => {
          if (Array.isArray(rows)) setPromotions(rows.map(mapApiPromotion));
        })
        .catch(() => {})
        .finally(() => setPromosLoading(false));
    }, []),
  );

  const handleRefresh = () => {
    setRefreshing(true);
    fetchExploreData();
  };

  const handleOpenProduct = useCallback((item: UnifiedProduct) => {
    router.push({
      pathname: "/product/[id]",
      params: { id: item.id },
    });
  }, []);

  const handleTryOnProduct = useCallback((item: UnifiedProduct) => {
    router.push({
      pathname: "/try-on",
      params: {
        productId: item.id,
        category: item.vtonCategory,
        gender: item.gender,
      },
    });
  }, []);

  const handleNavigateToCatalog = (opts?: {
    gender?: string;
    sort?: string;
    category?: string;
    q?: string;
  }) => {
    router.push({
      pathname: "/(shop)/catalog",
      params: {
        gender: opts?.gender || "all",
        sort: opts?.sort || "newest",
        category: opts?.category || "all",
        q: opts?.q || "",
      },
    });
  };

  return (
    <View style={st.container}>
      {/* Sticky Header with Logo & Search */}
      <ShopHeader showLogo badgeText="Your Fashion, Your Own Soul">
        <View style={st.searchBarRow}>
          <View style={[st.searchPill, { flex: 1 }]}>
            <Ionicons name="search" size={17} color={Colors.textMuted} />
            <TextInput
              placeholder="Tìm áo vest, sơ mi, đầm lụa, mã màu..."
              placeholderTextColor={Colors.textMuted}
              value={q}
              onChangeText={setQ}
              onSubmitEditing={() => {
                handleNavigateToCatalog({ q });
              }}
              style={st.searchInput}
              returnKeyType="search"
            />
            {q ? (
              <Pressable onPress={() => setQ("")}>
                <Ionicons name="close-circle" size={18} color={Colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </ShopHeader>

      {/* Scrollable Editorial Discover Content */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={st.exploreContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={Colors.champagneDeep}
            colors={[Colors.champagneDeep]}
          />
        }
      >
        {/* Asymmetric Hero Lookbook Card */}
        <View style={st.heroCard}>
          <Image
            source={EditorialImages.hero}
            style={st.heroImage}
            resizeMode="cover"
          />
          <View style={st.heroTagBadge}>
            <Text style={st.heroTagText}>N°01 / SS26</Text>
          </View>

          <View style={st.heroGlassBox}>
            <Text style={st.heroCollectionSubtitle}>BỘ SƯU TẬP 2026</Text>
            <Text style={st.heroCollectionTitle}>Form dáng chuẩn VTON</Text>
            <Text style={st.heroCollectionDesc}>
              Trải nghiệm ướm thử trang phục ảo theo số đo thực tế của cơ thể bạn.
            </Text>
            <ScalePressable
              accessibilityRole="button"
              accessibilityLabel="Ướm thử vào bạn"
              onPress={() =>
                router.push({
                  pathname: "/try-on",
                  params: {
                    productId: newestItems[0]?.id,
                    category: "upper_body",
                  },
                })
              }
              style={st.heroCtaBtn}
            >
              <Text style={st.heroCtaText}>Ướm thử vào bạn</Text>
              <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
            </ScalePressable>
          </View>
        </View>

        {/* AI VTON Unlock Offer Banner (matches backend VTON100 & Combo -5% rules) */}
        <ScalePressable
          activeScale={0.98}
          accessibilityRole="button"
          accessibilityLabel="Thử đồ AI VTON để mở khóa voucher VTON100 và Combo -5%"
          onPress={() =>
            router.push({
              pathname: "/try-on",
              params: {
                productId: newestItems[0]?.id,
                category: "upper_body",
              },
            })
          }
          style={st.stylistCard}
        >
          <View style={st.stylistTopRow}>
            <View style={st.stylistTitleRow}>
              <View style={st.stylistIconCircle}>
                <Ionicons name="sparkles" size={14} color={Colors.champagneDeep} />
              </View>
              <Text numberOfLines={1} style={st.stylistCardTitle}>
                Thử đồ AI VTON & Nhận ưu đãi
              </Text>
            </View>

            <View style={st.activateProfilePill}>
              <Text style={st.activateProfileText}>Thử đồ ngay</Text>
              <Ionicons name="chevron-forward" size={12} color={Colors.champagneDeep} />
            </View>
          </View>

          <Text style={st.stylistCardSubtitle}>
            Hoàn tất 1 phiên thử đồ AI VTON để mở khóa voucher{" "}
            <Text style={{ fontFamily: "JakartaSemiBold", color: Colors.primary }}>VTON100 (-100K)</Text>{" "}
            & ưu đãi{" "}
            <Text style={{ fontFamily: "JakartaSemiBold", color: Colors.primary }}>Combo VTON -5%</Text>.
          </Text>
        </ScalePressable>

        {/* TRẠM THU THẬP VOUCHER & ƯU ĐÃI (Chương trình thu thập voucher đa năng) */}
        <View style={st.voucherSection}>
          <View style={st.sectionHeaderExplore}>
            <View style={st.sectionTitleRow}>
              <Ionicons name="ticket-outline" size={17} color={Colors.champagneDeep} />
              <View>
                <Text style={st.exploreSectionTitle}>Trạm Thu Thập Voucher & Săn Ưu Đãi</Text>
                <Text style={st.exploreSectionSub}>
                  Thu thập mã giảm giá để tự động lưu vào Kho Voucher của bạn
                </Text>
              </View>
            </View>
          </View>

          {/* Area / Program Category Filter Tabs */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={st.voucherProgramTabs}
          >
            {[
              { id: "ALL" as const, label: "Tất cả" },
              { id: "NEW" as const, label: "🎁 Chào bạn mới" },
              { id: "SHIPPING" as const, label: "🚚 Freeship" },
              { id: "VTON" as const, label: "👗 Đặc quyền VTON" },
              { id: "VIP" as const, label: "👑 Hội viên VIP" },
            ].map((p) => {
              const active = voucherCategory === p.id;
              return (
                <Pressable
                  key={p.id}
                  onPress={() => setVoucherCategory(p.id)}
                  style={[st.voucherProgramPill, active && st.voucherProgramPillActive]}
                >
                  <Text style={[st.voucherProgramText, active && st.voucherProgramTextActive]}>
                    {p.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Voucher Carousel (real DB promotions from GET /api/v1/promotions) */}
          {(() => {
            const visiblePromos = promotions.filter(
              (v) => voucherCategory === "ALL" || v.category === voucherCategory,
            );
            if (promosLoading && promotions.length === 0) {
              return (
                <View style={{ paddingVertical: 18, alignItems: "center" }}>
                  <ActivityIndicator size="small" color={Colors.champagneDeep} />
                </View>
              );
            }
            if (visiblePromos.length === 0) {
              return (
                <Text style={[st.exploreSectionSub, { paddingVertical: 8 }]}>
                  Chưa có mã khuyến mãi đang diễn ra trong nhóm này.
                </Text>
              );
            }
            return (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={st.voucherScroll}
              >
                {visiblePromos.map((v) => {
                  const isUsed = v.used && !v.isOrderProcessing;
                  const isProcessing = v.used && v.isOrderProcessing;
                  const isCollected = v.collected;
                  const isCollecting = collectingCode === v.code;
                  const isShipping = v.type === "MIEN_PHI_VAN_CHUYEN";
                  const isPercent = v.type === "PHAN_TRAM";

                  const discountLabel = isShipping
                    ? "Miễn Phí VC"
                    : isPercent
                    ? `Giảm ${v.value}%`
                    : `Giảm ${formatVND(v.value)}`;

                  const btnLabel = isUsed
                    ? "Đã dùng"
                    : isProcessing
                    ? "Đang dùng"
                    : isCollected
                    ? "Đã lưu ✓"
                    : isCollecting
                    ? "..."
                    : "Lưu mã";
                  const btnDone = isUsed || isProcessing || isCollected;

                  return (
                    <View key={v.code} style={st.voucherCard}>
                      <View style={st.voucherLeft}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                          <Text style={st.voucherDiscount}>{discountLabel}</Text>
                          <View style={st.voucherTagPill}>
                            <Text style={st.voucherTagText}>{v.tag}</Text>
                          </View>
                        </View>
                        <Text style={st.voucherTitle} numberOfLines={1}>{v.name}</Text>
                        <Text style={st.voucherCond}>
                          {v.minimumTotal > 0 ? `Đơn từ ${formatVND(v.minimumTotal)}` : "Mọi đơn hàng"} · HSD: {v.expiresAt}
                        </Text>
                        <Text style={st.voucherCond}>Đã dùng {v.usedPercent}%</Text>
                      </View>
                      <View style={st.voucherDivider} />
                      <View style={st.voucherRight}>
                        <Text style={st.voucherCodeText}>{v.code}</Text>
                        <ScalePressable
                          activeScale={0.92}
                          disabled={btnDone || isCollecting}
                          onPress={() => void handleCollectVoucher(v)}
                          style={[st.collectBtn, btnDone && st.collectBtnDone]}
                        >
                          <Text style={[st.collectBtnText, btnDone && st.collectBtnTextDone]}>
                            {btnLabel}
                          </Text>
                        </ScalePressable>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            );
          })()}

          {/* Special Campaign Info Banner */}
          <View style={st.voucherCampaignBanner}>
            <Ionicons name="sparkles" size={16} color={Colors.champagneDeep} />
            <Text style={st.voucherCampaignText}>
              <Text style={{ fontFamily: "JakartaSemiBold" }}>Đặc quyền AI VTON: </Text>
              Hoàn tất 1 phiên thử đồ AI VTON để mở khóa Voucher 100K (VTON100) & ưu đãi Combo VTON -5%.
            </Text>
          </View>
        </View>

        {/* GENDER FASHION EDITORIAL SHOWCASE (Thời trang Nam & Nữ tabs) */}
        <View style={st.editorialSection}>
          <SlidingTabs
            options={EDITORIAL_GENDER_TABS}
            value={editorialTab}
            onChange={setEditorialTab}
            variant="champagne"
          />

          {/* Editorial Narrative Card */}
          <Animated.View
            key={editorialTab}
            entering={reducedMotion ? undefined : FadeIn.duration(180)}
            style={st.narrativeCard}
          >
            {editorialTab === "NU" ? (
              <>
                <View style={st.narrativeTag}>
                  <Text style={st.narrativeTagText}>QUIET LUXURY • PHÁI ĐẸP</Text>
                </View>
                <Text style={st.narrativeHeadline}>
                  Duyên Dáng Tối Giản • Tôn Vinh Thần Thái Quý Phái
                </Text>
                <Text style={[st.narrativeBody, { textAlign: "justify" }]}>
                  Thời trang nữ tại YoFaSo Shop không chỉ là trang phục, mà còn là lời khẳng định về gu
                  thẩm mỹ tinh tế và lối sống tự do, thanh lịch. Từng đường cắt may tỉ mỉ, chất vải
                  tuytxi dệt cao cấp và lụa mềm mát được nghiên cứu chuẩn mực theo tỉ lệ vàng cơ
                  thể Á Đông 1/3 - 2/3. Dù là chiếc áo gile sắc nét nơi công sở hay tà áo dài tơ
                  tằm thanh tao dạo phố, mỗi thiết kế đều giúp phái đẹp tỏa sáng tự nhiên.
                </Text>

                {/* 3 Representative Women Products */}
                {loading && womenItems.length === 0 && newestItems.length === 0 ? (
                  <EditorialRepSkeleton />
                ) : (
                  <View style={st.repProductsGrid}>
                    {(womenItems.length > 0 ? womenItems : newestItems.slice(0, 3)).map(
                      (item) => (
                        <ScalePressable
                          key={item.id}
                          activeScale={0.96}
                          onPress={() => handleOpenProduct(item)}
                          style={st.repCard}
                        >
                          <SmartImage
                            source={item.image}
                            style={st.repImage}
                            contentFit="cover"
                            iconSize={20}
                          />
                          <Text numberOfLines={1} style={st.repTitle}>
                            {item.name}
                          </Text>
                          <Text style={st.repPrice}>{formatVND(item.price)}</Text>
                        </ScalePressable>
                      )
                    )}
                  </View>
                )}

                {/* CTA Button to Men/Women Catalog */}
                <ScalePressable
                  onPress={() => handleNavigateToCatalog({ gender: "NU" })}
                  style={st.exploreCtaBtn}
                >
                  <Text style={st.exploreCtaBtnText}>
                    Xem toàn bộ Thời trang Nữ ({womenItems.length > 0 ? "66" : "Nữ"})
                  </Text>
                  <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
                </ScalePressable>
              </>
            ) : (
              <>
                <View style={st.narrativeTag}>
                  <Text style={st.narrativeTagText}>MODERN GENTLEMAN • QUÝ ÔNG</Text>
                </View>
                <Text style={st.narrativeHeadline}>
                  Bản Lĩnh Quý Ông • Phong Thái Đĩnh Đạc Chuẩn Mực
                </Text>
                <Text style={[st.narrativeBody, { textAlign: "justify" }]}>
                  Phong cách ăn mặc của người đàn ông phản ánh chiều sâu tư duy và phong thái
                  sống. YoFaSo Shop mang đến các thiết kế vest may đo sắc nét, sơ mi đứng dáng và quần
                  âu xếp ly chuẩn form châu Âu. Tối giản trong chi tiết, bền bỉ cùng thời gian —
                  đồng hành cùng phái mạnh tự tin làm chủ mọi khoảnh khắc từ phòng họp đến những
                  buổi gặp gỡ thường nhật.
                </Text>

                {/* 3 Representative Men Products */}
                {loading && menItems.length === 0 && newestItems.length === 0 ? (
                  <EditorialRepSkeleton />
                ) : (
                  <View style={st.repProductsGrid}>
                    {(menItems.length > 0 ? menItems : newestItems.slice(3, 6)).map(
                      (item) => (
                        <ScalePressable
                          key={item.id}
                          activeScale={0.96}
                          onPress={() => handleOpenProduct(item)}
                          style={st.repCard}
                        >
                          <SmartImage
                            source={item.image}
                            style={st.repImage}
                            contentFit="cover"
                            iconSize={20}
                          />
                          <Text numberOfLines={1} style={st.repTitle}>
                            {item.name}
                          </Text>
                          <Text style={st.repPrice}>{formatVND(item.price)}</Text>
                        </ScalePressable>
                      )
                    )}
                  </View>
                )}

                {/* CTA Button to Men/Women Catalog */}
                <ScalePressable
                  onPress={() => handleNavigateToCatalog({ gender: "NAM" })}
                  style={st.exploreCtaBtn}
                >
                  <Text style={st.exploreCtaBtnText}>
                    Xem toàn bộ Thời trang Nam ({menItems.length > 0 ? "55" : "Nam"})
                  </Text>
                  <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
                </ScalePressable>
              </>
            )}
          </Animated.View>
        </View>

        {/* THIẾT KẾ MỚI VỀ (New Arrivals) */}
        <View style={st.newArrivalsSection}>
          <View style={st.sectionHeaderExplore}>
            <View>
              <Text style={st.exploreSectionTitle}>Thiết Kế Mới Về</Text>
              <Text style={st.exploreSectionSub}>
                6 thiết kế mới nhất vừa ra mắt tuần này
              </Text>
            </View>
            <ScalePressable
              onPress={() => handleNavigateToCatalog({ sort: "newest" })}
              style={st.seeAllBtn}
            >
              <Text style={st.seeAllBtnText}>Xem ngay</Text>
              <Ionicons name="chevron-forward" size={13} color={Colors.champagneDeep} />
            </ScalePressable>
          </View>

          {/* 6 Newest Products 2-Column Grid */}
          {loading && newestItems.length === 0 ? (
            <ProductGridSkeleton count={4} stagger />
          ) : (
            <View style={st.twoColGrid}>
              {newestItems.slice(0, 6).map((item, idx) => (
                <ProductCard
                  key={item.id}
                  item={item}
                  index={idx}
                  onOpenItem={handleOpenProduct}
                  onTryItem={handleTryOnProduct}
                />
              ))}
            </View>
          )}
        </View>

        {/* THIẾT KẾ BÁN CHẠY (Best Sellers) */}
        <View style={st.newArrivalsSection}>
          <View style={st.sectionHeaderExplore}>
            <View>
              <Text style={st.exploreSectionTitle}>Thiết Kế Bán Chạy</Text>
              <Text style={st.exploreSectionSub}>
                Xu hướng thời trang được lựa chọn nhiều nhất
              </Text>
            </View>
            <ScalePressable
              onPress={() => handleNavigateToCatalog({ sort: "best_selling" })}
              style={st.seeAllBtn}
            >
              <Text style={st.seeAllBtnText}>Xem tất cả</Text>
              <Ionicons name="chevron-forward" size={13} color={Colors.champagneDeep} />
            </ScalePressable>
          </View>

          {loading && bestSellerItems.length === 0 && newestItems.length === 0 ? (
            <ProductGridSkeleton count={4} stagger />
          ) : (
            <View style={st.twoColGrid}>
              {(bestSellerItems.length > 0 ? bestSellerItems : newestItems.slice(2, 6)).map(
                (item, idx) => (
                  <ProductCard
                    key={item.id}
                    item={item}
                    index={idx}
                    onOpenItem={handleOpenProduct}
                    onTryItem={handleTryOnProduct}
                  />
                )
              )}
            </View>
          )}
        </View>

        {/* SHOP THE LOOK • COMBO PHỐI SẴN AI */}
        <View style={st.comboCard}>
          <View style={st.comboHeader}>
            <Text style={st.comboTitle}>Shop The Look • Combo Phối Sẵn</Text>
            <View style={st.comboDiscountBadge}>
              <Text style={st.comboDiscountBadgeText}>Giảm 10% Set</Text>
            </View>
          </View>
          <Text style={st.comboRatingText}>
            ★ Điểm YoFi Stylist: 92/100 · Tỉ lệ vàng 1/3 - 2/3
          </Text>
          <View style={st.comboFooter}>
            <View>
              <Text style={st.comboPrice}>3.096.000đ</Text>
              <Text style={st.comboOldPrice}>3.440.000đ</Text>
            </View>
            <ScalePressable
              onPress={() =>
                router.push({
                  pathname: "/try-on",
                  params: {
                    productId: newestItems[0]?.id,
                    category: "upper_body",
                  },
                })
              }
              style={st.comboTryBtn}
            >
              <Text style={st.comboTryBtnText}>Mở phòng thử đồ</Text>
            </ScalePressable>
          </View>
        </View>

        {/* TRẢI NGHIỆM THỬ ĐỒ O2O TẠI FLAGSHIP STORE */}
        <View style={st.o2oCard}>
          <View style={st.o2oIconBox}>
            <Ionicons name="home-outline" size={20} color={Colors.champagneDeep} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={st.o2oTitle}>Trải nghiệm Thử đồ O2O tại Flagship Store</Text>
            <Text style={st.o2oSubtitle}>
              Nhận đồ sẵn tại phòng thử VIP sau 30 phút, Kệ A-01 Flagship.
            </Text>
            <ScalePressable onPress={() => router.push("/orders")} style={st.o2oLinkRow}>
              <Text style={st.o2oLinkText}>Đặt lịch & Nhận vé Fitting Pass</Text>
              <Ionicons name="chevron-forward" size={13} color={Colors.champagneDeep} />
            </ScalePressable>
          </View>
        </View>

        {/* Bottom padding for tab bar */}
        <View style={{ height: 96 }} />
      </ScrollView>

      {/* Toast Feedback */}
      <AnimatedToast message={exploreToast} tone="success" offset={96} />
    </View>
  );
});

const st = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FAFAF9",
  },
  searchBarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 8,
  },
  searchPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    borderRadius: Radii.full,
    paddingHorizontal: 14,
    height: 42,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Jakarta",
    color: Colors.primary,
  },
  exploreContent: {
    padding: 16,
    gap: 18,
  },
  heroCard: {
    height: 450,
    borderRadius: Radii.xl,
    overflow: "hidden",
    position: "relative",
    ...Shadows.dock,
  },
  heroImage: {
    width: "100%",
    height: "100%",
  },
  heroTagBadge: {
    position: "absolute",
    top: 14,
    left: 14,
    backgroundColor: "rgba(15, 23, 42, 0.75)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.full,
  },
  heroTagText: {
    fontSize: 10,
    fontFamily: "Mono",
    color: "#FFFFFF",
    fontWeight: "700",
    letterSpacing: 1,
  },
  heroGlassBox: {
    position: "absolute",
    bottom: 14,
    left: 14,
    right: 14,
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    borderRadius: Radii.lg,
    padding: 14,
    ...Shadows.sheet,
  },
  heroCollectionSubtitle: {
    fontSize: 9.5,
    fontFamily: "Mono",
    color: Colors.champagneDeep,
    letterSpacing: 1.5,
  },
  heroCollectionTitle: {
    fontSize: 19,
    fontFamily: "Editorial",
    color: Colors.primary,
    marginTop: 2,
  },
  heroCollectionDesc: {
    fontSize: 11.5,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    lineHeight: 16,
    marginTop: 3,
    marginBottom: 10,
  },
  heroCtaBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: Colors.primary,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: Radii.md,
    alignSelf: "flex-start",
  },
  heroCtaText: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
  },

  // STYLIST CARD
  stylistCard: {
    backgroundColor: "#FDFBF7",
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.35)",
    borderRadius: Radii.xl,
    padding: 14,
    ...Shadows.dock,
  },
  stylistTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  stylistTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  stylistIconCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.champagneSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  stylistCardTitle: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
    flexShrink: 1,
  },
  activateProfilePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: Colors.champagneSubtle,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.4)",
    flexShrink: 0,
  },
  activateProfileText: {
    fontSize: 11,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  stylistCardSubtitle: {
    fontSize: 11.5,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    marginTop: 8,
    lineHeight: 16.5,
  },

  // VOUCHERS
  voucherSection: {
    gap: 10,
  },
  sectionHeaderExplore: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  exploreSectionTitle: {
    fontSize: 16,
    fontFamily: "Editorial",
    color: Colors.primary,
    letterSpacing: -0.2,
  },
  exploreSectionSub: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  voucherProgramTabs: {
    gap: 8,
    paddingVertical: 2,
    marginBottom: 4,
  },
  voucherProgramPill: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: Radii.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
  },
  voucherProgramPillActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  voucherProgramText: {
    fontSize: 11.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.textSecondary,
  },
  voucherProgramTextActive: {
    color: "#FFFFFF",
  },
  voucherScroll: {
    gap: 12,
    paddingRight: 12,
  },
  voucherCard: {
    flexDirection: "row",
    backgroundColor: "#FFFFFF",
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.35)",
    overflow: "hidden",
    width: 270,
    ...Shadows.dock,
  },
  voucherLeft: {
    flex: 1,
    padding: 10,
    justifyContent: "center",
    gap: 3,
  },
  voucherDiscount: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  voucherTagPill: {
    backgroundColor: "#FAF7F2",
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: Radii.sm,
    borderWidth: 0.5,
    borderColor: "rgba(197, 168, 128, 0.4)",
  },
  voucherTagText: {
    fontSize: 8.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  voucherTitle: {
    fontSize: 11,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  voucherCond: {
    fontSize: 9.5,
    fontFamily: "Jakarta",
    color: Colors.textMuted,
  },
  voucherDivider: {
    width: 1,
    borderStyle: "dashed",
    borderWidth: 0.5,
    borderColor: Colors.borderHairline,
    marginVertical: 6,
  },
  voucherRight: {
    width: 82,
    backgroundColor: "#FAF7F2",
    alignItems: "center",
    justifyContent: "center",
    padding: 6,
    gap: 2,
  },
  voucherCodeLabel: {
    fontSize: 7.5,
    fontFamily: "Mono",
    color: Colors.textMuted,
    letterSpacing: 0.5,
  },
  voucherCodeText: {
    fontSize: 10,
    fontFamily: "Mono",
    color: Colors.primary,
    fontWeight: "700",
    marginTop: 2,
  },
  collectBtn: {
    marginTop: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: Radii.sm,
    backgroundColor: Colors.primary,
  },
  collectBtnDone: {
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  collectBtnText: {
    fontSize: 10,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
  },
  collectBtnTextDone: {
    color: Colors.statusSuccess,
  },
  voucherCampaignBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.champagneSubtle,
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.4)",
    borderRadius: Radii.md,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 4,
  },
  voucherCampaignText: {
    flex: 1,
    fontSize: 11.5,
    fontFamily: "Jakarta",
    color: Colors.primary,
    lineHeight: 16,
  },
  toastPopup: {
    position: "absolute",
    bottom: 24,
    left: 20,
    right: 20,
    backgroundColor: Colors.primary,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: Radii.lg,
    ...Shadows.dock,
  },
  toastPopupText: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
    flex: 1,
  },

  // GENDER FASHION EDITORIAL SECTION
  editorialSection: {
    gap: 12,
  },
  editorialTabsRow: {
    flexDirection: "row",
    backgroundColor: "rgba(197, 168, 128, 0.15)",
    borderRadius: Radii.full,
    padding: 4,
    gap: 4,
  },
  editorialTabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: Radii.full,
    alignItems: "center",
    justifyContent: "center",
  },
  editorialTabBtnActive: {
    backgroundColor: Colors.primary,
  },
  editorialTabBtnText: {
    fontSize: 12.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  editorialTabBtnTextActive: {
    color: "#FFFFFF",
  },
  narrativeCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: Radii.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    ...Shadows.dock,
  },
  narrativeTag: {
    alignSelf: "flex-start",
    backgroundColor: Colors.champagneSubtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radii.full,
    marginBottom: 6,
  },
  narrativeTagText: {
    fontSize: 9,
    fontFamily: "Mono",
    color: Colors.champagneDeep,
    fontWeight: "700",
    letterSpacing: 0.8,
  },
  narrativeHeadline: {
    fontSize: 17,
    fontFamily: "Editorial",
    color: Colors.primary,
    lineHeight: 22,
    marginBottom: 8,
  },
  narrativeBody: {
    fontSize: 12,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    lineHeight: 18,
    marginBottom: 14,
  },
  repProductsGrid: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 14,
  },
  repCard: {
    flex: 1,
    backgroundColor: "#FAFAF9",
    borderRadius: Radii.md,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Colors.borderHairline,
  },
  repImage: {
    width: "100%",
    height: 110,
  },
  repTitle: {
    fontSize: 10,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
    paddingHorizontal: 6,
    paddingTop: 5,
  },
  repPrice: {
    fontSize: 10.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
    paddingHorizontal: 6,
    paddingBottom: 6,
    marginTop: 2,
  },
  exploreCtaBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: Colors.primary,
    paddingVertical: 11,
    borderRadius: Radii.md,
  },
  exploreCtaBtnText: {
    fontSize: 12.5,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
  },

  // NEW ARRIVALS & 2-COLUMN GRID
  newArrivalsSection: {
    gap: 12,
  },
  seeAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  seeAllBtnText: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  twoColGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },

  // COMBO & O2O CARDS
  comboCard: {
    backgroundColor: "#172033",
    borderRadius: Radii.xl,
    padding: 16,
    ...Shadows.dock,
  },
  comboHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  comboTitle: {
    fontSize: 14,
    fontFamily: "Editorial",
    color: "#FFFFFF",
  },
  comboDiscountBadge: {
    backgroundColor: "#B45309",
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: Radii.full,
  },
  comboDiscountBadgeText: {
    fontSize: 9.5,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
  },
  comboRatingText: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: "rgba(255, 255, 255, 0.75)",
    marginTop: 4,
    marginBottom: 12,
  },
  comboFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  comboPrice: {
    fontSize: 15,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
  },
  comboOldPrice: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: "rgba(255, 255, 255, 0.5)",
    textDecorationLine: "line-through",
  },
  comboTryBtn: {
    backgroundColor: Colors.champagneDeep,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: Radii.md,
  },
  comboTryBtnText: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: "#FFFFFF",
  },
  o2oCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: Radii.xl,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 14,
    gap: 12,
    ...Shadows.dock,
  },
  o2oIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.champagneSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  o2oTitle: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  o2oSubtitle: {
    fontSize: 11,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    marginTop: 2,
    lineHeight: 15,
  },
  o2oLinkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    marginTop: 6,
  },
  o2oLinkText: {
    fontSize: 11.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
});

