import assert from "node:assert/strict";
import {
  computeVersionCodeFromTag,
  formatBytes,
  isNewerRelease,
  isTrustedGitHubApkUrl,
  parseLatestManifest,
  parseSemver,
  parseSha256Text,
  selectLatestMobileRelease,
} from "../src/lib/app-update-version.ts";

// parseSemver
assert.deepEqual(parseSemver("mobile-v1.0.3"), [1, 0, 3]);
assert.deepEqual(parseSemver("v1.0.10"), [1, 0, 10]);
assert.deepEqual(parseSemver("1.2.3-beta.1"), [1, 2, 3]);
assert.equal(parseSemver("invalid"), null);

// computeVersionCodeFromTag
assert.equal(computeVersionCodeFromTag("mobile-v1.0.3"), 10003);
assert.equal(computeVersionCodeFromTag("1.2.15"), 10215);
assert.equal(computeVersionCodeFromTag("1.100.0"), 0);

// isNewerRelease
assert.equal(
  isNewerRelease({ versionName: "1.0.3", versionCode: 10003 }, { versionName: "1.0.4", versionCode: 10004 }),
  true
);
assert.equal(
  isNewerRelease({ versionName: "1.0.9", versionCode: 10009 }, { versionName: "1.0.10", versionCode: 10010 }),
  true
);
assert.equal(
  isNewerRelease({ versionName: "1.0.4", versionCode: 10004 }, { versionName: "1.0.4", versionCode: 10004 }),
  false
);
assert.equal(
  isNewerRelease({ versionName: "1.0.4", versionCode: 10004 }, { versionName: "1.0.4", versionCode: 10005 }),
  true
);
assert.equal(
  isNewerRelease({ versionName: "1.0.5", versionCode: 10005 }, { versionName: "1.0.4", versionCode: 10004 }),
  false
);
assert.equal(
  isNewerRelease({ versionName: "1.0.0", versionCode: 1 }, { versionName: "1.0.3", versionCode: 10003 }),
  true
);

// isTrustedGitHubApkUrl
assert.equal(
  isTrustedGitHubApkUrl(
    "https://github.com/VuKhanhNguyen/YoFaSoShopVTON_Frontend/releases/download/mobile-v1.0.4/YoFaSoShop-mobile-v1.0.4-arm64-v8a.apk"
  ),
  true
);
assert.equal(
  isTrustedGitHubApkUrl(
    "http://github.com/VuKhanhNguyen/YoFaSoShopVTON_Frontend/releases/download/mobile-v1.0.4/YoFaSoShop-mobile-v1.0.4-arm64-v8a.apk"
  ),
  false
);
assert.equal(
  isTrustedGitHubApkUrl(
    "https://github.com/OtherUser/EvilRepo/releases/download/mobile-v1.0.4/evil.apk"
  ),
  false
);
assert.equal(
  isTrustedGitHubApkUrl(
    "https://github.com/VuKhanhNguyen/YoFaSoShopVTON_Frontend/releases/download/mobile-v1.0.4/latest.json"
  ),
  false
);

// parseSha256Text
const sampleHash = "a".repeat(64);
assert.equal(
  parseSha256Text(`${sampleHash.toUpperCase()}  YoFaSoShop-mobile-v1.0.4-arm64-v8a.apk\n`),
  sampleHash
);
assert.equal(parseSha256Text("not-a-hash"), null);

// parseLatestManifest
const manifest = parseLatestManifest({
  tagName: "mobile-v1.0.4",
  versionName: "1.0.4",
  versionCode: 10004,
  apkName: "YoFaSoShop-mobile-v1.0.4-arm64-v8a.apk",
  apkUrl:
    "https://github.com/VuKhanhNguyen/YoFaSoShopVTON_Frontend/releases/download/mobile-v1.0.4/YoFaSoShop-mobile-v1.0.4-arm64-v8a.apk",
  apkSize: 61234567,
  sha256: sampleHash,
  notes: "- Auto update in-app\n- Fix description bullets",
});
assert.ok(manifest);
assert.equal(manifest.versionName, "1.0.4");
assert.equal(manifest.versionCode, 10004);
assert.equal(manifest.sha256, sampleHash);
assert.equal(
  parseLatestManifest({
    tagName: "mobile-v1.0.4",
    apkName: "evil.apk",
    apkUrl: "https://evil.example.com/evil.apk",
  }),
  null
);

// selectLatestMobileRelease
const selected = selectLatestMobileRelease([
  {
    tag_name: "mobile-v1.0.5",
    draft: true,
    prerelease: false,
    assets: [
      {
        name: "YoFaSoShop-mobile-v1.0.5-arm64-v8a.apk",
        browser_download_url:
          "https://github.com/VuKhanhNguyen/YoFaSoShopVTON_Frontend/releases/download/mobile-v1.0.5/YoFaSoShop-mobile-v1.0.5-arm64-v8a.apk",
      },
    ],
  },
  {
    tag_name: "web-v2.0.0",
    draft: false,
    prerelease: false,
    assets: [
      {
        name: "web.apk",
        browser_download_url:
          "https://github.com/VuKhanhNguyen/YoFaSoShopVTON_Frontend/releases/download/web-v2.0.0/web.apk",
      },
    ],
  },
  {
    tag_name: "mobile-v1.0.3",
    draft: false,
    prerelease: false,
    assets: [
      {
        name: "YoFaSoShop-mobile-v1.0.3-universal.apk",
        browser_download_url:
          "https://github.com/VuKhanhNguyen/YoFaSoShopVTON_Frontend/releases/download/mobile-v1.0.3/YoFaSoShop-mobile-v1.0.3-universal.apk",
        size: 70000000,
      },
      {
        name: "YoFaSoShop-mobile-v1.0.3-arm64-v8a.apk",
        browser_download_url:
          "https://github.com/VuKhanhNguyen/YoFaSoShopVTON_Frontend/releases/download/mobile-v1.0.3/YoFaSoShop-mobile-v1.0.3-arm64-v8a.apk",
        size: 60000000,
      },
      {
        name: "YoFaSoShop-mobile-v1.0.3-arm64-v8a.apk.sha256",
        browser_download_url:
          "https://github.com/VuKhanhNguyen/YoFaSoShopVTON_Frontend/releases/download/mobile-v1.0.3/YoFaSoShop-mobile-v1.0.3-arm64-v8a.apk.sha256",
      },
    ],
  },
  {
    tag_name: "mobile-v1.0.4",
    draft: false,
    prerelease: false,
    assets: [
      {
        name: "YoFaSoShop-mobile-v1.0.4-arm64-v8a.apk",
        browser_download_url:
          "https://github.com/VuKhanhNguyen/YoFaSoShopVTON_Frontend/releases/download/mobile-v1.0.4/YoFaSoShop-mobile-v1.0.4-arm64-v8a.apk",
        size: 61000000,
      },
    ],
  },
]);
assert.ok(selected);
assert.equal(selected.tagName, "mobile-v1.0.4");
assert.equal(selected.versionCode, 10004);
assert.equal(selected.apkName, "YoFaSoShop-mobile-v1.0.4-arm64-v8a.apk");

// formatBytes
assert.equal(formatBytes(0), "0 B");
assert.equal(formatBytes(512 * 1024), "512 KB");
assert.equal(formatBytes(58.4 * 1024 * 1024), "58.4 MB");

console.log("ALL app-update-version assertions passed!");
