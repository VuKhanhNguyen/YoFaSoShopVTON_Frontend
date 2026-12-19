import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AppState,
  DeviceEventEmitter,
  Linking,
  NativeModules,
  Platform,
} from "react-native";
import {
  LATEST_MANIFEST_URL,
  RELEASES_API_URL,
  computeVersionCodeFromTag,
  isNewerRelease,
  parseLatestManifest,
  parseSha256Text,
  selectLatestMobileRelease,
  type GitHubReleasePayload,
  type InstalledAppVersion,
  type RemoteReleaseInfo,
} from "@/lib/app-update-version";

const SNOOZE_STORAGE_KEY = "yfs_update_snooze_v1";
const SNOOZE_DURATION_MS = 24 * 60 * 60 * 1000;
const AUTO_CHECK_DELAY_MS = 2500;
const FETCH_TIMEOUT_MS = 10_000;
const PROGRESS_EVENT = "AppUpdateDownloadProgress";

export type AppUpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "permission_needed"
  | "ready_to_install"
  | "error";

export interface DownloadProgress {
  bytesDownloaded: number;
  totalBytes: number;
  percent: number;
}

export interface CheckUpdateResult {
  status: "update-available" | "up-to-date" | "unsupported" | "error";
  release?: RemoteReleaseInfo;
  message: string;
}

interface AppUpdateNativeModule {
  getAppVersion(): Promise<{
    versionName: string;
    versionCode: number;
    packageName: string;
    isDebuggable: boolean;
  }>;
  canRequestPackageInstalls(): Promise<boolean>;
  openUnknownSourcesSettings(): Promise<boolean>;
  downloadApk(
    url: string,
    fileName: string,
    expectedSha256: string | null,
    expectedSize: number
  ): Promise<{ filePath: string; sha256: string; size: number }>;
  cancelDownload(): Promise<boolean>;
  installApk(filePath: string): Promise<boolean>;
  cleanupCachedApks(): Promise<number>;
}

const nativeUpdater: AppUpdateNativeModule | undefined =
  Platform.OS === "android"
    ? (NativeModules.AppUpdateModule as AppUpdateNativeModule | undefined)
    : undefined;

const hasNativeUpdater = Boolean(
  nativeUpdater &&
    typeof nativeUpdater.getAppVersion === "function" &&
    typeof nativeUpdater.downloadApk === "function" &&
    typeof nativeUpdater.installApk === "function"
);

