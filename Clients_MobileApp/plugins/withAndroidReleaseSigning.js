const { withAppBuildGradle } = require("expo/config-plugins");

const RELEASE_SIGNING_BLOCK = `        release {
            if (System.getenv('YOFASO_UPLOAD_STORE_FILE')) {
                storeFile file(System.getenv('YOFASO_UPLOAD_STORE_FILE'))
                storePassword System.getenv('YOFASO_UPLOAD_STORE_PASSWORD')
                keyAlias System.getenv('YOFASO_UPLOAD_KEY_ALIAS')
                keyPassword System.getenv('YOFASO_UPLOAD_KEY_PASSWORD')
            }
        }`;

function withAndroidReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    let src = mod.modResults.contents;

    if (!src.includes("YOFASO_UPLOAD_STORE_FILE")) {
      const debugSigningPattern = /(signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\n\s*\})/;
      if (!debugSigningPattern.test(src)) {
        throw new Error(
          "withAndroidReleaseSigning: could not locate signingConfigs.debug in android/app/build.gradle"
        );
      }
      src = src.replace(debugSigningPattern, `$1\n${RELEASE_SIGNING_BLOCK}`);

      const releaseBuildTypePattern =
        /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/;
      if (!releaseBuildTypePattern.test(src)) {
        throw new Error(
          "withAndroidReleaseSigning: could not locate release signingConfig in android/app/build.gradle"
        );
      }
      src = src.replace(
        releaseBuildTypePattern,
        "$1signingConfig System.getenv('YOFASO_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug"
      );
    }

    mod.modResults.contents = src;
    return mod;
  });
}

module.exports = withAndroidReleaseSigning;
