// REL-2/REL-3: electron-builder configuration.
// A JS config (not YAML) so the update feed and signing come from the build environment.
const { installerLanguages, writeInstallerInclude } = require('./scripts/installer-nsis.cjs');

const productName = 'Scrapper';
const slug = 'scrapper';
const icon = 'build/icon.png';

/** REL-4 feed: UPDATE_FEED_URL (generic HTTPS) or UPDATE_PROVIDER/OWNER/REPO (GitHub). */
function publish() {
  const env = process.env;
  if (env.UPDATE_FEED_URL) {
    return [{ provider: 'generic', url: env.UPDATE_FEED_URL }];
  }
  if (env.UPDATE_OWNER && env.UPDATE_REPO) {
    return [
      {
        provider: env.UPDATE_PROVIDER || 'github',
        owner: env.UPDATE_OWNER,
        repo: env.UPDATE_REPO,
        // REL-2: releases are published as drafts.
        releaseType: 'draft',
      },
    ];
  }
  return null;
}

/** REL-3: notarise only when Apple credentials are present (CI); local builds stay unsigned. */
const canNotarize = Boolean(
  (process.env.APPLE_ID && process.env.APPLE_APP_SPECIFIC_PASSWORD && process.env.APPLE_TEAM_ID) ||
  (process.env.APPLE_API_KEY && process.env.APPLE_API_KEY_ID && process.env.APPLE_API_ISSUER),
);

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'com.scrapper.desktop',
  productName,
  executableName: slug,
  copyright: `Copyright © ${new Date().getFullYear()} ${productName}`,
  directories: {
    output: process.env.BUILD_OUTPUT || 'release',
    buildResources: 'build',
  },
  // BUILD_VERSION overrides package.json (update tests and pre-release builds).
  extraMetadata: {
    main: './out/main/index.js',
    // Names the updater cache (`<name>-updater`); the profile folder follows productName.
    name: slug,
    productName,
    ...(process.env.BUILD_VERSION ? { version: process.env.BUILD_VERSION } : {}),
  },
  files: [
    'out/**/*',
    'package.json',
    '!**/*.map',
    // better-sqlite3: only the target's N-API prebuild; no C sources.
    '!node_modules/better-sqlite3/{deps,src}/**',
    '!node_modules/better-sqlite3/binding.gyp',
    '!node_modules/better-sqlite3/prebuilds/**',
    'node_modules/better-sqlite3/prebuilds/${platform}-${arch}.node',
  ],
  asar: true,
  // The SQLite driver is a native module: unpacked from the asar. better-sqlite3 ships N-API
  // prebuilds that load in Electron as they are, so nothing is rebuilt (no toolchain needed).
  asarUnpack: ['**/*.node'],
  npmRebuild: false,
  // SEC-7 Electron fuses.
  electronFuses: {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
  },
  // REL-3: release builds must be signed; RELEASE=true is set by the release workflow only.
  forceCodeSigning: process.env.RELEASE === 'true',
  publish: publish(),
  artifactName: `${productName}-\${version}-\${os}-\${arch}.\${ext}`,

  win: {
    icon,
    target: [{ target: 'nsis', arch: ['x64', 'arm64'] }],
  },
  nsis: {
    // REL-2: per-user install, no admin prompt.
    oneClick: true,
    perMachine: false,
    artifactName: `${productName}-Setup-\${version}-\${arch}.\${ext}`,
    shortcutName: productName,
    uninstallDisplayName: productName,
    deleteAppDataOnUninstall: false,
    // I18N: the installer in the app's languages, picked from the Windows display language.
    installerLanguages: installerLanguages(),
    // R5: offer to remove Scrapper 1.x (Inno Setup) first, in the same languages.
    include: writeInstallerInclude(),
  },

  mac: {
    // The bundle is named after executableName: without this it was scrapper.app, which Finder and
    // the Applications folder show as "scrapper". Windows and Linux keep the lowercase executable.
    executableName: productName,
    // The logo on a white tile on Apple's icon grid (pnpm icons); the .icns is made from it.
    icon: 'build/icon-mac.png',
    category: 'public.app-category.productivity',
    target: [
      { target: 'dmg', arch: ['x64', 'arm64'] },
      { target: 'zip', arch: ['x64', 'arm64'] },
    ],
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    notarize: canNotarize,
  },

  linux: {
    // The hicolor size set (16-512 px, from pnpm icons), so desktops find the icon at the sizes their
    // icon themes list; with only the 1024 px PNG the deb installed a single 1024x1024 icon.
    icon: 'build/icons',
    category: 'Utility',
    target: [
      { target: 'deb', arch: ['x64'] },
      { target: 'AppImage', arch: ['x64'] },
    ],
    // Debian needs a maintainer with an e-mail address.
    maintainer: process.env.LINUX_MAINTAINER || `${productName} <noreply@localhost>`,
    synopsis: 'Desktop web capture and HTML uniqueizer',
  },
  deb: {
    // R5: the 1.x package was named `scrapper`; the same name upgrades it in place.
    packageName: slug,
  },
  toolsets: {
    // The static AppImage runtime: no libfuse2, which Ubuntu 22.04 and later no longer install
    // (the legacy runtime failed there with "dlopen(): error loading libfuse.so.2"). It also keeps
    // Chromium's sandbox on where user namespaces work, instead of always adding --no-sandbox.
    // CI starts the AppImage on a runner without libfuse2 (scripts/smoke-linux-packages.sh).
    appimage: '1.0.3',
  },
};
