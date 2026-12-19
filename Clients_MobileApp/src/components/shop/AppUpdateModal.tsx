import { Ionicons } from "@expo/vector-icons";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Colors, Fonts, Radii, Shadows } from "@/constants/theme";
import { formatBytes } from "@/lib/app-update-version";
import { useAppUpdater } from "@/lib/app-updater";

export function AppUpdateModal() {
  const {
    installedVersion,
    availableUpdate,
    status,
    progress,
    errorMessage,
    modalVisible,
    startUpdate,
    cancelUpdate,
    openPermissionSettings,
    installDownloadedApk,
    snoozeUpdate,
    closeUpdateModal,
    openReleasePage,
  } = useAppUpdater();

  if (!modalVisible || !availableUpdate) return null;

  const isDownloading = status === "downloading";
  const isPermissionNeeded = status === "permission_needed";
  const isReadyToInstall = status === "ready_to_install";
  const isError = status === "error";
  const knownPercent = progress.percent >= 0 ? Math.min(100, Math.max(0, progress.percent)) : null;

  return (
    <Modal
      visible={modalVisible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!isDownloading) {
          closeUpdateModal();
        }
      }}
    >
      <View style={st.backdrop}>
        <View style={st.card}>
          {/* Header Badge & Icon */}
          <View style={st.headerRow}>
            <View style={st.iconBadge}>
              <Ionicons
                name={
                  isPermissionNeeded
                    ? "shield-checkmark-outline"
                    : isReadyToInstall
                      ? "checkmark-circle-outline"
                      : "cloud-download-outline"
                }
                size={22}
                color={Colors.champagneDeep}
              />
            </View>
            <View style={{ flex: 1 }}>
              <View style={st.pill}>
                <Text style={st.pillText}>CẬP NHẬT ỨNG DỤNG</Text>
              </View>
              <Text style={st.title}>
                {isPermissionNeeded
                  ? "Cấp quyền cài đặt"
                  : isReadyToInstall
                    ? "Sẵn sàng cài đặt"
                    : isDownloading
                      ? "Đang tải bản cập nhật"
                      : "Đã có phiên bản mới"}
              </Text>
            </View>
          </View>

          {/* Version transition pill */}
          <View style={st.versionRow}>
            <Text style={st.versionMono}>
              v{installedVersion.versionName} → v{availableUpdate.versionName}
            </Text>
            {availableUpdate.apkSize > 0 && (
              <Text style={st.sizeMono}>{formatBytes(availableUpdate.apkSize)}</Text>
            )}
          </View>

          {/* Debug build warning when testing locally */}
          {installedVersion.isDebuggable && (
            <View style={st.warningBox}>
              <Ionicons name="information-circle-outline" size={16} color={Colors.statusWarning} />
              <Text style={st.warningText}>
                Bạn đang chạy bản Debug nội bộ. Khi cài đè APK Release từ GitHub có thể cần gỡ bản Debug trước.
              </Text>
            </View>
          )}

          {/* Release notes */}
          {!!availableUpdate.notes && !isDownloading && !isPermissionNeeded && (
            <ScrollView
              style={st.notesScroll}
              contentContainerStyle={st.notesContent}
              showsVerticalScrollIndicator={false}
            >
              <Text style={st.notesLabel}>Có gì mới</Text>
              <Text style={st.notesText}>{availableUpdate.notes}</Text>
            </ScrollView>
          )}

          {/* Downloading progress */}
          {isDownloading && (
            <View style={st.progressBox}>
              <View style={st.progressTrack}>
                <View
                  style={[
                    st.progressFill,
                    { width: `${knownPercent ?? 25}%` },
                  ]}
                />
              </View>
              <View style={st.progressMetaRow}>
                <Text style={st.progressBytes}>
                  {progress.totalBytes > 0
                    ? `${formatBytes(progress.bytesDownloaded)} / ${formatBytes(progress.totalBytes)}`
                    : formatBytes(progress.bytesDownloaded)}
                </Text>
                <Text style={st.progressPercent}>
                  {knownPercent !== null ? `${knownPercent}%` : "Đang tải..."}
                </Text>
              </View>
              <View style={st.hintRow}>
                <ActivityIndicator size="small" color={Colors.champagneDeep} />
                <Text style={st.hintText}>
                  Tệp APK sẽ được xác thực SHA-256 trước khi cài đặt.
                </Text>
              </View>
            </View>
          )}

          {/* Unknown sources permission prompt */}
          {isPermissionNeeded && (
            <View style={st.infoBox}>
              <Text style={st.infoText}>
                Để cài đặt bản cập nhật trực tiếp trong app, hãy bật mục{" "}
                <Text style={{ fontFamily: Fonts.sansSemiBold }}>
                  Cho phép cài đặt ứng dụng từ nguồn này
                </Text>{" "}
                cho YoFaSo Shop, sau đó quay lại ứng dụng — quá trình cài đặt sẽ tự tiếp tục.
              </Text>
            </View>
          )}

          {/* Ready to install confirmation */}
          {isReadyToInstall && (
            <View style={st.successBox}>
              <Ionicons name="checkmark-circle" size={18} color={Colors.statusSuccess} />
              <Text style={st.successText}>
                Đã tải xong và xác thực an toàn. Chạm &quot;Cài đặt ngay&quot; nếu hộp thoại cập nhật chưa hiện.
              </Text>
            </View>
          )}

          {/* Error state */}
          {isError && !!errorMessage && (
            <View style={st.errorBox}>
              <Ionicons name="alert-circle-outline" size={18} color={Colors.statusDanger} />
              <Text style={st.errorText}>{errorMessage}</Text>
            </View>
          )}

          {/* Action buttons */}
          <View style={st.actions}>
            {isDownloading ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hủy tải bản cập nhật"
                onPress={() => void cancelUpdate()}
                style={({ pressed }) => [st.secondaryBtn, pressed && st.btnPressed]}
              >
                <Text style={st.secondaryBtnText}>Hủy tải</Text>
              </Pressable>
            ) : isPermissionNeeded ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Mở cài đặt cấp quyền cài ứng dụng"
                  onPress={() => void openPermissionSettings()}
                  style={({ pressed }) => [st.primaryBtn, pressed && st.btnPressed]}
                >
                  <Text style={st.primaryBtnText}>Mở cài đặt quyền</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Đóng hộp thoại cập nhật"
                  onPress={closeUpdateModal}
                  style={({ pressed }) => [st.secondaryBtn, pressed && st.btnPressed]}
                >
                  <Text style={st.secondaryBtnText}>Đóng</Text>
                </Pressable>
              </>
            ) : isReadyToInstall ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cài đặt bản cập nhật ngay"
                  onPress={() => void installDownloadedApk()}
                  style={({ pressed }) => [st.primaryBtn, pressed && st.btnPressed]}
                >
                  <Text style={st.primaryBtnText}>Cài đặt ngay</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Để sau"
                  onPress={() => void snoozeUpdate()}
                  style={({ pressed }) => [st.secondaryBtn, pressed && st.btnPressed]}
                >
                  <Text style={st.secondaryBtnText}>Để sau</Text>
                </Pressable>
              </>
            ) : isError ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Thử tải lại bản cập nhật"
                  onPress={() => void startUpdate()}
                  style={({ pressed }) => [st.primaryBtn, pressed && st.btnPressed]}
                >
                  <Text style={st.primaryBtnText}>Thử lại</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Mở trang tải thủ công trên GitHub"
                  onPress={() => void openReleasePage()}
                  style={({ pressed }) => [st.ghostBtn, pressed && st.btnPressed]}
                >
                  <Text style={st.ghostBtnText}>Mở trang tải thủ công trên GitHub</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Đóng"
                  onPress={closeUpdateModal}
                  style={({ pressed }) => [st.secondaryBtn, pressed && st.btnPressed]}
                >
                  <Text style={st.secondaryBtnText}>Đóng</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    installedVersion.nativeReady ? "Cập nhật ngay" : "Mở GitHub tải APK"
                  }
                  onPress={() => void startUpdate()}
                  style={({ pressed }) => [st.primaryBtn, pressed && st.btnPressed]}
                >
                  <Ionicons name="download-outline" size={18} color="#FFFFFF" />
                  <Text style={st.primaryBtnText}>
                    {installedVersion.nativeReady ? "Cập nhật ngay" : "Mở GitHub tải APK"}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Để sau"
                  onPress={() => void snoozeUpdate()}
                  style={({ pressed }) => [st.secondaryBtn, pressed && st.btnPressed]}
                >
                  <Text style={st.secondaryBtnText}>Để sau</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.52)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 22,
  },
  card: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: Colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 20,
    gap: 14,
    ...Shadows.lg,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.champagneSubtle,
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  pill: {
    alignSelf: "flex-start",
    backgroundColor: Colors.champagneSubtle,
    borderRadius: Radii.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginBottom: 4,
  },
  pillText: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    color: Colors.champagneDeep,
    letterSpacing: 0.6,
  },
  title: {
    fontFamily: Fonts.editorial,
    fontSize: 19,
    color: Colors.primary,
  },
  versionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: Colors.canvas,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  versionMono: {
    fontFamily: Fonts.mono,
    fontSize: 13,
    color: Colors.primary,
    fontVariant: ["tabular-nums"],
  },
  sizeMono: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    color: Colors.textSecondary,
    fontVariant: ["tabular-nums"],
  },
  warningBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 10,
    borderRadius: Radii.md,
    backgroundColor: Colors.statusWarningSubtle,
    borderWidth: 1,
    borderColor: "rgba(217, 119, 6, 0.25)",
  },
  warningText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 17,
    color: Colors.primary,
  },
  notesScroll: {
    maxHeight: 130,
    backgroundColor: Colors.canvas,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
  },
  notesContent: {
    padding: 12,
    gap: 4,
  },
  notesLabel: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12,
    color: Colors.primary,
  },
  notesText: {
    fontFamily: Fonts.sans,
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.textSecondary,
  },
  progressBox: {
    gap: 8,
    padding: 12,
    borderRadius: Radii.md,
    backgroundColor: Colors.canvas,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
  },
  progressTrack: {
    height: 8,
    borderRadius: Radii.full,
    backgroundColor: Colors.borderHairline,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: Radii.full,
    backgroundColor: Colors.champagneDeep,
  },
  progressMetaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progressBytes: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    color: Colors.textSecondary,
    fontVariant: ["tabular-nums"],
  },
  progressPercent: {
    fontFamily: Fonts.mono,
    fontSize: 12,
    color: Colors.primary,
    fontVariant: ["tabular-nums"],
  },
  hintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 2,
  },
  hintText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 11.5,
    color: Colors.textMuted,
  },
  infoBox: {
    padding: 12,
    borderRadius: Radii.md,
    backgroundColor: Colors.champagneSubtle,
    borderWidth: 1,
    borderColor: "rgba(197, 168, 128, 0.45)",
  },
  infoText: {
    fontFamily: Fonts.sans,
    fontSize: 12.5,
    lineHeight: 19,
    color: Colors.primary,
  },
  successBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: Radii.md,
    backgroundColor: Colors.statusSuccessSubtle,
    borderWidth: 1,
    borderColor: "rgba(5, 150, 105, 0.25)",
  },
  successText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.primary,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderRadius: Radii.md,
    backgroundColor: Colors.statusDangerSubtle,
    borderWidth: 1,
    borderColor: "rgba(220, 38, 38, 0.25)",
  },
  errorText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.statusDanger,
  },
  actions: {
    gap: 8,
    marginTop: 2,
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: Radii.md,
    backgroundColor: Colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
    color: "#FFFFFF",
  },
  secondaryBtn: {
    minHeight: 48,
    borderRadius: Radii.md,
    backgroundColor: Colors.surfaceMuted,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  secondaryBtnText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
    color: Colors.primary,
  },
  ghostBtn: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  ghostBtnText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12.5,
    color: Colors.champagneDeep,
    textDecorationLine: "underline",
  },
  btnPressed: {
    opacity: 0.84,
  },
});
