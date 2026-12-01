# SiftLake — Standalone Installers & Verified Auto-Updates

## 1. Windows Standalone Installer (Inno Setup)

Source script: `packaging/windows/installer.iss`.

- Installs `collector.exe` and `rust-engine.exe` into `%ProgramFiles%\UniversalDataCollector\bin` (legacy install path preserved for seamless in-place upgrades).
- Places editable user configuration in `%ProgramData%\UniversalDataCollector\sources.yaml` and `.env` with `onlyifdoesntexist uninsneveruninstall` so upgrades never overwrite local settings.
- Optionally adds the CLI to system `PATH` and registers a startup Windows Scheduled Task (`UniversalDataCollectorDaemon`).

Build command on Windows with Inno Setup Compiler (`ISCC.exe`):

```powershell
ISCC.exe /DAppVersion=0.1.0 packaging\windows\installer.iss
```

## 2. macOS Standalone Installer (`.pkg`)

Build script: `packaging/macos/build_pkg.sh`.

- Supports `ARCH=arm64` (Apple Silicon) and `ARCH=amd64` (Intel).
- Installs binaries under `/usr/local/lib/universal-data-collector/bin` and symlinks `/usr/local/bin/collector` and `/usr/local/bin/rust-engine`.
- Installs a `launchd` daemon definition at `/Library/LaunchDaemons/com.universaldatacollector.daemon.plist`.
- Preserves `/Library/Application Support/UniversalDataCollector/sources.yaml` and `.env` across upgrades in `postinstall`.

## 3. Release Manifest & Update Flow

The `updater` module reads a remote JSON manifest:

```json
{
  "latest_version": "0.2.0",
  "min_supported_version": "0.1.0",
  "mandatory": false,
  "release_notes": "Improved JSON streaming and SFTP reconnect jitter.",
  "published_at": "2026-11-28T10:00:00Z",
  "artifacts": {
    "darwin/arm64": {
      "url": "https://releases.example.internal/udc/0.2.0/collector-darwin-arm64",
      "sha256": "<64-hex-sha256>",
      "binary_name": "collector"
    },
    "windows/amd64": {
      "url": "https://releases.example.internal/udc/0.2.0/collector-windows-amd64.exe",
      "sha256": "<64-hex-sha256>",
      "binary_name": "collector.exe"
    }
  }
}
```

Commands:
- `collector --version`
- `collector update check --config /path/to/sources.yaml`
- `collector update apply --config /path/to/sources.yaml`

If the computed `SHA-256` differs from the manifest, `updater` aborts immediately, logs `error_code: "CHECKSUM_MISMATCH"`, removes temporary files, and leaves existing binaries and configuration untouched.
