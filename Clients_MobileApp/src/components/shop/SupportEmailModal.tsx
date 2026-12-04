import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors, Fonts, Radii, Shadows } from "@/constants/theme";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { SHOP_SUPPORT, openSupportEmail } from "@/lib/support-config";
import { ScalePressable } from "./MotionPrimitives";

interface SupportEmailModalProps {
  visible: boolean;
  recipientEmail?: string;
  initialSubject?: string;
  onClose: () => void;
}

const DEFAULT_SUBJECT = "[YoFaSo Shop] Yêu cầu hỗ trợ khách hàng";

export function SupportEmailModal({
  visible,
  recipientEmail,
  initialSubject = DEFAULT_SUBJECT,
  onClose,
}: SupportEmailModalProps) {
  const { user } = useSession();
  const toEmail = (recipientEmail || SHOP_SUPPORT.email).trim();
  const accountEmail = (user?.email || "").trim();
  const hasAccountEmail = Boolean(accountEmail);

  const [senderEmail, setSenderEmail] = useState(accountEmail);
  const [subject, setSubject] = useState(initialSubject);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; tone: "success" | "error" } | null>(null);

  const handleClose = () => {
    setFeedback(null);
    setSubject(initialSubject || DEFAULT_SUBJECT);
    setSenderEmail(accountEmail);
    onClose();
  };

  const handleSend = async () => {
    const fromEmail = (hasAccountEmail ? accountEmail : senderEmail).trim();
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fromEmail)) {
      setFeedback({ text: "Vui lòng nhập địa chỉ email hợp lệ của bạn để CSKH phản hồi.", tone: "error" });
      return;
    }
    if (!cleanSubject) {
      setFeedback({ text: "Vui lòng nhập tiêu đề email.", tone: "error" });
      return;
    }
    if (!cleanMessage) {
      setFeedback({ text: "Vui lòng nhập nội dung cần hỗ trợ.", tone: "error" });
      return;
    }

    setSending(true);
    setFeedback(null);
    try {
      const res = await api<{ sent: boolean; from: string; to: string }>("/support/email", "POST", {
        senderEmail: fromEmail,
        senderName: user?.fullName || undefined,
        subject: cleanSubject,
        message: cleanMessage,
      });
      setMessage("");
      setFeedback({
        text: `Đã gửi email thành công từ ${res?.from || fromEmail} tới ${res?.to || toEmail}. Chủ shop sẽ phản hồi về email của bạn.`,
        tone: "success",
      });
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : "Không thể gửi email lúc này. Vui lòng thử lại.",
        tone: "error",
      });
    } finally {
      setSending(false);
    }
  };

  const handleOpenDeviceMailApp = () => {
    const fromEmail = (hasAccountEmail ? accountEmail : senderEmail).trim();
    const bodyText = message.trim()
      ? `${message.trim()}${fromEmail ? `\n\n---\nEmail tài khoản YoFaSo: ${fromEmail}` : ""}`
      : `Xin chào YoFaSo Shop,\nMình cần hỗ trợ về: ${fromEmail ? `\n\n---\nEmail tài khoản YoFaSo: ${fromEmail}` : ""}`;
    void openSupportEmail(toEmail, subject.trim() || DEFAULT_SUBJECT, bodyText);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={st.backdrop}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} />
        <View style={st.card}>
          <View style={st.header}>
            <View style={st.headerTitleRow}>
              <View style={st.iconBadge}>
                <Ionicons name="mail" size={18} color={Colors.champagneDeep} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.title}>Gửi Email CSKH</Text>
                <Text style={st.subtitle}>Phản hồi trực tiếp về email tài khoản của bạn</Text>
              </View>
            </View>
            <Pressable
              onPress={handleClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Đóng hộp thoại gửi email"
              style={st.closeBtn}
            >
              <Ionicons name="close" size={20} color={Colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={st.form}>
              <View style={st.field}>
                <View style={st.labelRow}>
                  <Text style={st.label}>Từ (Email gửi)</Text>
                  {hasAccountEmail && (
                    <View style={st.accountTag}>
                      <Ionicons name="checkmark-circle" size={12} color={Colors.statusSuccess} />
                      <Text style={st.accountTagText}>Email tài khoản</Text>
                    </View>
                  )}
                </View>
                <TextInput
                  value={hasAccountEmail ? accountEmail : senderEmail}
                  onChangeText={setSenderEmail}
                  editable={!hasAccountEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholder="Nhập email của bạn (VD: khach@gmail.com)"
                  placeholderTextColor={Colors.textMuted}
                  style={[st.input, hasAccountEmail && st.inputReadonly]}
                />
              </View>

              <View style={st.field}>
                <Text style={st.label}>Đến (Email CSKH YoFaSo)</Text>
                <View style={[st.input, st.inputReadonly, st.readonlyRow]}>
                  <Ionicons name="storefront-outline" size={14} color={Colors.champagneDeep} />
                  <Text style={st.readonlyText} numberOfLines={1}>
                    {toEmail}
                  </Text>
                </View>
              </View>

              <View style={st.field}>
                <Text style={st.label}>Tiêu đề</Text>
                <TextInput
                  value={subject}
                  onChangeText={setSubject}
                  maxLength={160}
                  placeholder="Nhập tiêu đề cần hỗ trợ"
                  placeholderTextColor={Colors.textMuted}
                  style={st.input}
                />
              </View>

              <View style={st.field}>
                <Text style={st.label}>Nội dung</Text>
                <TextInput
                  value={message}
                  onChangeText={setMessage}
                  multiline
                  maxLength={3000}
                  textAlignVertical="top"
                  placeholder="Mô tả mã đơn hàng, size cần đổi hoặc câu hỏi của bạn..."
                  placeholderTextColor={Colors.textMuted}
                  style={[st.input, st.textarea]}
                />
              </View>

              {feedback && (
                <View
                  style={[
                    st.feedbackBox,
                    feedback.tone === "success" ? st.feedbackSuccess : st.feedbackError,
                  ]}
                >
                  <Ionicons
                    name={feedback.tone === "success" ? "checkmark-circle" : "alert-circle"}
                    size={16}
                    color={feedback.tone === "success" ? Colors.statusSuccess : Colors.statusDanger}
                  />
                  <Text
                    style={[
                      st.feedbackText,
                      feedback.tone === "success"
                        ? { color: Colors.statusSuccess }
                        : { color: Colors.statusDanger },
                    ]}
                  >
                    {feedback.text}
                  </Text>
                </View>
              )}

              <ScalePressable
                accessibilityRole="button"
                accessibilityLabel="Gửi email hỗ trợ"
                disabled={sending}
                onPress={() => void handleSend()}
                style={[st.primaryBtn, sending && { opacity: 0.65 }]}
              >
                {sending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="send" size={16} color="#FFFFFF" />
                )}
                <Text style={st.primaryBtnText}>{sending ? "Đang gửi email..." : "Gửi Email ngay"}</Text>
              </ScalePressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Mở ứng dụng Mail trên điện thoại"
                onPress={handleOpenDeviceMailApp}
                style={st.externalLinkBtn}
              >
                <Ionicons name="open-outline" size={14} color={Colors.textSecondary} />
                <Text style={st.externalLinkText}>Hoặc mở ứng dụng Mail trên điện thoại</Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    padding: 16,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.xl,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    padding: 18,
    maxHeight: "88%",
    ...Shadows.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 14,
  },
  headerTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.champagneSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: Fonts.editorial,
    fontSize: 18,
    color: Colors.primary,
  },
  subtitle: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  closeBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  form: {
    gap: 12,
  },
  field: {
    gap: 5,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12,
    color: Colors.primary,
  },
  accountTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radii.full,
    backgroundColor: Colors.statusSuccessSubtle,
  },
  accountTagText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 10.5,
    color: Colors.statusSuccess,
  },
  input: {
    minHeight: 44,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: Colors.borderHairline,
    backgroundColor: Colors.canvas,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: Fonts.sans,
    fontSize: 13.5,
    color: Colors.primary,
  },
  inputReadonly: {
    backgroundColor: Colors.surfaceMuted,
    color: Colors.textSecondary,
  },
  readonlyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  readonlyText: {
    flex: 1,
    fontFamily: Fonts.mono,
    fontSize: 12.5,
    color: Colors.textSecondary,
  },
  textarea: {
    minHeight: 112,
    lineHeight: 20,
  },
  feedbackBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    padding: 10,
    borderRadius: Radii.md,
    borderWidth: 1,
  },
  feedbackSuccess: {
    backgroundColor: Colors.statusSuccessSubtle,
    borderColor: "rgba(5, 150, 105, 0.25)",
  },
  feedbackError: {
    backgroundColor: "#FEF2F2",
    borderColor: "rgba(220, 38, 38, 0.25)",
  },
  feedbackText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 12.5,
    lineHeight: 18,
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: Radii.lg,
    backgroundColor: Colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 2,
  },
  primaryBtnText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
    color: "#FFFFFF",
  },
  externalLinkBtn: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  externalLinkText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Colors.textSecondary,
    textDecorationLine: "underline",
  },
});
