import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useResource } from "@/hooks/use-resource";
import { PrivateImage } from "./PrivateImage";
import { ShopHeader } from "./ShopHeader";
import { useSession } from "@/lib/session";
import { isPending, statusLabel, type TryOnSession } from "@/lib/try-on";
import { Colors, Radii, Shadows } from "@/constants/theme";
import { EmptyState, State } from "./ui";
import { ScalePressable } from "./MotionPrimitives";

const PAGE_SIZE = 8;

type WardrobeStatusFilter = "ALL" | "COMPLETED" | "PENDING" | "FAILED";
type PagedTryOnResponse = {
  items: TryOnSession[];
  page: number;
  size: number;
  total: number;
  totalPages: number;
};
type WardrobeResponse = TryOnSession[] | PagedTryOnResponse;

const STATUS_FILTERS: { key: WardrobeStatusFilter; label: string }[] = [
  { key: "ALL", label: "Tất cả" },
  { key: "COMPLETED", label: "Hoàn tất" },
  { key: "PENDING", label: "Đang xử lý" },
  { key: "FAILED", label: "Cần kiểm tra" },
];

function buildPageNumbers(currentOneBased: number, totalPages: number): (number | "...")[] {
  return Array.from({ length: totalPages }, (_, i) => i + 1)
    .filter((p) => p === 1 || p === totalPages || Math.abs(p - currentOneBased) <= 1)
    .reduce<(number | "...")[]>((acc, p, idx, arr) => {
      if (idx > 0 && p - arr[idx - 1] > 1) acc.push("...");
      acc.push(p);
      return acc;
    }, []);
}

