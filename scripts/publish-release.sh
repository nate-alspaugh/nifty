#!/usr/bin/env bash
set -euo pipefail

# Builds signed macOS DMG + updater archive (.app.tar.gz + .sig) + latest.json
# and publishes to GitHub Releases (nate-alspaugh/nifty) using the gh CLI.

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION="$(node -p "require('./src-tauri/tauri.conf.json').version")"
TAG="v${VERSION}"
REPO="nate-alspaugh/nifty"
KEY_PATH="${TAURI_SIGNING_PRIVATE_KEY_PATH:-$HOME/.tauri/nifty.key}"

if [[ ! -f "$KEY_PATH" ]]; then
  echo "Missing updater private key at $KEY_PATH"
  exit 1
fi

echo "==> Building signed Nifty ${TAG}..."
TAURI_SIGNING_PRIVATE_KEY="$(cat "$KEY_PATH")" \
TAURI_SIGNING_PRIVATE_KEY_PASSWORD="" \
npm run tauri build

DMG_PATH="$(ls src-tauri/target/release/bundle/dmg/*.dmg | head -n 1)"
TAR_PATH="src-tauri/target/release/bundle/macos/Nifty.app.tar.gz"
SIG_PATH="src-tauri/target/release/bundle/macos/Nifty.app.tar.gz.sig"

if [[ ! -f "$DMG_PATH" || ! -f "$TAR_PATH" || ! -f "$SIG_PATH" ]]; then
  echo "Expected release artifacts were not produced."
  exit 1
fi

# Stable asset filename so the landing page download button always hits the latest DMG
STABLE_DMG="src-tauri/target/release/bundle/dmg/Nifty-macOS.dmg"
cp "$DMG_PATH" "$STABLE_DMG"

SIG="$(cat "$SIG_PATH")"
PUB_DATE="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
LATEST_JSON="src-tauri/target/release/bundle/latest.json"

cat > "$LATEST_JSON" <<EOF
{
  "version": "${VERSION}",
  "notes": "Nifty ${TAG} update",
  "pub_date": "${PUB_DATE}",
  "platforms": {
    "darwin-aarch64": {
      "signature": "${SIG}",
      "url": "https://github.com/${REPO}/releases/download/${TAG}/Nifty.app.tar.gz"
    }
  }
}
EOF

echo "==> Publishing ${TAG} to github.com/${REPO}..."
gh release create "$TAG" \
  "$STABLE_DMG" \
  "$DMG_PATH" \
  "$TAR_PATH" \
  "$SIG_PATH" \
  "$LATEST_JSON" \
  --repo "$REPO" \
  --title "Nifty ${TAG}" \
  --notes "Nifty ${TAG} for macOS (Apple Silicon). Existing users will be prompted to update automatically inside the app."

echo "==> Published! Existing users will see the update prompt on next launch."