function fallbackInstalledVersion(): InstalledAppVersion {
  const versionName = Constants.expoConfig?.version || "1.0.0";
  const configuredCode = Constants.expoConfig?.android?.versionCode;
  const versionCode =
    typeof configuredCode === "number" && configuredCode > 0
      ? configuredCode
      : computeVersionCodeFromTag(versionName) || 1;
  return {
    versionName,
    versionCode,
    packageName: Constants.expoConfig?.android?.package || "com.yofaso.shop",
    isDebuggable: Boolean(__DEV__),
    nativeReady: hasNativeUpdater,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLatestReleaseFromGitHub(): Promise<RemoteReleaseInfo | null> {
  // Primary: CDN-hosted latest.json from GitHub Releases (no 60 req/hr API rate limit)
  try {
    const manifestRes = await fetchWithTimeout(
      `${LATEST_MANIFEST_URL}?t=${Date.now()}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "Cache-Control": "no-cache",
        },
      },
      8000
    );
    if (manifestRes.ok) {
      const json: unknown = await manifestRes.json();
      const parsed = parseLatestManifest(json);
      if (parsed) {
        return parsed;
      }
    }
  } catch {
    // Fall through to GitHub Releases API
  }

  // Fallback: GitHub Releases API filtered to mobile-v* tags
  const apiRes = await fetchWithTimeout(RELEASES_API_URL, {
    method: "GET",
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "YoFaSoShop-Android-Updater",
    },
  });

  if (!apiRes.ok) {
    if (apiRes.status === 403 || apiRes.status === 429) {
      throw new Error("GitHub đang giới hạn tần suất kiểm tra. Vui lòng thử lại sau ít phút.");
    }
    throw new Error(`Không thể kiểm tra bản cập nhật (HTTP ${apiRes.status}).`);
  }

  const list = (await apiRes.json()) as GitHubReleasePayload[];
  return selectLatestMobileRelease(list);
}

async function isTagSnoozed(tagName: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(SNOOZE_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { tagName?: string; untilMs?: number };
    return parsed.tagName === tagName && typeof parsed.untilMs === "number" && Date.now() < parsed.untilMs;
  } catch {
    return false;
  }
}

async function saveSnoozedTag(tagName: string): Promise<void> {
  try {
    await AsyncStorage.setItem(
      SNOOZE_STORAGE_KEY,
      JSON.stringify({ tagName, untilMs: Date.now() + SNOOZE_DURATION_MS })
    );
  } catch {
    // Ignore storage failure
  }
}

interface AppUpdateContextValue {
  installedVersion: InstalledAppVersion;
  availableUpdate: RemoteReleaseInfo | null;
  status: AppUpdateStatus;
  progress: DownloadProgress;
  errorMessage: string;
  modalVisible: boolean;
  checkForUpdate: (options?: { manual?: boolean }) => Promise<CheckUpdateResult>;
  startUpdate: () => Promise<void>;
  cancelUpdate: () => Promise<void>;
  openPermissionSettings: () => Promise<void>;
  installDownloadedApk: () => Promise<void>;
  snoozeUpdate: () => Promise<void>;
  openUpdateModal: () => void;
  closeUpdateModal: () => void;
  openReleasePage: () => Promise<void>;
}

const AppUpdateContext = createContext<AppUpdateContextValue | null>(null);

export function AppUpdateProvider({ children }: { children: ReactNode }) {
  const [installedVersion, setInstalledVersion] = useState<InstalledAppVersion>(
    fallbackInstalledVersion
  );
  const [availableUpdate, setAvailableUpdate] = useState<RemoteReleaseInfo | null>(null);
  const [status, setStatus] = useState<AppUpdateStatus>("idle");
  const [progress, setProgress] = useState<DownloadProgress>({
    bytesDownloaded: 0,
    totalBytes: 0,
    percent: 0,
  });
  const [errorMessage, setErrorMessage] = useState("");
  const [modalVisible, setModalVisible] = useState(false);

  const installedRef = useRef<InstalledAppVersion>(installedVersion);
  const statusRef = useRef<AppUpdateStatus>(status);
  const downloadedPathRef = useRef<string | null>(null);
  const downloadedTagRef = useRef<string | null>(null);

  useEffect(() => {
    installedRef.current = installedVersion;
  }, [installedVersion]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const loadInstalledVersion = useCallback(async (): Promise<InstalledAppVersion> => {
    if (!hasNativeUpdater || !nativeUpdater) {
      const fb = fallbackInstalledVersion();
      installedRef.current = fb;
      setInstalledVersion(fb);
      return fb;
    }
    try {
      const info = await nativeUpdater.getAppVersion();
      const resolved: InstalledAppVersion = {
        versionName: info.versionName || "1.0.0",
        versionCode: Number(info.versionCode) || 1,
        packageName: info.packageName || "com.yofaso.shop",
        isDebuggable: Boolean(info.isDebuggable),
        nativeReady: true,
      };
      installedRef.current = resolved;
      setInstalledVersion(resolved);
      return resolved;
    } catch {
      const fb = fallbackInstalledVersion();
      installedRef.current = fb;
      setInstalledVersion(fb);
      return fb;
    }
  }, []);

  const checkForUpdate = useCallback(
    async (options?: { manual?: boolean }): Promise<CheckUpdateResult> => {
      const manual = Boolean(options?.manual);
      if (Platform.OS !== "android") {
        return {
          status: "unsupported",
          message: "Tự động cập nhật APK chỉ khả dụng trên ứng dụng Android.",
        };
      }

      if (statusRef.current === "downloading") {
        setModalVisible(true);
        return {
          status: "update-available",
          release: availableUpdate ?? undefined,
          message: "Đang tải bản cập nhật...",
        };
      }

      if (manual) {
        setStatus("checking");
        setErrorMessage("");
      }

      try {
        const current = await loadInstalledVersion();
        const remote = await fetchLatestReleaseFromGitHub();

        if (!remote || !isNewerRelease(current, remote)) {
          setAvailableUpdate(null);
          setStatus("idle");
          return {
            status: "up-to-date",
            message: `Bạn đang dùng phiên bản mới nhất (v${current.versionName}).`,
          };
        }

        setAvailableUpdate(remote);
        setErrorMessage("");
        setStatus(
          downloadedTagRef.current === remote.tagName && downloadedPathRef.current
            ? "ready_to_install"
            : "available"
        );

        const snoozed = !manual && (await isTagSnoozed(remote.tagName));
        if (manual || !snoozed) {
          setModalVisible(true);
        }

        return {
          status: "update-available",
          release: remote,
          message: `Đã có phiên bản mới v${remote.versionName}.`,
        };
      } catch (err) {
        const msg =
          err instanceof Error && err.name === "AbortError"
            ? "Kết nối quá thời gian khi kiểm tra cập nhật."
            : err instanceof Error
              ? err.message
              : "Không thể kiểm tra bản cập nhật. Vui lòng thử lại.";
        if (manual) {
          setStatus(availableUpdate ? "available" : "idle");
        }
        return { status: "error", message: msg };
      }
    },
    [availableUpdate, loadInstalledVersion]
  );

  const installDownloadedApk = useCallback(async () => {
    const filePath = downloadedPathRef.current;
    if (!filePath || !hasNativeUpdater || !nativeUpdater) {
      setStatus("error");
      setErrorMessage("Không tìm thấy tệp APK đã tải. Vui lòng tải lại.");
      return;
    }

    try {
      const canInstall = await nativeUpdater.canRequestPackageInstalls();
      if (!canInstall) {
        setStatus("permission_needed");
        return;
      }
      setStatus("ready_to_install");
      setErrorMessage("");
      await nativeUpdater.installApk(filePath);
    } catch (err: any) {
      if (err?.code === "INSTALL_PERMISSION_REQUIRED") {
        setStatus("permission_needed");
        return;
      }
      setStatus("error");
      setErrorMessage(err?.message || "Không thể mở trình cài đặt bản cập nhật.");
    }
  }, []);

  const startUpdate = useCallback(async () => {
    if (!availableUpdate) return;
    if (!hasNativeUpdater || !nativeUpdater) {
      await Linking.openURL(availableUpdate.releaseUrl);
      return;
    }

    // Reuse already verified APK if user just dismissed Android's install dialog
    if (downloadedTagRef.current === availableUpdate.tagName && downloadedPathRef.current) {
      await installDownloadedApk();
      return;
    }

    setStatus("downloading");
    setErrorMessage("");
    setProgress({
      bytesDownloaded: 0,
      totalBytes: availableUpdate.apkSize,
      percent: 0,
    });

    let expectedSha256 = availableUpdate.sha256;
    if (!expectedSha256 && availableUpdate.sha256Url) {
      try {
        const shaRes = await fetchWithTimeout(
          availableUpdate.sha256Url,
          { method: "GET" },
          8000
        );
        if (shaRes.ok) {
          expectedSha256 = parseSha256Text(await shaRes.text());
        }
      } catch {
        // Proceed without inline checksum if .sha256 asset temporarily unreachable
      }
    }

    const sub = DeviceEventEmitter.addListener(
      PROGRESS_EVENT,
      (evt: { bytesDownloaded?: number; totalBytes?: number; percent?: number }) => {
        setProgress({
          bytesDownloaded: Number(evt.bytesDownloaded ?? 0),
          totalBytes: Number(evt.totalBytes ?? availableUpdate.apkSize),
          percent: typeof evt.percent === "number" ? evt.percent : 0,
        });
      }
    );

    try {
      const result = await nativeUpdater.downloadApk(
        availableUpdate.apkUrl,
        availableUpdate.apkName,
        expectedSha256,
        availableUpdate.apkSize
      );
      downloadedPathRef.current = result.filePath;
      downloadedTagRef.current = availableUpdate.tagName;
      setProgress({
        bytesDownloaded: result.size,
        totalBytes: result.size,
        percent: 100,
      });

      const canInstall = await nativeUpdater.canRequestPackageInstalls();
      if (!canInstall) {
        setStatus("permission_needed");
        return;
      }
      setStatus("ready_to_install");
      await nativeUpdater.installApk(result.filePath);
    } catch (err: any) {
      if (err?.code === "DOWNLOAD_CANCELLED") {
        setStatus("available");
        setErrorMessage("");
        return;
      }
      if (err?.code === "INSTALL_PERMISSION_REQUIRED") {
        setStatus("permission_needed");
        return;
      }
      setStatus("error");
      setErrorMessage(err?.message || "Tải bản cập nhật thất bại. Vui lòng thử lại.");
    } finally {
      sub.remove();
    }
  }, [availableUpdate, installDownloadedApk]);

  const cancelUpdate = useCallback(async () => {
    if (hasNativeUpdater && nativeUpdater) {
      try {
        await nativeUpdater.cancelDownload();
      } catch {
        // Ignore cancel failure
      }
    }
    setStatus(availableUpdate ? "available" : "idle");
    setErrorMessage("");
  }, [availableUpdate]);

  const openPermissionSettings = useCallback(async () => {
    if (!hasNativeUpdater || !nativeUpdater) return;
    try {
      await nativeUpdater.openUnknownSourcesSettings();
    } catch (err: any) {
      setStatus("error");
      setErrorMessage(err?.message || "Không thể mở trang cấp quyền cài đặt ứng dụng.");
    }
  }, []);

  const snoozeUpdate = useCallback(async () => {
    if (availableUpdate) {
      await saveSnoozedTag(availableUpdate.tagName);
    }
    setModalVisible(false);
  }, [availableUpdate]);

  const openUpdateModal = useCallback(() => {
    if (availableUpdate) {
      setModalVisible(true);
    }
  }, [availableUpdate]);

  const closeUpdateModal = useCallback(() => {
    if (statusRef.current === "downloading") return;
    setModalVisible(false);
  }, []);

  const openReleasePage = useCallback(async () => {
    if (availableUpdate?.releaseUrl) {
      await Linking.openURL(availableUpdate.releaseUrl);
    }
  }, [availableUpdate]);

  // Startup: load installed version, clean stale cached APKs, and auto-check in release Android builds
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    void (async () => {
      if (hasNativeUpdater && nativeUpdater) {
        try {
          await nativeUpdater.cleanupCachedApks();
        } catch {
          // Ignore cleanup errors
        }
      }
      await loadInstalledVersion();
      if (!active) return;
      if (Platform.OS === "android" && !__DEV__ && hasNativeUpdater) {
        timer = setTimeout(() => {
          if (active) {
            void checkForUpdate({ manual: false });
          }
        }, AUTO_CHECK_DELAY_MS);
      }
    })();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [checkForUpdate, loadInstalledVersion]);

  // Auto-resume installation right after user returns from Android "Install unknown apps" settings
  useEffect(() => {
    if (Platform.OS !== "android" || !hasNativeUpdater || !nativeUpdater) return;
    const sub = AppState.addEventListener("change", (nextState) => {
      if (
        nextState === "active" &&
        statusRef.current === "permission_needed" &&
        downloadedPathRef.current
      ) {
        void nativeUpdater
          .canRequestPackageInstalls()
          .then((allowed) => {
            if (allowed) {
              void installDownloadedApk();
            }
          })
          .catch(() => {});
      }
    });
    return () => sub.remove();
  }, [installDownloadedApk]);

  const value = useMemo<AppUpdateContextValue>(
    () => ({
      installedVersion,
      availableUpdate,
      status,
      progress,
      errorMessage,
      modalVisible,
      checkForUpdate,
      startUpdate,
      cancelUpdate,
      openPermissionSettings,
      installDownloadedApk,
      snoozeUpdate,
      openUpdateModal,
      closeUpdateModal,
      openReleasePage,
    }),
    [
      installedVersion,
      availableUpdate,
      status,
      progress,
      errorMessage,
      modalVisible,
      checkForUpdate,
      startUpdate,
      cancelUpdate,
      openPermissionSettings,
      installDownloadedApk,
      snoozeUpdate,
      openUpdateModal,
      closeUpdateModal,
      openReleasePage,
    ]
  );

  return <AppUpdateContext.Provider value={value}>{children}</AppUpdateContext.Provider>;
}

export function useAppUpdater(): AppUpdateContextValue {
  const ctx = useContext(AppUpdateContext);
  if (!ctx) {
    throw new Error("useAppUpdater must be used inside AppUpdateProvider");
  }
  return ctx;
}
