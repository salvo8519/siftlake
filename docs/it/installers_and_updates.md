# SiftLake — Installer Standalone & Auto-Update Verificati

## 1. Installer Standalone Windows (Inno Setup)

Script sorgente: `packaging/windows/installer.iss`.

- Installa `collector.exe` e `rust-engine.exe` in `%ProgramFiles%\UniversalDataCollector\bin` (percorso legacy preservato per upgrade in-place trasparenti).
- Posiziona le configurazioni modificabili in `%ProgramData%\UniversalDataCollector\sources.yaml` e `.env` con `onlyifdoesntexist uninsneveruninstall` affinché gli aggiornamenti non sovrascrivano mai le impostazioni locali.
- Aggiunge opzionalmente la CLI al `PATH` di sistema e registra un Windows Scheduled Task all'avvio (`UniversalDataCollectorDaemon`).

Comando di build su Windows con Inno Setup Compiler (`ISCC.exe`):

```powershell
ISCC.exe /DAppVersion=0.1.0 packaging\windows\installer.iss
```

## 2. Installer Standalone macOS (`.pkg`)

Script di build: `packaging/macos/build_pkg.sh`.

- Supporta `ARCH=arm64` (Apple Silicon) e `ARCH=amd64` (Intel).
- Installa i binari in `/usr/local/lib/universal-data-collector/bin` e crea i symlink `/usr/local/bin/collector` e `/usr/local/bin/rust-engine`.
- Installa la definizione del demone `launchd` in `/Library/LaunchDaemons/com.universaldatacollector.daemon.plist`.
- Preserva `/Library/Application Support/UniversalDataCollector/sources.yaml` e `.env` durante gli upgrade in `postinstall`.

## 3. Release Manifest & Flusso di Aggiornamento

Il modulo `updater` legge un manifest JSON remoto:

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

Comandi disponibili:
- `collector --version`
- `collector update check --config /path/to/sources.yaml`
- `collector update apply --config /path/to/sources.yaml`

Se lo `SHA-256` calcolato differisce dal manifest, `updater` interrompe immediatamente l'operazione, registra `error_code: "CHECKSUM_MISMATCH"`, rimuove i file temporanei e lascia intatti binari e configurazioni esistenti.
