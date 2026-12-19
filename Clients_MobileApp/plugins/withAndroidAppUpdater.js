const fs = require("fs");
const path = require("path");
const {
  withAndroidManifest,
  withMainApplication,
  withDangerousMod,
} = require("expo/config-plugins");

const INSTALL_PERMISSION = "android.permission.REQUEST_INSTALL_PACKAGES";
const FILE_PROVIDER_NAME = "com.yofaso.shop.updater.AppUpdateFileProvider";
const FILE_PROVIDER_AUTHORITY = "${applicationId}.appupdate.fileprovider";

function withAndroidAppUpdater(config) {
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest["uses-permission"] = manifest["uses-permission"] || [];

    const hasInstallPerm = manifest["uses-permission"].some(
      (p) => p.$ && p.$["android:name"] === INSTALL_PERMISSION
    );
    if (!hasInstallPerm) {
      manifest["uses-permission"].push({
        $: { "android:name": INSTALL_PERMISSION },
      });
    }

    const app = manifest.application && manifest.application[0];
    if (app) {
      app.provider = app.provider || [];
      const hasProvider = app.provider.some(
        (p) => p.$ && p.$["android:name"] === FILE_PROVIDER_NAME
      );
      if (!hasProvider) {
        app.provider.push({
          $: {
            "android:name": FILE_PROVIDER_NAME,
            "android:authorities": FILE_PROVIDER_AUTHORITY,
            "android:exported": "false",
            "android:grantUriPermissions": "true",
          },
          "meta-data": [
            {
              $: {
                "android:name": "android.support.FILE_PROVIDER_PATHS",
                "android:resource": "@xml/app_update_file_paths",
              },
            },
          ],
        });
      }
    }

    return mod;
  });

  config = withMainApplication(config, (mod) => {
    let src = mod.modResults.contents;
    if (!src.includes("com.yofaso.shop.updater.AppUpdatePackage")) {
      src = src.replace(
        "import expo.modules.ExpoReactHostFactory",
        "import expo.modules.ExpoReactHostFactory\nimport com.yofaso.shop.updater.AppUpdatePackage"
      );
    }
    if (!src.includes("add(AppUpdatePackage())")) {
      src = src.replace(
        "PackageList(this).packages.apply {",
        "PackageList(this).packages.apply {\n          add(AppUpdatePackage())"
      );
    }
    mod.modResults.contents = src;
    return mod;
  });

  config = withDangerousMod(config, [
    "android",
    async (mod) => {
      const projectRoot = mod.modRequest.projectRoot;
      const androidRoot = mod.modRequest.platformProjectRoot;

      const srcDir = path.join(projectRoot, "plugins", "android-updater");
      const ktDstDir = path.join(
        androidRoot,
        "app",
        "src",
        "main",
        "java",
        "com",
        "yofaso",
        "shop",
        "updater"
      );
      const xmlDstDir = path.join(androidRoot, "app", "src", "main", "res", "xml");

      if (fs.existsSync(srcDir)) {
        fs.mkdirSync(ktDstDir, { recursive: true });
        fs.mkdirSync(xmlDstDir, { recursive: true });
        for (const file of fs.readdirSync(srcDir)) {
          if (file.endsWith(".kt")) {
            fs.copyFileSync(path.join(srcDir, file), path.join(ktDstDir, file));
          } else if (file === "app_update_file_paths.xml") {
            fs.copyFileSync(path.join(srcDir, file), path.join(xmlDstDir, file));
          }
        }
      }
      return mod;
    },
  ]);

  return config;
}

module.exports = withAndroidAppUpdater;
