import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api } from "./api";
import { useSession } from "./session";

export type ChatChannel = "TRO_LY_AI" | "CHU_SHOP";

export interface ChatOrigin {
  x: number;
  y: number;
}

export interface OpenChatOptions {
  channel?: ChatChannel;
  prefill?: string;
  orderId?: string;
  vtonSessionId?: string;
  origin?: ChatOrigin;
}

interface ChatContextValue {
  isOpen: boolean;
  channel: ChatChannel;
  setChannel: (ch: ChatChannel) => void;
  openChat: (opts?: OpenChatOptions) => void;
  closeChat: () => void;
  origin: ChatOrigin | null;
  setBubbleOrigin: (origin: ChatOrigin) => void;
  aiSessionId: string;
  selectAiSession: (sessionId: string) => void;
  resetAiSession: () => void;
  guestSessionIds: string[];
  rememberGuestSession: (sessionId: string) => void;
  prefill: string;
  clearPrefill: () => void;
  attachedOrderId: string | null;
  attachedVtonSessionId: string | null;
  clearContextAttachment: () => void;
  unreadShopCount: number;
  setUnreadShopCount: (count: number) => void;
}

const SESSION_ID_REGEX = /^[A-Za-z0-9_-]{4,36}$/;
const GUEST_SESSION_KEY = "yofaso.chat.guest_ai_session";
const GUEST_SESSIONS_LIST_KEY = "yofaso.chat.guest_ai_sessions";
const MAX_GUEST_SESSIONS = 30;
const ChatContext = createContext<ChatContextValue | null>(null);

function userActiveSessionKey(userId: string) {
  return `yofaso.chat.active_ai_session.${userId}`;
}

