import { useEffect, useState } from "react";
import { StyleSheet, View, type ImageProps, type StyleProp, type ViewStyle } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import { api, imageSource } from "@/lib/api";
import { registerSignOutCleanup } from "@/lib/session";
import { Colors } from "@/constants/theme";
import { SkeletonBox } from "./Skeleton";

const CACHE_SUBDIR = FileSystem.cacheDirectory ? `${FileSystem.cacheDirectory}private-img-v1/` : null;
const resolvedUris = new Map<string, string>();
const inFlightDownloads = new Map<string, Promise<string>>();
let dirReadyPromise: Promise<void> | null = null;
let cleanupRegistered = false;

function hashCacheKey(raw: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    h1 ^= raw.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `${(h1 >>> 0).toString(36)}-${raw.length}`;
}

function ensureCacheDir(): Promise<void> {
  if (!CACHE_SUBDIR) return Promise.resolve();
  if (!cleanupRegistered) {
    cleanupRegistered = true;
    registerSignOutCleanup(async () => {
      resolvedUris.clear();
      inFlightDownloads.clear();
      dirReadyPromise = null;
      await FileSystem.deleteAsync(CACHE_SUBDIR, { idempotent: true }).catch(() => {});
    });
  }
  if (!dirReadyPromise) {
    dirReadyPromise = FileSystem.makeDirectoryAsync(CACHE_SUBDIR, { intermediates: true }).catch(() => {});
  }
  return dirReadyPromise;
}

export function PrivateImage({ assetId, customSource, thumbnail, onError, style, ...props }: Omit<ImageProps, "source" | "onError"> & {
  assetId?: string;
  customSource?: { uri: string; headers?: Record<string, string> };
  thumbnail?: boolean;
  onError?: (message?: string) => void;
}) {
  const reducedMotion = useReducedMotion();
  const customUri = customSource?.uri;
  const customAuth = customSource?.headers?.Authorization;
  const cacheKey = customUri ? customUri : `${assetId ?? ""}|${thumbnail ? "1" : "0"}`;
  const memHit = cacheKey ? resolvedUris.get(cacheKey) : undefined;
  const [loaded, setLoaded] = useState<{ cacheKey: string; uri?: string; error?: string } | undefined>(
    memHit ? { cacheKey, uri: memHit } : undefined,
  );

  useEffect(() => {
    if (!customUri && !assetId) return;
    if (resolvedUris.has(cacheKey)) return;

    let active = true;
    async function load() {
      if (!CACHE_SUBDIR) throw new Error("Không có thư mục lưu ảnh tạm.");
      await ensureCacheDir();
      const targetPath = `${CACHE_SUBDIR}${hashCacheKey(cacheKey)}.png`;

      const existing = await FileSystem.getInfoAsync(targetPath).catch(() => null);
      if (existing?.exists && (existing as any).size > 0) {
        resolvedUris.set(cacheKey, existing.uri);
        return existing.uri;
      }

      let dl = inFlightDownloads.get(cacheKey);
      if (!dl) {
        dl = (async () => {
          const runDownload = () => {
            const source = customUri
              ? { uri: customUri, headers: customAuth ? { Authorization: customAuth } : undefined }
              : imageSource(assetId!, thumbnail);
            return FileSystem.downloadAsync(source.uri, targetPath, { headers: source.headers });
          };
          let response = await runDownload();
          if (response.status === 401) {
            await api("/me");
            response = await runDownload();
          }
          if (response.status !== 200) {
            await FileSystem.deleteAsync(targetPath, { idempotent: true }).catch(() => {});
            throw new Error("Máy chủ trả HTTP " + response.status + " khi tải ảnh.");
          }
          resolvedUris.set(cacheKey, response.uri);
          return response.uri;
        })().finally(() => {
          inFlightDownloads.delete(cacheKey);
        });
        inFlightDownloads.set(cacheKey, dl);
      }

      return dl;
    }

    void load()
      .then((uri) => {
        if (active) setLoaded({ cacheKey, uri });
      })
      .catch((error: Error) => {
        if (active) setLoaded({ cacheKey, error: error.message });
      });

    return () => {
      active = false;
    };
  }, [cacheKey, assetId, thumbnail, customUri, customAuth]);

  const current = memHit
    ? { cacheKey, uri: memHit }
    : loaded?.cacheKey === cacheKey
      ? loaded
      : undefined;

  useEffect(() => {
    if (current?.error) onError?.(current.error);
  }, [current?.error, onError]);

  if (current?.uri) {
    return (
      <Animated.Image
        {...props}
        style={style}
        entering={reducedMotion || Boolean(memHit) ? undefined : FadeIn.duration(180)}
        onError={() => onError?.("Thiết bị không giải mã được ảnh.")}
        source={{ uri: current.uri }}
      />
    );
  }

  if (current?.error) {
    return (
      <View style={[style as StyleProp<ViewStyle>, st.errorPlaceholder]}>
        <SkeletonBox style={StyleSheet.absoluteFill} borderRadius={0} staticOnly />
        <Ionicons name="image-outline" size={24} color={Colors.textMuted} />
      </View>
    );
  }

  return <SkeletonBox style={style as StyleProp<ViewStyle>} borderRadius={0} />;
}

const st = StyleSheet.create({
  errorPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
});
