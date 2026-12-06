import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Colors, Radii, Shadows } from "@/constants/theme";

export interface PriceRangeSliderProps {
  min?: number;
  max: number;
  step?: number;
  value: [number, number];
  onChange: (next: [number, number]) => void;
  onChangeEnd?: (next: [number, number]) => void;
  onSlidingChange?: (sliding: boolean) => void;
  label?: string;
}

const THUMB_VISUAL_SIZE = 24;
const THUMB_HIT_SIZE = 44;
const TOOLTIP_WIDTH = 92;

const formatNumberVi = (n: number) => Math.round(n).toLocaleString("vi-VN");
const formatVndCompact = (n: number) => `${formatNumberVi(n)}đ`;

const parseDigits = (raw: string): number | null => {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : null;
};

export const PriceRangeSlider = memo(function PriceRangeSlider({
  min = 0,
  max,
  step = 10000,
  value,
  onChange,
  onChangeEnd,
  onSlidingChange,
  label = "Khoảng giá",
}: PriceRangeSliderProps) {
  const safeMax = Math.max(min + step, max);
  const span = Math.max(1, safeMax - min);
  const clampedMin = Math.max(min, Math.min(safeMax, value[0]));
  const clampedMax = Math.max(clampedMin, Math.min(safeMax, value[1]));

  const [trackWidth, setTrackWidth] = useState(0);
  const [draggingThumb, setDraggingThumb] = useState<"min" | "max" | null>(null);
  const [focusedField, setFocusedField] = useState<"min" | "max" | null>(null);
  const [minText, setMinText] = useState(() => formatNumberVi(clampedMin));
  const [maxText, setMaxText] = useState(() => formatNumberVi(clampedMax));

  useEffect(() => {
    if (focusedField !== "min") setMinText(formatNumberVi(clampedMin));
  }, [clampedMin, focusedField]);

  useEffect(() => {
    if (focusedField !== "max") setMaxText(formatNumberVi(clampedMax));
  }, [clampedMax, focusedField]);

  // Keep fresh refs so PanResponders never read stale closures
  const stateRef = useRef({
    min,
    safeMax,
    span,
    step,
    clampedMin,
    clampedMax,
    trackWidth,
    onChange,
    onChangeEnd,
    onSlidingChange,
  });
  stateRef.current = {
    min,
    safeMax,
    span,
    step,
    clampedMin,
    clampedMax,
    trackWidth,
    onChange,
    onChangeEnd,
    onSlidingChange,
  };

  const latestRangeRef = useRef<[number, number]>([clampedMin, clampedMax]);
  latestRangeRef.current = [clampedMin, clampedMax];

  const snapValue = useCallback((raw: number) => {
    const s = stateRef.current;
    const snapped = s.min + Math.round((raw - s.min) / s.step) * s.step;
    return Math.max(s.min, Math.min(s.safeMax, snapped));
  }, []);

  const createThumbResponder = useCallback(
    (initialThumb: "min" | "max") => {
      let activeThumb: "min" | "max" | null = initialThumb;
      let startMin = 0;
      let startMax = 0;
      let wasEqual = false;

      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          const s = stateRef.current;
          startMin = s.clampedMin;
          startMax = s.clampedMax;
          wasEqual = startMin === startMax;
          if (wasEqual) {
            if (startMin <= s.min) activeThumb = "max";
            else if (startMax >= s.safeMax) activeThumb = "min";
            else activeThumb = null;
          } else {
            activeThumb = initialThumb;
          }
          setDraggingThumb(activeThumb ?? initialThumb);
          s.onSlidingChange?.(true);
        },
        onPanResponderMove: (_, gs) => {
          const s = stateRef.current;
          if (s.trackWidth <= 0) return;
          if (activeThumb === null) {
            if (Math.abs(gs.dx) < 2) return;
            activeThumb = gs.dx < 0 ? "min" : "max";
            setDraggingThumb(activeThumb);
          }
          const deltaVal = (gs.dx / s.trackWidth) * s.span;
          if (activeThumb === "min") {
            const nextMin = Math.max(
              s.min,
              Math.min(startMax, snapValue(startMin + deltaVal))
            );
            const next: [number, number] = [nextMin, startMax];
            if (
              next[0] !== latestRangeRef.current[0] ||
              next[1] !== latestRangeRef.current[1]
            ) {
              latestRangeRef.current = next;
              s.onChange(next);
            }
          } else {
            const nextMax = Math.min(
              s.safeMax,
              Math.max(startMin, snapValue(startMax + deltaVal))
            );
            const next: [number, number] = [startMin, nextMax];
            if (
              next[0] !== latestRangeRef.current[0] ||
              next[1] !== latestRangeRef.current[1]
            ) {
              latestRangeRef.current = next;
              s.onChange(next);
            }
          }
        },
        onPanResponderRelease: () => {
          const s = stateRef.current;
          setDraggingThumb(null);
          s.onSlidingChange?.(false);
          s.onChangeEnd?.(latestRangeRef.current);
        },
        onPanResponderTerminate: () => {
          const s = stateRef.current;
          setDraggingThumb(null);
          s.onSlidingChange?.(false);
          s.onChangeEnd?.(latestRangeRef.current);
        },
      });
    },
    [snapValue]
  );

  const leftResponder = useMemo(
    () => createThumbResponder("min"),
    [createThumbResponder]
  );
  const rightResponder = useMemo(
    () => createThumbResponder("max"),
    [createThumbResponder]
  );

  const handleTrackPress = (locationX: number) => {
    if (trackWidth <= 0) return;
    const ratio = Math.max(0, Math.min(1, locationX / trackWidth));
    const clickedVal = snapValue(min + ratio * span);
    let next: [number, number];
    if (clampedMin === clampedMax) {
      next =
        clickedVal <= clampedMin
          ? [clickedVal, clampedMax]
          : [clampedMin, clickedVal];
    } else if (
      Math.abs(clickedVal - clampedMin) <= Math.abs(clickedVal - clampedMax)
    ) {
      next = [Math.min(clampedMax, clickedVal), clampedMax];
    } else {
      next = [clampedMin, Math.max(clampedMin, clickedVal)];
    }
    latestRangeRef.current = next;
    onChange(next);
    onChangeEnd?.(next);
  };

  const commitMinInput = () => {
    const parsed = parseDigits(minText);
    const nextMin =
      parsed === null ? min : Math.max(min, Math.min(clampedMax, parsed));
    setFocusedField(null);
    setMinText(formatNumberVi(nextMin));
    const next: [number, number] = [nextMin, clampedMax];
    latestRangeRef.current = next;
    onChange(next);
    onChangeEnd?.(next);
  };

  const commitMaxInput = () => {
    const parsed = parseDigits(maxText);
    const nextMax =
      parsed === null
        ? safeMax
        : Math.min(safeMax, Math.max(clampedMin, parsed));
    setFocusedField(null);
    setMaxText(formatNumberVi(nextMax));
    const next: [number, number] = [clampedMin, nextMax];
    latestRangeRef.current = next;
    onChange(next);
    onChangeEnd?.(next);
  };

  const leftRatio = (clampedMin - min) / span;
  const rightRatio = (clampedMax - min) / span;
  const leftPx = leftRatio * trackWidth;
  const rightPx = rightRatio * trackWidth;
  const isFiltered = clampedMin > min || clampedMax < safeMax;

  // Position floating tooltips cleanly inside track bounds without overlapping
  const halfTip = TOOLTIP_WIDTH / 2;
  const clampTipCenter = (x: number) =>
    trackWidth <= TOOLTIP_WIDTH
      ? trackWidth / 2
      : Math.max(halfTip, Math.min(trackWidth - halfTip, x));

  let minTipCenter = clampTipCenter(leftPx);
  let maxTipCenter = clampTipCenter(rightPx);
  const minGap = TOOLTIP_WIDTH + 6;
  if (trackWidth > minGap && maxTipCenter - minTipCenter < minGap) {
    const mid = (leftPx + rightPx) / 2;
    minTipCenter = clampTipCenter(mid - minGap / 2);
    maxTipCenter = clampTipCenter(minTipCenter + minGap);
    if (maxTipCenter > trackWidth - halfTip) {
      maxTipCenter = trackWidth - halfTip;
      minTipCenter = Math.max(halfTip, maxTipCenter - minGap);
    }
  }
  const mergeTooltip = clampedMin === clampedMax;

  return (
    <View style={st.wrapper}>
      <View style={st.headerRow}>
        <Text style={st.title}>{label}</Text>
        {isFiltered && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đặt lại khoảng giá"
            onPress={() => {
              const full: [number, number] = [min, safeMax];
              latestRangeRef.current = full;
              onChange(full);
              onChangeEnd?.(full);
            }}
            hitSlop={8}
          >
            <Text style={st.resetText}>Đặt lại giá</Text>
          </Pressable>
        )}
      </View>

      {/* Floating tooltips + dual-thumb slider */}
      <View style={st.sliderArea}>
        {/* Tooltip row */}
        <View style={st.tooltipLayer} pointerEvents="none">
          {trackWidth > 0 &&
            (mergeTooltip ? (
              <View
                style={[
                  st.tooltipPill,
                  { left: clampTipCenter(leftPx) - halfTip },
                ]}
              >
                <Text numberOfLines={1} style={st.tooltipText}>
                  {formatVndCompact(clampedMin)}
                </Text>
              </View>
            ) : (
              <>
                <View
                  style={[st.tooltipPill, { left: minTipCenter - halfTip }]}
                >
                  <Text numberOfLines={1} style={st.tooltipText}>
                    {formatVndCompact(clampedMin)}
                  </Text>
                </View>
                <View
                  style={[st.tooltipPill, { left: maxTipCenter - halfTip }]}
                >
                  <Text numberOfLines={1} style={st.tooltipText}>
                    {formatVndCompact(clampedMax)}
                  </Text>
                </View>
              </>
            ))}
        </View>

        {/* Track + Thumbs */}
        <View
          style={st.trackContainer}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && Math.abs(w - trackWidth) > 0.5) setTrackWidth(w);
          }}
        >
          <Pressable
            accessibilityLabel="Thanh chọn khoảng giá"
            onPress={(e) => handleTrackPress(e.nativeEvent.locationX)}
            style={st.trackPressable}
          >
            <View style={st.trackInactive} />
            {trackWidth > 0 && (
              <View
                pointerEvents="none"
                style={[
                  st.trackActive,
                  {
                    left: leftPx,
                    width: Math.max(0, rightPx - leftPx),
                  },
                ]}
              />
            )}
          </Pressable>

          {trackWidth > 0 && (
            <>
              {/* Left thumb (Min) */}
              <View
                {...leftResponder.panHandlers}
                accessibilityRole="adjustable"
                accessibilityLabel="Giá tối thiểu"
                accessibilityValue={{
                  min,
                  max: clampedMax,
                  now: clampedMin,
                  text: formatVndCompact(clampedMin),
                }}
                style={[
                  st.thumbHitBox,
                  {
                    left: leftPx - THUMB_HIT_SIZE / 2,
                    zIndex:
                      draggingThumb === "min"
                        ? 20
                        : clampedMin === clampedMax && clampedMax >= safeMax
                        ? 15
                        : 10,
                  },
                ]}
              >
                <View
                  style={[
                    st.thumbCircle,
                    draggingThumb === "min" && st.thumbCircleActive,
                  ]}
                />
              </View>

              {/* Right thumb (Max) */}
              <View
                {...rightResponder.panHandlers}
                accessibilityRole="adjustable"
                accessibilityLabel="Giá tối đa"
                accessibilityValue={{
                  min: clampedMin,
                  max: safeMax,
                  now: clampedMax,
                  text: formatVndCompact(clampedMax),
                }}
                style={[
                  st.thumbHitBox,
                  {
                    left: rightPx - THUMB_HIT_SIZE / 2,
                    zIndex: draggingThumb === "max" ? 20 : 12,
                  },
                ]}
              >
                <View
                  style={[
                    st.thumbCircle,
                    draggingThumb === "max" && st.thumbCircleActive,
                  ]}
                />
              </View>
            </>
          )}
        </View>
      </View>

      {/* Two split VND input boxes with currency unit "đ" AFTER the number */}
      <View style={st.inputsRow}>
        <View
          style={[
            st.inputBox,
            focusedField === "min" && st.inputBoxFocused,
          ]}
        >
          <TextInput
            accessibilityLabel="Giá tối thiểu (VNĐ)"
            keyboardType="number-pad"
            returnKeyType="done"
            placeholder="0"
            placeholderTextColor={Colors.textMuted}
            value={minText}
            onFocus={() => {
              setFocusedField("min");
              setMinText(String(clampedMin));
            }}
            onChangeText={(raw) => {
              const digits = raw.replace(/\D/g, "");
              setMinText(digits);
              const parsed = parseDigits(digits);
              if (parsed !== null && parsed >= min && parsed <= clampedMax) {
                const next: [number, number] = [parsed, clampedMax];
                latestRangeRef.current = next;
                onChange(next);
              }
            }}
            onBlur={commitMinInput}
            onSubmitEditing={commitMinInput}
            style={st.inputField}
          />
          <View style={st.unitBox}>
            <Text style={st.unitText}>đ</Text>
          </View>
        </View>

        <View
          style={[
            st.inputBox,
            focusedField === "max" && st.inputBoxFocused,
          ]}
        >
          <TextInput
            accessibilityLabel="Giá tối đa (VNĐ)"
            keyboardType="number-pad"
            returnKeyType="done"
            placeholder={formatNumberVi(safeMax)}
            placeholderTextColor={Colors.textMuted}
            value={maxText}
            onFocus={() => {
              setFocusedField("max");
              setMaxText(String(clampedMax));
            }}
            onChangeText={(raw) => {
              const digits = raw.replace(/\D/g, "");
              setMaxText(digits);
              const parsed = parseDigits(digits);
              if (parsed !== null && parsed >= clampedMin && parsed <= safeMax) {
                const next: [number, number] = [clampedMin, parsed];
                latestRangeRef.current = next;
                onChange(next);
              }
            }}
            onBlur={commitMaxInput}
            onSubmitEditing={commitMaxInput}
            style={st.inputField}
          />
          <View style={st.unitBox}>
            <Text style={st.unitText}>đ</Text>
          </View>
        </View>
      </View>
    </View>
  );
});

