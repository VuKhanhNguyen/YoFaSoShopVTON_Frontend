export const GITHUB_OWNER = "VuKhanhNguyen";
export const GITHUB_REPO = "YoFaSoShopVTON_Frontend";

export const LATEST_MANIFEST_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest/download/latest.json`;
export const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases?per_page=10`;
export const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

export interface InstalledAppVersion {
  versionName: string;
  versionCode: number;
  packageName: string;
  isDebuggable: boolean;
  nativeReady: boolean;
}

export interface RemoteReleaseInfo {
  tagName: string;
  versionName: string;
  versionCode: number;
  apkName: string;
  apkUrl: string;
  apkSize: number;
  sha256: string | null;
  sha256Url: string | null;
  publishedAt: string | null;
  releaseUrl: string;
  notes: string;
}

export interface GitHubReleaseAssetPayload {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

export interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  html_url?: string;
  assets?: GitHubReleaseAssetPayload[];
}

export interface LatestManifestPayload {
  tagName?: string;
  versionName?: string;
  versionCode?: number;
  apkName?: string;
  apkUrl?: string;
  apkSize?: number;
  sha256?: string | null;
  publishedAt?: string | null;
  releaseUrl?: string;
  notes?: string;
}

const SHA256_REGEX = /\b([a-fA-F0-9]{64})\b/;

export function stripVersionPrefix(raw: string): string {
  return raw.trim().replace(/^mobile-v/i, "").replace(/^v/i, "");
}

export function parseSemver(raw: string): [number, number, number] | null {
  const cleaned = stripVersionPrefix(raw);
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function computeVersionCodeFromTag(tagOrVersion: string): number {
  const parsed = parseSemver(tagOrVersion);
  if (!parsed) return 0;
  const [major, minor, patch] = parsed;
  if (minor < 100 && patch < 100) {
    return major * 10000 + minor * 100 + patch;
  }
  return 0;
}

export function isNewerRelease(
  current: { versionName: string; versionCode: number },
  remote: { versionName: string; versionCode: number }
): boolean {
  const curSemver = parseSemver(current.versionName);
  const remSemver = parseSemver(remote.versionName);
  if (curSemver && remSemver) {
    for (let i = 0; i < 3; i++) {
      if (remSemver[i] > curSemver[i]) return true;
      if (remSemver[i] < curSemver[i]) return false;
    }
    return remote.versionCode > current.versionCode;
  }
  return remote.versionCode > current.versionCode;
}

export function isTrustedGitHubApkUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "github.com") {
      const expectedPrefix = `/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/`;
      return (
        parsed.pathname.startsWith(expectedPrefix) &&
        parsed.pathname.toLowerCase().endsWith(".apk")
      );
    }
    return host.endsWith(".githubusercontent.com");
  } catch {
    return false;
  }
}

export function isTrustedGitHubAssetUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "github.com") {
      return parsed.pathname.startsWith(`/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/`);
    }
    return host.endsWith(".githubusercontent.com");
  } catch {
    return false;
  }
}

export function parseSha256Text(raw: string): string | null {
  const match = raw.trim().match(SHA256_REGEX);
  return match ? match[1].toLowerCase() : null;
}

export function cleanReleaseNotes(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("### YoFaSo Shop Android Release"))
    .slice(0, 12)
    .join("\n")
    .trim();
}

export function parseLatestManifest(raw: unknown): RemoteReleaseInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as LatestManifestPayload;
  const tagName = typeof data.tagName === "string" ? data.tagName.trim() : "";
  const versionName =
    typeof data.versionName === "string" && data.versionName.trim()
      ? stripVersionPrefix(data.versionName)
      : stripVersionPrefix(tagName);
  const apkUrl = typeof data.apkUrl === "string" ? data.apkUrl.trim() : "";
  const apkName = typeof data.apkName === "string" ? data.apkName.trim() : "";
  const versionCode =
    typeof data.versionCode === "number" && Number.isFinite(data.versionCode) && data.versionCode > 0
      ? Math.trunc(data.versionCode)
      : computeVersionCodeFromTag(versionName);

  if (!tagName || !versionName || !apkName || !isTrustedGitHubApkUrl(apkUrl) || versionCode <= 0) {
    return null;
  }

  const sha256 = typeof data.sha256 === "string" ? parseSha256Text(data.sha256) : null;
  const apkSize =
    typeof data.apkSize === "number" && Number.isFinite(data.apkSize) && data.apkSize > 0
      ? Math.trunc(data.apkSize)
      : 0;
  const releaseUrl =
    typeof data.releaseUrl === "string" && data.releaseUrl.startsWith("https://github.com/")
      ? data.releaseUrl.trim()
      : `${RELEASES_PAGE_URL}/tag/${encodeURIComponent(tagName)}`;

  return {
    tagName,
    versionName,
    versionCode,
    apkName,
    apkUrl,
    apkSize,
    sha256,
    sha256Url: null,
    publishedAt: typeof data.publishedAt === "string" ? data.publishedAt : null,
    releaseUrl,
    notes: cleanReleaseNotes(data.notes),
  };
}

export function selectLatestMobileRelease(
  releases: GitHubReleasePayload[]
): RemoteReleaseInfo | null {
  if (!Array.isArray(releases)) return null;

  let best: RemoteReleaseInfo | null = null;

  for (const rel of releases) {
    if (!rel || rel.draft || rel.prerelease) continue;
    const tagName = typeof rel.tag_name === "string" ? rel.tag_name.trim() : "";
    if (!tagName.toLowerCase().startsWith("mobile-v")) continue;

    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const apkAssets = assets.filter(
      (a) =>
        typeof a?.name === "string" &&
        a.name.toLowerCase().endsWith(".apk") &&
        typeof a?.browser_download_url === "string" &&
        isTrustedGitHubApkUrl(a.browser_download_url)
    );
    if (apkAssets.length === 0) continue;

    const chosenApk =
      apkAssets.find((a) => a.name!.toLowerCase().includes("arm64-v8a")) ?? apkAssets[0];

    const expectedShaName = `${chosenApk.name}.sha256`.toLowerCase();
    const shaAsset = assets.find(
      (a) =>
        typeof a?.name === "string" &&
        a.name.toLowerCase() === expectedShaName &&
        typeof a?.browser_download_url === "string" &&
        isTrustedGitHubAssetUrl(a.browser_download_url)
    );

    const versionName = stripVersionPrefix(tagName);
    const versionCode = computeVersionCodeFromTag(versionName);
    if (!versionName || versionCode <= 0) continue;

    const candidate: RemoteReleaseInfo = {
      tagName,
      versionName,
      versionCode,
      apkName: chosenApk.name!,
      apkUrl: chosenApk.browser_download_url!,
      apkSize:
        typeof chosenApk.size === "number" && Number.isFinite(chosenApk.size) && chosenApk.size > 0
          ? Math.trunc(chosenApk.size)
          : 0,
      sha256: null,
      sha256Url: shaAsset?.browser_download_url ?? null,
      publishedAt: typeof rel.published_at === "string" ? rel.published_at : null,
      releaseUrl:
        typeof rel.html_url === "string" && rel.html_url.startsWith("https://github.com/")
          ? rel.html_url
          : `${RELEASES_PAGE_URL}/tag/${encodeURIComponent(tagName)}`,
      notes: cleanReleaseNotes(rel.body),
    };

    if (!best || isNewerRelease(best, candidate)) {
      best = candidate;
    }
  }

  return best;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}