const PendingPulseDot = memo(function PendingPulseDot({ active }: { active: boolean }) {
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (!active || reducedMotion) {
      cancelAnimation(opacity);
      opacity.value = 1;
      return;
    }
    opacity.value = withRepeat(
      withSequence(
        withTiming(0.32, { duration: 650, easing: Easing.inOut(Easing.sin) }),
        withTiming(1, { duration: 650, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      false
    );
    return () => cancelAnimation(opacity);
  }, [active, reducedMotion, opacity]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return <Animated.View style={[st.pendingDot, animStyle]} />;
});

function scoreTone(score: number) {
  if (score >= 85) return { text: Colors.statusSuccess, bg: Colors.statusSuccessSubtle };
  if (score >= 70) return { text: Colors.statusInfo, bg: Colors.statusInfoSubtle };
  if (score >= 50) return { text: Colors.statusWarning, bg: Colors.statusWarningSubtle };
  return { text: Colors.statusDanger, bg: Colors.statusDangerSubtle };
}

export const Wardrobe = memo(function Wardrobe() {
  const { user } = useSession();
  const scrollRef = useRef<ScrollView>(null);
  const [page, setPage] = useState(0);
  const [statusFilter, setStatusFilter] = useState<WardrobeStatusFilter>("ALL");
  const requestPath = user
    ? `/try-on/sessions?paged=true&size=${PAGE_SIZE}&page=${page}` +
      (statusFilter !== "ALL" ? `&status=${statusFilter}` : "")
    : null;
  const state = useResource<WardrobeResponse>(requestPath);
  const { reload, reloadIfStale } = state;
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === "active");

  const { items, total, totalPages, hasNext } = useMemo(() => {
    const raw = state.data;
    if (Array.isArray(raw)) {
      return {
        items: raw,
        total: null as number | null,
        totalPages: null as number | null,
        hasNext: raw.length === PAGE_SIZE,
      };
    }
    if (raw && Array.isArray(raw.items)) {
      const safeTotalPages = Math.max(1, Number(raw.totalPages) || 1);
      return {
        items: raw.items,
        total: Number(raw.total) || 0,
        totalPages: safeTotalPages,
        hasNext: page + 1 < safeTotalPages,
      };
    }
    return {
      items: [] as TryOnSession[],
      total: null as number | null,
      totalPages: null as number | null,
      hasNext: false,
    };
  }, [state.data, page]);

  const goToPage = useCallback(
    (nextPage: number) => {
      const maxPage = totalPages != null ? Math.max(0, totalPages - 1) : Math.max(0, nextPage);
      const clamped = Math.max(0, Math.min(nextPage, maxPage));
      if (clamped === page) return;
      setPage(clamped);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    },
    [page, totalPages],
  );

  const selectFilter = useCallback((next: WardrobeStatusFilter) => {
    setStatusFilter(next);
    setPage(0);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, []);

  const hasPendingRef = useCallback(
    () => Boolean(items.some((item) => isPending(item.status))),
    [items],
  );

  useFocusEffect(useCallback(() => {
    setFocused(true);
    if (hasPendingRef()) {
      reload();
    } else {
      reloadIfStale(15000);
    }
    return () => setFocused(false);
  }, [hasPendingRef, reload, reloadIfStale]));

  useEffect(() => {
    const listener = AppState.addEventListener("change", next => {
      setForeground(next === "active");
      if (next === "active" && focused && user) reload();
    });
    return () => listener.remove();
  }, [focused, reload, user]);

  useEffect(() => {
    if (!user || !focused || !foreground || state.loading || !items.some(item => isPending(item.status))) return;
    const timer = setTimeout(reload, state.error ? 12000 : 3500);
    return () => clearTimeout(timer);
  }, [user, focused, foreground, items, state.loading, state.error, reload]);

  const showPaginationBar = items.length > 0 || page > 0;
  const showPaginationControls = (totalPages != null && totalPages > 1) || page > 0 || hasNext;
  const startItem = page * PAGE_SIZE + 1;
  const endItem = total != null ? Math.min((page + 1) * PAGE_SIZE, total) : page * PAGE_SIZE + items.length;
  const pageButtons = useMemo(
    () => (totalPages != null ? buildPageNumbers(page + 1, totalPages) : []),
    [page, totalPages],
  );

  return (
    <View style={st.page}>
      <ShopHeader
        showLogo
        title="YoFaSo"
        badgeText="Your Fashion, Your Own Soul"
      />

      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={st.scrollContent}
        refreshControl={
          user ? (
            <RefreshControl
              refreshing={Boolean(state.data) && state.loading}
              onRefresh={reload}
              tintColor={Colors.primary}
            />
          ) : undefined
        }
      >
        <View style={st.titleBanner}>
          <View style={st.titleRow}>
            <Text style={st.sectionTitle}>Tủ đồ VTON</Text>
            <View style={st.studioPill}>
              <Text style={st.studioPillText}>AI Studio</Text>
            </View>
          </View>
          <Text style={st.sectionSubtitle}>
            Lưu trữ các phiên ướm thử & bảng điểm YoFi Stylist
          </Text>
        </View>
        {!user ? (
          <EmptyState
            title="Đăng nhập để mở tủ đồ"
            body="Lưu lại toàn bộ kết quả thử đồ AI, so sánh trước sau và nhận gợi ý phối đồ cá nhân."
            cta="Đăng nhập ngay"
            onCta={() => router.push("/auth")}
          />
        ) : (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={st.filterRow}
            >
              {STATUS_FILTERS.map((opt) => {
                const active = statusFilter === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => selectFilter(opt.key)}
                    style={[st.filterChip, active && st.filterChipActive]}
                  >
                    <Text style={[st.filterChipText, active && st.filterChipTextActive]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <State
              loading={!state.data && state.loading}
              error={state.error}
              retry={reload}
              variant="grid"
              skeletonCount={4}
            />

            {!state.loading && state.data !== undefined && items.length === 0 && (
              page > 0 ? (
                <EmptyState
                  title="Trang này chưa có phiên thử đồ"
                  body="Danh sách có thể vừa thay đổi. Quay về trang đầu để xem các phiên mới nhất."
                  cta="Về trang đầu"
                  onCta={() => goToPage(0)}
                />
              ) : statusFilter !== "ALL" ? (
                <EmptyState
                  title="Không có phiên thử đồ phù hợp"
                  body="Chưa có phiên thử đồ nào thuộc trạng thái đang chọn."
                  cta="Xem tất cả"
                  onCta={() => selectFilter("ALL")}
                />
              ) : (
                <EmptyState
                  title="Tủ đồ VTON còn trống"
                  body="Hãy chọn một sản phẩm yêu thích và bấm Thử đồ để xem phối cảnh thực tế."
                  cta="Mở phòng thử đồ"
                  onCta={() => router.push("/try-on")}
                />
              )
            )}

            <View style={st.grid}>
              {items.map(item => {
                const pending = isPending(item.status);
                const tone = item.score != null ? scoreTone(item.score) : null;
                return (
                  <ScalePressable
                    key={item.sessionId}
                    style={st.card}
                    activeScale={0.97}
                    onPress={() => router.push({ pathname: "/session/[id]", params: { id: item.sessionId } })}
                  >
                    <View style={st.thumbWrapper}>
                      {item.resultAssetId ? (
                        <PrivateImage assetId={item.resultAssetId} thumbnail style={st.thumb} resizeMode="cover" />
                      ) : item.personAssetId ? (
                        <PrivateImage assetId={item.personAssetId} thumbnail style={st.thumb} resizeMode="cover" />
                      ) : (
                        <View style={[st.thumb, st.emptyThumb]}>
                          <Ionicons name="shirt-outline" size={28} color={Colors.textMuted} />
                        </View>
                      )}

                      {pending && (
                        <View style={st.pendingPill}>
                          <PendingPulseDot active={focused && foreground} />
                          <Text style={st.pendingPillText}>
                            {item.progress && item.progress > 0 ? `${item.progress}%` : "Đang xử lý"}
                          </Text>
                        </View>
                      )}
                    </View>

                    <View style={st.cardBody}>
                      <View style={st.cardMeta}>
                        <Text style={st.sessionId} numberOfLines={1}>{item.sessionId}</Text>
                        {tone && item.score != null ? (
                          <View style={[st.scoreBadge, { backgroundColor: tone.bg }]}>
                            <Text style={[st.scoreText, { color: tone.text }]}>{item.score}đ</Text>
                          </View>
                        ) : (
                          <Text style={st.statusText}>{statusLabel(item.status)}</Text>
                        )}
                      </View>
                      <Text style={st.productName} numberOfLines={1}>{item.productName}</Text>
                    </View>
                  </ScalePressable>
                );
              })}
            </View>

            {showPaginationBar && (
              <View style={st.paginationCard}>
                <Text style={st.paginationSummary}>
                  {total != null && total > 0
                    ? `Hiển thị ${startItem}–${endItem} / ${total} phiên${totalPages && totalPages > 1 ? ` · Trang ${page + 1}/${totalPages}` : ""}`
                    : `Trang ${page + 1}`}
                </Text>

                {showPaginationControls && (
                  <View style={st.paginationControls}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Trang trước"
                      disabled={page === 0 || state.loading}
                      onPress={() => goToPage(page - 1)}
                      style={[
                        st.pageNavBtn,
                        (page === 0 || state.loading) && st.pageBtnDisabled,
                      ]}
                    >
                      <Ionicons
                        name="chevron-back"
                        size={16}
                        color={page === 0 || state.loading ? Colors.textMuted : Colors.primary}
                      />
                      <Text
                        style={[
                          st.pageNavText,
                          (page === 0 || state.loading) && st.pageNavTextDisabled,
                        ]}
                      >
                        Trước
                      </Text>
                    </Pressable>

                    <View style={st.pageNumbersRow}>
                      {totalPages != null ? (
                        pageButtons.map((entry, idx) =>
                          entry === "..." ? (
                            <Text key={`ellipsis-${idx}`} style={st.pageEllipsis}>
                              …
                            </Text>
                          ) : (
                            <Pressable
                              key={entry}
                              accessibilityRole="button"
                              accessibilityLabel={`Trang ${entry}`}
                              accessibilityState={{ selected: page + 1 === entry }}
                              disabled={state.loading}
                              onPress={() => goToPage(entry - 1)}
                              style={[
                                st.pageNumBtn,
                                page + 1 === entry && st.pageNumBtnActive,
                              ]}
                            >
                              <Text
                                style={[
                                  st.pageNumText,
                                  page + 1 === entry && st.pageNumTextActive,
                                ]}
                              >
                                {entry}
                              </Text>
                            </Pressable>
                          ),
                        )
                      ) : (
                        <View style={[st.pageNumBtn, st.pageNumBtnActive]}>
                          <Text style={[st.pageNumText, st.pageNumTextActive]}>{page + 1}</Text>
                        </View>
                      )}
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Trang sau"
                      disabled={!hasNext || state.loading}
                      onPress={() => goToPage(page + 1)}
                      style={[
                        st.pageNavBtn,
                        (!hasNext || state.loading) && st.pageBtnDisabled,
                      ]}
                    >
                      <Text
                        style={[
                          st.pageNavText,
                          (!hasNext || state.loading) && st.pageNavTextDisabled,
                        ]}
                      >
                        Sau
                      </Text>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={!hasNext || state.loading ? Colors.textMuted : Colors.primary}
                      />
                    </Pressable>
                  </View>
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
});

const st = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: Colors.canvas,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 112,
    gap: 14,
  },
  titleBanner: {
    gap: 4,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  sectionTitle: {
    fontSize: 22,
    fontFamily: "Editorial",
    color: Colors.primary,
    letterSpacing: -0.3,
  },
  studioPill: {
    backgroundColor: Colors.champagneSubtle,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.4)",
  },
  studioPillText: {
    fontSize: 10,
    fontFamily: "Mono",
    color: Colors.champagneDeep,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  sectionSubtitle: {
    fontSize: 12,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
  },
  filterRow: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: Radii.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    alignItems: "center",
    justifyContent: "center",
  },
  filterChipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filterChipText: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: Colors.textSecondary,
  },
  filterChipTextActive: {
    color: "#FFFFFF",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 14,
  },
  card: {
    width: "48.2%",
    backgroundColor: Colors.surface,
    borderRadius: Radii.lg,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    ...Shadows.sm,
  },
  thumbWrapper: {
    width: "100%",
    aspectRatio: 3 / 4,
    backgroundColor: Colors.surfaceMuted,
    position: "relative",
  },
  thumb: {
    width: "100%",
    height: "100%",
  },
  emptyThumb: {
    alignItems: "center",
    justifyContent: "center",
  },
  pendingPill: {
    position: "absolute",
    top: 8,
    left: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255, 255, 255, 0.92)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.5)",
  },
  pendingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.champagneDeep,
  },
  pendingPillText: {
    fontFamily: "Mono",
    fontSize: 10,
    color: Colors.primary,
  },
  cardBody: {
    padding: 10,
    gap: 4,
  },
  cardMeta: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 6,
  },
  sessionId: {
    fontSize: 10,
    color: Colors.textSecondary,
    fontFamily: "Mono",
    flex: 1,
  },
  scoreBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radii.sm,
  },
  scoreText: {
    fontSize: 11,
    fontFamily: "Mono",
  },
  statusText: {
    fontSize: 10,
    fontFamily: "Jakarta",
    color: Colors.textMuted,
  },
  productName: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  paginationCard: {
    marginTop: 4,
    backgroundColor: Colors.surface,
    borderRadius: Radii.lg,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 10,
    ...Shadows.sm,
  },
  paginationSummary: {
    fontSize: 12,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    textAlign: "center",
  },
  paginationControls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  pageNavBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    backgroundColor: Colors.surface,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  pageBtnDisabled: {
    opacity: 0.45,
    backgroundColor: Colors.surfaceMuted,
  },
  pageNavText: {
    fontSize: 12,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  pageNavTextDisabled: {
    color: Colors.textMuted,
  },
  pageNumbersRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    flex: 1,
    flexWrap: "wrap",
  },
  pageNumBtn: {
    minWidth: 38,
    minHeight: 44,
    paddingHorizontal: 8,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  pageNumBtnActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  pageNumText: {
    fontSize: 12,
    fontFamily: "Mono",
    color: Colors.primary,
  },
  pageNumTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },
  pageEllipsis: {
    paddingHorizontal: 2,
    fontSize: 12,
    color: Colors.textMuted,
  },
});
