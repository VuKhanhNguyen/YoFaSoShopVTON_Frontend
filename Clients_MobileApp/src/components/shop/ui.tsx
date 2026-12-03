import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Image as ExpoImage } from "expo-image";
import { strength } from "@/lib/validation";
import { noteActivity } from "@/lib/api";
import {
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type ViewStyle,
  type TextStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Reanimated, {
  Easing as ReEasing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { Colors, Fonts, Radii, Shadows } from "@/constants/theme";
import { ScalePressable } from "./MotionPrimitives";
import { ListCardSkeleton } from "./Skeleton";

export const colors = {
  canvas: Colors.canvas,
  surface: Colors.surface,
  surfaceMuted: Colors.surfaceMuted,
  primary: Colors.primary,
  primaryHover: Colors.primaryHover,
  muted: Colors.textSecondary,
  textSecondary: Colors.textSecondary,
  textMuted: Colors.textMuted,
  border: Colors.borderHairline,
  hairline: Colors.hairline,
  accent: Colors.champagne,
  champagne: Colors.champagne,
  champagneDeep: Colors.champagneDeep,
  champagneSubtle: Colors.champagneSubtle,
  danger: Colors.statusDanger,
  dangerSubtle: Colors.statusDangerSubtle,
  success: Colors.statusSuccess,
  successSubtle: Colors.statusSuccessSubtle,
  warning: Colors.statusWarning,
  warningSubtle: Colors.statusWarningSubtle,
  info: Colors.statusInfo,
  infoSubtle: Colors.statusInfoSubtle,
};

export function Logo({
  size = "md",
  style,
}: {
  size?: "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl";
  style?: ViewStyle | TextStyle | any;
}) {
  const dims = {
    sm: { width: 100, height: 42 },
    md: { width: 140, height: 56 },
    lg: { width: 180, height: 72 },
    xl: { width: 250, height: 100 },
    "2xl": { width: 300, height: 120 },
    "3xl": { width: 450, height: 150 },
    "4xl": { width: 750, height: 300 },
  }[size];

  return (
    <ExpoImage
      source={require("../../../assets/brand/logo.png")}
      accessibilityLabel="YoFaSo Shop"
      contentFit="contain"
      cachePolicy="memory-disk"
      style={[dims, style]}
    />
  );
}

export function Button({
  title,
  onPress,
  secondary,
  accent,
  outline,
  danger,
  disabled,
  loading = false,
  icon,
  style,
  textStyle,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  accent?: boolean;
  outline?: boolean;
  danger?: boolean;
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  style?: ViewStyle;
  textStyle?: TextStyle;
}) {
  const reducedMotion = useReducedMotion();
  const [btnWidth, setBtnWidth] = useState(0);
  const shimmerX = useSharedValue(-1);

  useEffect(() => {
    if (!loading || reducedMotion || btnWidth <= 0) {
      cancelAnimation(shimmerX);
      shimmerX.value = -1;
      return;
    }
    shimmerX.value = -1;
    shimmerX.value = withRepeat(
      withTiming(1, { duration: 1150, easing: ReEasing.inOut(ReEasing.quad) }),
      -1,
      false
    );
    return () => cancelAnimation(shimmerX);
  }, [loading, reducedMotion, btnWidth, shimmerX]);

  const sweepStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: shimmerX.value * Math.max(120, btnWidth) },
      { skewX: "-18deg" },
    ],
  }));

  const isDisabled = disabled || loading;

  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      onPress={onPress}
      disabled={isDisabled}
      activeScale={0.975}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - btnWidth) > 1) setBtnWidth(w);
      }}
      style={[
        s.button,
        secondary && s.buttonSecondary,
        accent && s.buttonAccent,
        outline && s.buttonOutline,
        danger && s.buttonDanger,
        { overflow: "hidden", opacity: loading ? 0.82 : disabled ? 0.42 : 1 },
        style,
      ]}
    >
      {loading && !reducedMotion && btnWidth > 0 && (
        <Reanimated.View
          pointerEvents="none"
          style={[
            s.buttonShimmerBand,
            secondary || outline ? s.buttonShimmerDark : s.buttonShimmerLight,
            sweepStyle,
          ]}
        />
      )}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
        {icon}
        <Text
          style={[
            s.buttonText,
            secondary && { color: colors.primary },
            accent && { color: colors.primary, fontFamily: "JakartaSemiBold" },
            outline && { color: colors.primary },
            danger && { color: "#FFFFFF" },
            textStyle,
          ]}
        >
          {title}
        </Text>
      </View>
    </ScalePressable>
  );
}

