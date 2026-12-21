// REL-2/REL-3/ED-1: electron-builder configuration for both editions.
// APP_EDITION=uniqueizer builds the Uniqueizer edition (own app ID, name, icon and installer).
// A JS config (not YAML) so the edition and the update feed come from the build environment.
const edition = process.env.APP_EDITION === 'uniqueizer' ? 'uniqueizer' : 'full';
const full = edition === 'full';
const outRoot = full ? 'out' : 'out-uniqueizer';
const productName = full ? 'Scrapper' : 'Uniqueizer';
const slug = full ? 'scrapper' : 'uniqueizer';
const icon = full ? 'build/icon.png' : 'build/uniqueizer/icon.png';

/** REL-4 feed: UPDATE_FEED_URL (generic HTTPS) or UPDATE_PROVIDER/OWNER/REPO (GitHub). */
function publish() {
  const env = process.env;
  if (env.UPDATE_FEED_URL) {
    return [
      { provider: 'generic', url: env.UPDATE_FEED_URL, channel: full ? 'latest' : 'uniqueizer' },
    ];
  }
  if (env.UPDATE_OWNER && env.UPDATE_REPO) {
    return [
      {
        provider: env.UPDATE_PROVIDER || 'github',
        owner: env.UPDATE_OWNER,
        repo: env.UPDATE_REPO,
        // REL-2: releases are published as drafts.
        releaseType: 'draft',
        channel: full ? 'latest' : 'uniqueizer',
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
  appId: full ? 'com.scrapper.desktop' : 'com.scrapper.uniqueizer',
  productName,
  executableName: slug,
  copyright: `Copyright © ${new Date().getFullYear()} ${productName}`,
  directories: {
    output: process.env.BUILD_OUTPUT || `release/${edition}`,
    buildResources: 'build',
  },
  // The edition's bundle is the app entry; the other edition's output is not packaged.
  // BUILD_VERSION overrides package.json (update tests and pre-release builds).
  extraMetadata: {
    main: `./${outRoot}/main/index.js`,
    // Names the updater cache (`<name>-updater`); the profile folder follows productName.
    name: slug,
    productName,
    ...(process.env.BUILD_VERSION ? { version: process.env.BUILD_VERSION } : {}),
  },
  files: [
    `${outRoot}/**/*`,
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
    // R5: offer to remove Scrapper 1.x (Inno Setup) first. Full edition only.
    ...(full ? { include: 'build/installer.nsh' } : {}),
  },

  mac: {
    icon,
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
    icon,
    category: 'Utility',
    target: [
      { target: 'deb', arch: ['x64'] },
      { target: 'AppImage', arch: ['x64'] },
    ],
    // Debian needs a maintainer with an e-mail address.
    maintainer: process.env.LINUX_MAINTAINER || `${productName} <noreply@localhost>`,
    synopsis: full ? 'Desktop web capture and HTML uniqueizer' : 'HTML uniqueizer',
  },
  deb: {
    // R5: the 1.x package was named `scrapper`; the same name upgrades it in place.
    packageName: slug,
  },
};