function makeSessionId(prefix: string) {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 10) || "ai";
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${cleanPrefix}-${ts}-${rand}`.slice(0, 26);
}

function mergeSessionIds(existing: string[], incoming: string): string[] {
  if (!SESSION_ID_REGEX.test(incoming)) return existing;
  return [incoming, ...existing.filter((id) => id !== incoming)].slice(0, MAX_GUEST_SESSIONS);
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const userId = user?.userId ?? null;
  const [isOpen, setIsOpen] = useState(false);
  const [origin, setOrigin] = useState<ChatOrigin | null>(null);
  const [channel, setChannel] = useState<ChatChannel>("TRO_LY_AI");
  const [guestSessionId, setGuestSessionId] = useState<string>(() => makeSessionId("guest"));
  const [storedGuestSessions, setStoredGuestSessions] = useState<string[]>([]);
  const [userSessionOverride, setUserSessionOverride] = useState<{
    ownerId: string;
    sessionId: string;
  } | null>(null);
  const [prefill, setPrefill] = useState("");
  const [attachedOrderId, setAttachedOrderId] = useState<string | null>(null);
  const [attachedVtonSessionId, setAttachedVtonSessionId] = useState<string | null>(null);
  const [unreadState, setUnreadState] = useState<{ ownerId: string; count: number }>({
    ownerId: "",
    count: 0,
  });

  const aiSessionId = userId
    ? userSessionOverride?.ownerId === userId
      ? userSessionOverride.sessionId
      : `ai-${userId}`
    : guestSessionId;

  const guestSessionIds = useMemo(
    () => (userId ? [] : mergeSessionIds(storedGuestSessions, guestSessionId)),
    [userId, storedGuestSessions, guestSessionId],
  );

  const unreadShopCount = userId && unreadState.ownerId === userId ? unreadState.count : 0;

  const setUnreadShopCount = useCallback(
    (count: number) => {
      if (userId) setUnreadState({ ownerId: userId, count });
    },
    [userId],
  );

  // Khôi phục phiên AI gần nhất của khách đã đăng nhập từ AsyncStorage
  useEffect(() => {
    if (!userId) return;
    let active = true;
    AsyncStorage.getItem(userActiveSessionKey(userId))
      .then((saved) => {
        if (!active) return;
        if (saved && SESSION_ID_REGEX.test(saved)) {
          setUserSessionOverride({ ownerId: userId, sessionId: saved });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);

  // Khôi phục mã phiên & danh sách phiên cũ của khách vãng lai từ AsyncStorage
  useEffect(() => {
    if (userId) return;
    let active = true;
    Promise.all([
      AsyncStorage.getItem(GUEST_SESSION_KEY),
      AsyncStorage.getItem(GUEST_SESSIONS_LIST_KEY),
    ])
      .then(([saved, rawList]) => {
        if (!active) return;
        let parsedList: string[] = [];
        if (rawList) {
          try {
            const arr = JSON.parse(rawList);
            if (Array.isArray(arr)) {
              parsedList = arr
                .filter((v): v is string => typeof v === "string" && SESSION_ID_REGEX.test(v))
                .slice(0, MAX_GUEST_SESSIONS);
            }
          } catch {
            // Bỏ qua dữ liệu danh sách hỏng
          }
        }
        if (saved && SESSION_ID_REGEX.test(saved)) {
          setGuestSessionId(saved);
          setStoredGuestSessions(mergeSessionIds(parsedList, saved));
        } else {
          const fresh = makeSessionId("guest");
          setGuestSessionId(fresh);
          setStoredGuestSessions(parsedList);
          void AsyncStorage.setItem(GUEST_SESSION_KEY, fresh).catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);

  // Kiểm tra nhẹ tin chưa đọc từ Chủ shop khi người dùng đã đăng nhập
  useEffect(() => {
    if (!userId) return;
    let mounted = true;
    const checkUnread = () => {
      api<{ unreadCount: number }>("/chat/messages?channel=CHU_SHOP&limit=1")
        .then((res) => {
          if (mounted) setUnreadState({ ownerId: userId, count: res.unreadCount || 0 });
        })
        .catch(() => {});
    };
    checkUnread();
    const timer = setInterval(checkUnread, 15000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [userId]);

  const setBubbleOrigin = useCallback((next: ChatOrigin) => {
    setOrigin(next);
  }, []);

  const openChat = useCallback((opts?: OpenChatOptions) => {
    if (opts?.channel) setChannel(opts.channel);
    if (opts?.prefill !== undefined) setPrefill(opts.prefill);
    if (opts?.orderId !== undefined) setAttachedOrderId(opts.orderId || null);
    if (opts?.vtonSessionId !== undefined) setAttachedVtonSessionId(opts.vtonSessionId || null);
    if (opts?.origin) setOrigin(opts.origin);
    setIsOpen(true);
  }, []);

  const closeChat = useCallback(() => {
    setIsOpen(false);
  }, []);

  const rememberGuestSession = useCallback(
    (sessionId: string) => {
      if (userId || !SESSION_ID_REGEX.test(sessionId)) return;
      setStoredGuestSessions((prev) => {
        const next = mergeSessionIds(prev, sessionId);
        void AsyncStorage.setItem(GUEST_SESSIONS_LIST_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [userId],
  );

  const selectAiSession = useCallback(
    (sessionId: string) => {
      const clean = sessionId.trim();
      if (!SESSION_ID_REGEX.test(clean)) return;
      if (userId) {
        setUserSessionOverride({ ownerId: userId, sessionId: clean });
        void AsyncStorage.setItem(userActiveSessionKey(userId), clean).catch(() => {});
      } else {
        setGuestSessionId(clean);
        void AsyncStorage.setItem(GUEST_SESSION_KEY, clean).catch(() => {});
        rememberGuestSession(clean);
      }
      setAttachedOrderId(null);
      setAttachedVtonSessionId(null);
    },
    [userId, rememberGuestSession],
  );

  const resetAiSession = useCallback(() => {
    if (userId) {
      const fresh = makeSessionId(`ai-${userId.slice(-4)}`);
      setUserSessionOverride({ ownerId: userId, sessionId: fresh });
      void AsyncStorage.setItem(userActiveSessionKey(userId), fresh).catch(() => {});
    } else {
      const fresh = makeSessionId("guest");
      setGuestSessionId(fresh);
      void AsyncStorage.setItem(GUEST_SESSION_KEY, fresh).catch(() => {});
    }
    setAttachedOrderId(null);
    setAttachedVtonSessionId(null);
  }, [userId]);

  const clearPrefill = useCallback(() => setPrefill(""), []);
  const clearContextAttachment = useCallback(() => {
    setAttachedOrderId(null);
    setAttachedVtonSessionId(null);
  }, []);

  const value = useMemo<ChatContextValue>(
    () => ({
      isOpen,
      channel,
      setChannel,
      openChat,
      closeChat,
      origin,
      setBubbleOrigin,
      aiSessionId,
      selectAiSession,
      resetAiSession,
      guestSessionIds,
      rememberGuestSession,
      prefill,
      clearPrefill,
      attachedOrderId,
      attachedVtonSessionId,
      clearContextAttachment,
      unreadShopCount,
      setUnreadShopCount,
    }),
    [
      isOpen,
      channel,
      openChat,
      closeChat,
      origin,
      setBubbleOrigin,
      aiSessionId,
      selectAiSession,
      resetAiSession,
      guestSessionIds,
      rememberGuestSession,
      prefill,
      clearPrefill,
      attachedOrderId,
      attachedVtonSessionId,
      clearContextAttachment,
      unreadShopCount,
      setUnreadShopCount,
    ],
  );

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

export function useChatModal() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChatModal must be used inside ChatProvider");
  return ctx;
}