export function Field({
  label,
  error,
  password = false,
  containerStyle,
  prefix,
  ...props
}: TextInputProps & {
  label: string;
  error?: string;
  password?: boolean;
  containerStyle?: ViewStyle;
  prefix?: ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);

  return (
    <View style={[s.field, containerStyle]}>
      <Text style={s.label}>{label}</Text>
      <View
        style={[
          s.inputContainer,
          focused && { borderColor: colors.champagne, borderWidth: 1.5 },
          !!error && { borderColor: colors.danger },
        ]}
      >
        {prefix}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor="#94A3B8"
          {...props}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          onChangeText={(text) => {
            noteActivity();
            props.onChangeText?.(text);
          }}
          secureTextEntry={password ? !visible : props.secureTextEntry}
          style={[s.input, props.style]}
        />
        {password && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${visible ? "Ẩn" : "Hiện"} mật khẩu`}
            accessibilityState={{ selected: visible }}
            onPress={() => setVisible(!visible)}
            style={s.eyeButton}
          >
            <Ionicons
              name={visible ? "eye-off-outline" : "eye-outline"}
              size={20}
              color={colors.muted}
            />
          </Pressable>
        )}
      </View>
      {!!error && (
        <Text accessibilityRole="alert" style={s.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

export function PasswordMeter({ value }: { value: string }) {
  const label = strength(value);
  const level = value ? ["Yếu", "Trung bình", "Tốt", "Mạnh"].indexOf(label) + 1 : 0;
  const color = ["#94A3B8", "#DC2626", "#D97706", "#059669", "#059669"][level];

  return (
    <View
      style={{ gap: 6, marginBottom: 8 }}
      accessibilityLabel={`Độ mạnh mật khẩu: ${value ? label : "Chưa nhập"}`}
    >
      <View style={{ flexDirection: "row", gap: 5 }}>
        {[1, 2, 3, 4].map((i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 4,
              borderRadius: 3,
              backgroundColor: i <= level ? color : colors.border,
            }}
          />
        ))}
      </View>
      <Text style={{ color, fontSize: 12, fontFamily: "Jakarta" }}>
        Độ mạnh: {value ? label : "Chưa nhập"}
      </Text>
    </View>
  );
}

export function Notice({
  children,
  error = false,
  success = false,
  warning = false,
  style,
}: {
  children: ReactNode;
  error?: boolean;
  success?: boolean;
  warning?: boolean;
  style?: ViewStyle;
}) {
  const bg = error
    ? colors.dangerSubtle
    : success
    ? colors.successSubtle
    : warning
    ? colors.warningSubtle
    : colors.champagneSubtle;

  const border = error
    ? "rgba(220, 38, 38, 0.25)"
    : success
    ? "rgba(5, 150, 105, 0.25)"
    : warning
    ? "rgba(217, 119, 6, 0.25)"
    : "rgba(197, 168, 128, 0.35)";

  const textColor = error
    ? colors.danger
    : success
    ? colors.success
    : warning
    ? colors.warning
    : colors.primary;

  return (
    <View style={[s.noticeBox, { backgroundColor: bg, borderColor: border }, style]}>
      <Text
        accessibilityRole={error ? "alert" : undefined}
        style={[s.noticeText, { color: textColor }]}
      >
        {children}
      </Text>
    </View>
  );
}

export function Badge({
  text,
  icon,
  tone = "gold",
}: {
  text: string;
  icon?: ReactNode;
  tone?: "gold" | "dark" | "success" | "warning" | "muted";
}) {
  const bg = {
    gold: colors.champagneSubtle,
    dark: colors.primary,
    success: colors.successSubtle,
    warning: colors.warningSubtle,
    muted: colors.surfaceMuted,
  }[tone];

  const color = {
    gold: colors.champagneDeep,
    dark: "#FFFFFF",
    success: colors.success,
    warning: colors.warning,
    muted: colors.textSecondary,
  }[tone];

  const border = {
    gold: "rgba(197, 168, 128, 0.4)",
    dark: "transparent",
    success: "rgba(5, 150, 105, 0.25)",
    warning: "rgba(217, 119, 6, 0.25)",
    muted: colors.border,
  }[tone];

  return (
    <View style={[s.badge, { backgroundColor: bg, borderColor: border }]}>
      {icon}
      <Text style={[s.badgeText, { color }]}>{text}</Text>
    </View>
  );
}

export function Screen({
  children,
  scroll = true,
  contentStyle,
}: {
  children: ReactNode;
  scroll?: boolean;
  contentStyle?: ViewStyle;
}) {
  return (
    <SafeAreaView edges={["left", "right", "bottom"]} style={s.safe}>
      <KeyboardAvoidingView
        style={s.safe}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        {scroll ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[s.content, contentStyle]}
          >
            {children}
          </ScrollView>
        ) : (
          children
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Heading({
  children,
  small = false,
  serif = true,
  style,
}: {
  children: ReactNode;
  small?: boolean;
  serif?: boolean;
  style?: TextStyle;
}) {
  return (
    <Text
      accessibilityRole="header"
      style={[
        small ? s.subheading : s.heading,
        serif && { fontFamily: "Editorial" },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Panel({
  children,
  style,
}: {
  children: ReactNode;
  style?: ViewStyle;
}) {
  return <View style={[s.panel, style]}>{children}</View>;
}

const SCREEN_HEIGHT = Dimensions.get("window").height || 800;

export function Sheet({
  visible,
  onClose,
  title,
  headerExtra,
  children,
  scrollable = true,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  headerExtra?: ReactNode;
  children: ReactNode;
  scrollable?: boolean;
}) {
  const [closing, setClosing] = useState(false);
  const [panY] = useState(() => new Animated.Value(SCREEN_HEIGHT));
  const [backdropOpacity] = useState(() => new Animated.Value(0));
  const prevVisibleRef = useRef(false);

  // Open / Close driven by prop without synchronous setState-in-effect
  useEffect(() => {
    if (visible) {
      prevVisibleRef.current = true;
      panY.setValue(SCREEN_HEIGHT);
      backdropOpacity.setValue(0);
      Animated.parallel([
        Animated.timing(panY, {
          toValue: 0,
          duration: 240,
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 240,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (prevVisibleRef.current) {
      prevVisibleRef.current = false;
      Animated.parallel([
        Animated.timing(panY, {
          toValue: SCREEN_HEIGHT,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start(() => {
        setClosing(false);
      });
    }
  }, [visible, panY, backdropOpacity]);

  // Smooth dismiss handler
  const handleDismiss = () => {
    setClosing(true);
    Animated.parallel([
      Animated.timing(panY, {
        toValue: SCREEN_HEIGHT,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setClosing(false);
      onClose();
    });
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, gestureState) => {
          return gestureState.dy > 4;
        },
        onPanResponderMove: (_, gestureState) => {
          if (gestureState.dy > 0) {
            panY.setValue(gestureState.dy);
            const fade = Math.max(0, 1 - gestureState.dy / 300);
            backdropOpacity.setValue(fade);
          }
        },
        onPanResponderRelease: (_, gestureState) => {
          if (gestureState.dy > 80 || gestureState.vy > 0.4) {
            setClosing(true);
            Animated.parallel([
              Animated.timing(panY, {
                toValue: SCREEN_HEIGHT,
                duration: 160,
                useNativeDriver: true,
              }),
              Animated.timing(backdropOpacity, {
                toValue: 0,
                duration: 160,
                useNativeDriver: true,
              }),
            ]).start(() => {
              setClosing(false);
              onClose();
            });
          } else {
            Animated.parallel([
              Animated.spring(panY, {
                toValue: 0,
                bounciness: 4,
                useNativeDriver: true,
              }),
              Animated.timing(backdropOpacity, {
                toValue: 1,
                duration: 150,
                useNativeDriver: true,
              }),
            ]).start();
          }
        },
      }),
    [onClose, panY, backdropOpacity]
  );

  const isModalVisible = visible || closing;
  if (!isModalVisible) return null;

  return (
    <Modal
      visible={isModalVisible}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={handleDismiss}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={s.modalOverlay}
      >
        {/* Animated Dim Backdrop */}
        <Animated.View
          style={[
            s.modalBackdropAnimated,
            {
              opacity: backdropOpacity,
            },
          ]}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={handleDismiss} />
        </Animated.View>

        {/* Sliding Sheet Content */}
        <Animated.View
          style={[
            s.sheetContent,
            {
              transform: [{ translateY: panY }],
            },
          ]}
        >
          {/* Draggable Handle and Header Area */}
          <View {...panResponder.panHandlers} style={s.sheetDragArea}>
            <View style={s.sheetHandle} />
            {title ? (
              <View style={s.sheetHeader}>
                <Text style={s.sheetTitle}>{title}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Đóng"
                  onPress={handleDismiss}
                  style={s.closeButton}
                >
                  <Ionicons name="close" size={20} color={colors.primary} />
                </Pressable>
              </View>
            ) : null}
          </View>

          {/* Pinned Extra Header Elements (Tabs, Filters) */}
          {headerExtra ? (
            <View style={s.sheetHeaderExtra}>{headerExtra}</View>
          ) : null}

          {/* Sheet Body Content */}
          {scrollable ? (
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          ) : (
            <View style={{ flexShrink: 1 }}>{children}</View>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function EmptyState({
  title,
  body,
  cta,
  onCta,
  icon,
}: {
  title: string;
  body: string;
  cta?: string;
  onCta?: () => void;
  icon?: ReactNode;
}) {
  return (
    <View style={s.emptyState}>
      <View style={s.emptyIconCircle}>
        {icon || <Ionicons name="shirt-outline" size={36} color={colors.champagneDeep} />}
      </View>
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptyBody}>{body}</Text>
      {cta && onCta && (
        <Button title={cta} onPress={onCta} accent style={{ marginTop: 12, minWidth: 200 }} />
      )}
    </View>
  );
}

export function State({
  loading,
  error,
  empty,
  retry,
  variant = "rows",
  skeletonCount = 3,
}: {
  loading?: boolean;
  error?: string;
  empty?: boolean;
  retry?: () => void;
  variant?: "cards" | "rows" | "grid";
  skeletonCount?: number;
}) {
  if (loading)
    return (
      <View accessibilityLabel="Đang tải" style={{ paddingVertical: 8 }}>
        <ListCardSkeleton variant={variant} count={skeletonCount} />
      </View>
    );

  if (error)
    return (
      <View style={{ gap: 10, paddingVertical: 12 }}>
        <Notice error>{error}</Notice>
        {retry && <Button title="Thử lại" secondary onPress={retry} />}
      </View>
    );

  if (empty)
    return (
      <EmptyState
        title="Chưa có dữ liệu"
        body="Nội dung sẽ tự động cập nhật khi có thông tin mới từ hệ thống."
      />
    );

  return null;
}

export const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.canvas },
  content: { padding: 20, gap: 16, paddingBottom: 50 },
  button: {
    minHeight: 52,
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: Colors.primary,
    borderRadius: Radii.lg,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 4,
  },
  buttonSecondary: {
    backgroundColor: Colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
  },
  buttonAccent: {
    backgroundColor: Colors.champagne,
  },
  buttonOutline: {
    backgroundColor: "transparent",
    borderWidth: 1.5,
    borderColor: Colors.primary,
  },
  buttonDanger: {
    backgroundColor: Colors.statusDanger,
  },
  buttonText: {
    color: "#FFFFFF",
    fontFamily: "JakartaSemiBold",
    fontSize: 15,
    letterSpacing: -0.2,
  },
  buttonShimmerBand: {
    position: "absolute",
    top: -10,
    bottom: -10,
    width: 72,
    transform: [{ skewX: "-18deg" }],
  },
  buttonShimmerLight: {
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  buttonShimmerDark: {
    backgroundColor: "rgba(15, 23, 42, 0.06)",
  },
  field: { gap: 6, marginVertical: 6 },
  label: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.textSecondary,
    letterSpacing: -0.1,
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    borderRadius: Radii.lg,
    backgroundColor: Colors.surface,
    paddingHorizontal: 14,
    minHeight: 52,
  },
  input: {
    flex: 1,
    color: Colors.primary,
    fontSize: 15,
    fontFamily: "Jakarta",
    paddingVertical: 12,
  },
  eyeButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  error: {
    color: Colors.statusDanger,
    fontSize: 12,
    fontFamily: "Jakarta",
    marginTop: 2,
  },
  noticeBox: {
    borderRadius: Radii.lg,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  noticeText: {
    fontSize: 13,
    lineHeight: 20,
    fontFamily: "Jakarta",
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.full,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 11,
    fontFamily: "Mono",
    letterSpacing: 0.2,
  },
  heading: {
    fontSize: 26,
    fontFamily: "Editorial",
    color: Colors.primary,
    letterSpacing: -0.4,
    marginVertical: 4,
  },
  subheading: {
    fontSize: 18,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
    letterSpacing: -0.3,
    marginVertical: 4,
  },
  panel: {
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    borderRadius: Radii.lg,
    backgroundColor: Colors.surface,
    gap: 10,
    ...Shadows.dock,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  money: {
    color: Colors.primary,
    fontSize: 17,
    fontFamily: "Mono",
    fontVariant: ["tabular-nums"],
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "transparent",
    justifyContent: "flex-end",
  },
  modalBackdropAnimated: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
  },
  modalBackdrop: {
    flex: 1,
  },
  sheetContent: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: "88%",
    paddingHorizontal: 20,
    paddingBottom: 36,
    paddingTop: 10,
    ...Shadows.sheet,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.borderHairline,
    alignSelf: "center",
    marginBottom: 16,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  sheetDragArea: {
    paddingTop: 2,
    paddingBottom: 2,
  },
  sheetHeaderExtra: {
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 19,
    fontFamily: "Editorial",
    color: Colors.primary,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 36,
    paddingHorizontal: 20,
    gap: 8,
  },
  emptyIconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: Colors.champagneSubtle,
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.3)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 18,
    fontFamily: "Editorial",
    color: Colors.primary,
    textAlign: "center",
  },
  emptyBody: {
    fontSize: 13,
    fontFamily: "Jakarta",
    color: Colors.textSecondary,
    textAlign: "center",
    lineHeight: 19,
    maxWidth: 280,
  },
});

/**
 * Unified Confirmation Popup Template cho Native App (Đồng bộ với Web Admin Portal).
 * Hiển thị chính giữa màn hình với backdrop mờ, icon nhận diện theo tone và 2 nút hành động chuẩn.
 */
export function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel = "Xác nhận",
  cancelLabel = "Hủy bỏ",
  tone = "danger",
  loading = false,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "warning" | "info" | "success";
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  if (!visible) return null;

  const toneIcons: Record<string, keyof typeof Ionicons.glyphMap> = {
    danger: "alert-circle-outline",
    warning: "warning-outline",
    info: "information-circle-outline",
    success: "checkmark-circle-outline",
  };

  const toneColors: Record<string, { fg: string; bg: string; border: string }> = {
    danger: {
      fg: Colors.statusDanger,
      bg: Colors.statusDangerSubtle,
      border: "rgba(220, 38, 38, 0.25)",
    },
    warning: {
      fg: Colors.statusWarning,
      bg: Colors.statusWarningSubtle,
      border: "rgba(217, 119, 6, 0.25)",
    },
    info: {
      fg: Colors.statusInfo,
      bg: Colors.statusInfoSubtle,
      border: "rgba(2, 132, 199, 0.25)",
    },
    success: {
      fg: Colors.statusSuccess,
      bg: Colors.statusSuccessSubtle,
      border: "rgba(5, 150, 105, 0.25)",
    },
  };

  const currentTone = toneColors[tone] ?? toneColors.danger;
  const iconName = toneIcons[tone] ?? toneIcons.danger;

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={() => {
        if (!loading) onClose();
      }}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(15, 23, 42, 0.65)",
          justifyContent: "center",
          alignItems: "center",
          padding: 20,
        }}
      >
        <View
          style={{
            width: "100%",
            maxWidth: 340,
            borderRadius: Radii.xl,
            backgroundColor: Colors.surface,
            padding: 24,
            borderWidth: 1,
            borderColor: Colors.borderHairline,
            alignItems: "center",
            ...Shadows.lg,
          }}
        >
          {/* Tone Icon Badge */}
          <View
            style={{
              width: 54,
              height: 54,
              borderRadius: 27,
              backgroundColor: currentTone.bg,
              borderWidth: 1,
              borderColor: currentTone.border,
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 14,
            }}
          >
            <Ionicons name={iconName} size={28} color={currentTone.fg} />
          </View>

          {/* Title & Message */}
          <Text
            style={{
              fontSize: 17,
              fontFamily: Fonts.sansSemiBold,
              color: Colors.primary,
              textAlign: "center",
            }}
          >
            {title}
          </Text>

          <Text
            style={{
              fontSize: 13,
              fontFamily: Fonts.sans,
              color: Colors.textSecondary,
              textAlign: "center",
              lineHeight: 19,
              marginTop: 8,
              marginBottom: 22,
            }}
          >
            {message}
          </Text>

          {/* Buttons */}
          <View style={{ flexDirection: "row", gap: 10, width: "100%" }}>
            <Pressable
              disabled={loading}
              onPress={onClose}
              style={({ pressed }) => ({
                flex: 1,
                paddingVertical: 12,
                borderRadius: Radii.md,
                backgroundColor: Colors.surfaceMuted,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Text
                style={{
                  fontSize: 14,
                  fontFamily: Fonts.sansSemiBold,
                  color: Colors.textSecondary,
                }}
              >
                {cancelLabel}
              </Text>
            </Pressable>

            <Pressable
              disabled={loading}
              onPress={() => void onConfirm()}
              style={({ pressed }) => ({
                flex: 1,
                paddingVertical: 12,
                borderRadius: Radii.md,
                backgroundColor: tone === "danger" ? Colors.statusDanger : Colors.primary,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed || loading ? 0.8 : 1,
              })}
            >
              <Text
                style={{
                  fontSize: 14,
                  fontFamily: Fonts.sansSemiBold,
                  color: "#FFFFFF",
                }}
              >
                {confirmLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
