#!/usr/bin/env bash
# Starts the Linux packages in release/ the way a user on a fresh Ubuntu would (CI, ubuntu-latest):
#   1. the AppImage, with libfuse2 removed first (Ubuntu 22.04 and later do not install it), and
#      without --no-sandbox, so the AppImage's own launcher decides about Chromium's sandbox;
#   2. the deb, installed with apt (dependencies, post-install script, AppArmor profile), started
#      from /usr/bin with the sandbox on, then removed again.
# Usage, in apps/desktop after `electron-builder --linux`: bash scripts/smoke-linux-packages.sh
set -euo pipefail

cd "$(dirname "$0")/.."
shopt -s nullglob
appimages=(release/*.AppImage)
debs=(release/*.deb)
if [ ${#appimages[@]} -ne 1 ] || [ ${#debs[@]} -ne 1 ]; then
  echo "Expected one .AppImage and one .deb in release/, found: ${appimages[*]-} ${debs[*]-}" >&2
  exit 2
fi

echo "::group::AppImage without libfuse2"
sudo dpkg --remove --force-depends libfuse2t64 libfuse2 >/dev/null 2>&1 || true
if ldconfig -p | grep -q 'libfuse\.so\.2'; then
  echo "libfuse.so.2 is still installed; the test would prove nothing" >&2
  exit 1
fi
chmod +x "${appimages[0]}"
SMOKE_KEEP_SANDBOX=1 xvfb-run -a node scripts/smoke-packaged.mjs "$PWD/${appimages[0]}"
echo "::endgroup::"

echo "::group::deb installed with apt"
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends "$PWD/${debs[0]}"
installed=$(readlink -f "$(command -v scrapper)")
echo "Installed: $installed"
# The desktop icon must exist at the hicolor sizes, not only at 1024 px.
for size in 48 256 512; do
  test -s "/usr/share/icons/hicolor/${size}x${size}/apps/scrapper.png" || { echo "::error::no ${size}px icon"; exit 1; }
done
test ! -e /usr/share/icons/hicolor/1024x1024/apps/scrapper.png || { echo "::error::unexpected 1024px icon"; exit 1; }
SMOKE_KEEP_SANDBOX=1 xvfb-run -a node scripts/smoke-packaged.mjs "$installed"
sudo apt-get remove -y scrapper
echo "::endgroup::"