const st = StyleSheet.create({
  wrapper: {
    marginTop: 14,
    marginBottom: 4,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  title: {
    fontSize: 13,
    fontFamily: "JakartaSemiBold",
    color: Colors.primary,
  },
  resetText: {
    fontSize: 11.5,
    fontFamily: "JakartaSemiBold",
    color: Colors.champagneDeep,
  },
  sliderArea: {
    paddingHorizontal: THUMB_VISUAL_SIZE / 2,
    marginBottom: 10,
  },
  tooltipLayer: {
    height: 28,
    position: "relative",
    marginBottom: 4,
  },
  tooltipPill: {
    position: "absolute",
    top: 2,
    width: TOOLTIP_WIDTH,
    height: 24,
    borderRadius: Radii.sm,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    ...Shadows.sm,
  },
  tooltipText: {
    fontSize: 11,
    fontFamily: "Mono",
    color: "#FFFFFF",
  },
  trackContainer: {
    height: THUMB_HIT_SIZE,
    justifyContent: "center",
    position: "relative",
  },
  trackPressable: {
    height: THUMB_HIT_SIZE,
    justifyContent: "center",
  },
  trackInactive: {
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.borderHairline,
    width: "100%",
  },
  trackActive: {
    position: "absolute",
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.champagneDeep,
  },
  thumbHitBox: {
    position: "absolute",
    top: 0,
    width: THUMB_HIT_SIZE,
    height: THUMB_HIT_SIZE,
    alignItems: "center",
    justifyContent: "center",
  },
  thumbCircle: {
    width: THUMB_VISUAL_SIZE,
    height: THUMB_VISUAL_SIZE,
    borderRadius: THUMB_VISUAL_SIZE / 2,
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: Colors.primary,
    ...Shadows.md,
  },
  thumbCircleActive: {
    transform: [{ scale: 1.12 }],
    borderColor: Colors.champagneDeep,
  },
  inputsRow: {
    flexDirection: "row",
    gap: 10,
  },
  inputBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    height: 42,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    backgroundColor: Colors.surface,
    overflow: "hidden",
  },
  inputBoxFocused: {
    borderColor: Colors.primary,
    borderWidth: 1.5,
  },
  inputField: {
    flex: 1,
    height: "100%",
    paddingHorizontal: 10,
    fontSize: 13,
    fontFamily: "Mono",
    color: Colors.primary,
  },
  unitBox: {
    height: "100%",
    paddingHorizontal: 12,
    borderLeftWidth: 1,
    borderLeftColor: Colors.borderHairline,
    backgroundColor: Colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  unitText: {
    fontSize: 13,
    fontFamily: "Mono",
    color: Colors.textSecondary,
  },
});
