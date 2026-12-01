#!/usr/bin/env bash
set -euo pipefail

# Universal Data Collector - macOS Standalone .pkg Builder
# Supports arm64 (Apple Silicon), amd64 (Intel), and universal binaries.

VERSION="${VERSION:-0.1.0}"
ARCH="${ARCH:-$(uname -m)}"
PKG_ID="com.universaldatacollector.pkg"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DIST_DIR="${ROOT_DIR}/dist/macos"
STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/udc-pkg-stage.XXXXXX")"
SCRIPTS_DIR="$(mktemp -d "${TMPDIR:-/tmp}/udc-pkg-scripts.XXXXXX")"

cleanup() {
  rm -rf "${STAGE_DIR}" "${SCRIPTS_DIR}"
}
trap cleanup EXIT

mkdir -p "${DIST_DIR}"
mkdir -p "${STAGE_DIR}/usr/local/lib/universal-data-collector/bin"
mkdir -p "${STAGE_DIR}/usr/local/lib/universal-data-collector/templates"
mkdir -p "${STAGE_DIR}/usr/local/lib/universal-data-collector/migrations"
mkdir -p "${STAGE_DIR}/Library/LaunchDaemons"

build_arch_pair() {
  local go_arch="$1"
  local rust_target="$2"
  local out_dir="$3"

  mkdir -p "${out_dir}"
  echo "Building rust-engine (${rust_target})..."
  (
    cd "${ROOT_DIR}/rust-engine"
    cargo build --release --target "${rust_target}"
  )
  cp "${ROOT_DIR}/rust-engine/target/${rust_target}/release/rust-engine" "${out_dir}/rust-engine"

  echo "Building go-collector (darwin/${go_arch}, version ${VERSION})..."
  (
    cd "${ROOT_DIR}/go-collector"
    CGO_ENABLED=0 GOOS=darwin GOARCH="${go_arch}" \
      go build -ldflags "-s -w -X main.Version=${VERSION}" \
      -o "${out_dir}/collector" \
      ./cmd/collector
  )
}

case "${ARCH}" in
  arm64|aarch64)
    PKG_ARCH="arm64"
    build_arch_pair "arm64" "aarch64-apple-darwin" "${STAGE_DIR}/usr/local/lib/universal-data-collector/bin"
    ;;
  x86_64|amd64)
    PKG_ARCH="amd64"
    build_arch_pair "amd64" "x86_64-apple-darwin" "${STAGE_DIR}/usr/local/lib/universal-data-collector/bin"
    ;;
  universal)
    PKG_ARCH="universal"
    build_arch_pair "arm64" "aarch64-apple-darwin" "${STAGE_DIR}/tmp-arm64"
    build_arch_pair "amd64" "x86_64-apple-darwin" "${STAGE_DIR}/tmp-amd64"
    lipo -create -output "${STAGE_DIR}/usr/local/lib/universal-data-collector/bin/collector" \
      "${STAGE_DIR}/tmp-arm64/collector" "${STAGE_DIR}/tmp-amd64/collector"
    lipo -create -output "${STAGE_DIR}/usr/local/lib/universal-data-collector/bin/rust-engine" \
      "${STAGE_DIR}/tmp-arm64/rust-engine" "${STAGE_DIR}/tmp-amd64/rust-engine"
    rm -rf "${STAGE_DIR}/tmp-arm64" "${STAGE_DIR}/tmp-amd64"
    ;;
  *)
    echo "Unsupported macOS architecture: ${ARCH} (expected arm64, amd64, or universal)" >&2
    exit 1
    ;;
esac

chmod 0755 \
  "${STAGE_DIR}/usr/local/lib/universal-data-collector/bin/collector" \
  "${STAGE_DIR}/usr/local/lib/universal-data-collector/bin/rust-engine"

cp "${ROOT_DIR}/config/sources.example.yaml" \
  "${STAGE_DIR}/usr/local/lib/universal-data-collector/templates/sources.example.yaml"
cp "${ROOT_DIR}/.env.example" \
  "${STAGE_DIR}/usr/local/lib/universal-data-collector/templates/.env.example"
cp "${ROOT_DIR}/migrations/001_init.sql" \
  "${STAGE_DIR}/usr/local/lib/universal-data-collector/migrations/001_init.sql"

cat <<'PLIST' > "${STAGE_DIR}/Library/LaunchDaemons/com.universaldatacollector.daemon.plist"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.universaldatacollector.daemon</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/lib/universal-data-collector/bin/collector</string>
    <string>daemon</string>
    <string>--config</string>
    <string>/Library/Application Support/UniversalDataCollector/sources.yaml</string>
  </array>
  <key>RunAtLoad</key>
  <false/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>/var/log/universal-data-collector/stdout.log</string>
  <key>StandardErrorPath</key>
  <string>/var/log/universal-data-collector/stderr.log</string>
</dict>
</plist>
PLIST

cat <<'PREINSTALL' > "${SCRIPTS_DIR}/preinstall"
#!/usr/bin/env bash
set -euo pipefail
if launchctl list com.universaldatacollector.daemon >/dev/null 2>&1; then
  launchctl bootout system /Library/LaunchDaemons/com.universaldatacollector.daemon.plist || true
fi
exit 0
PREINSTALL

cat <<'POSTINSTALL' > "${SCRIPTS_DIR}/postinstall"
#!/usr/bin/env bash
set -euo pipefail

APP_SUPPORT="/Library/Application Support/UniversalDataCollector"
LOG_DIR="/var/log/universal-data-collector"
TPL_DIR="/usr/local/lib/universal-data-collector/templates"

mkdir -p "${APP_SUPPORT}/staging" "${LOG_DIR}" /usr/local/bin
chmod 0750 "${APP_SUPPORT}" "${APP_SUPPORT}/staging" "${LOG_DIR}"

ln -sf /usr/local/lib/universal-data-collector/bin/collector /usr/local/bin/collector
ln -sf /usr/local/lib/universal-data-collector/bin/rust-engine /usr/local/bin/rust-engine

# Preserve existing user configuration across upgrades
if [[ ! -f "${APP_SUPPORT}/sources.yaml" ]]; then
  cp "${TPL_DIR}/sources.example.yaml" "${APP_SUPPORT}/sources.yaml"
  chmod 0640 "${APP_SUPPORT}/sources.yaml"
fi

if [[ ! -f "${APP_SUPPORT}/.env" ]]; then
  cp "${TPL_DIR}/.env.example" "${APP_SUPPORT}/.env"
  chmod 0600 "${APP_SUPPORT}/.env"
fi

exit 0
POSTINSTALL

chmod 0755 "${SCRIPTS_DIR}/preinstall" "${SCRIPTS_DIR}/postinstall"

OUT_PKG="${DIST_DIR}/UniversalDataCollector-${VERSION}-darwin-${PKG_ARCH}.pkg"

pkgbuild \
  --root "${STAGE_DIR}" \
  --scripts "${SCRIPTS_DIR}" \
  --identifier "${PKG_ID}" \
  --version "${VERSION}" \
  --install-location "/" \
  "${OUT_PKG}"

shasum -a 256 "${OUT_PKG}" > "${OUT_PKG}.sha256"
echo "Built macOS installer: ${OUT_PKG}"
cat "${OUT_PKG}.sha256"
