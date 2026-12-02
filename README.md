**Other language: [简体中文](README_zh.md)**

# ColorOS HDR Allowlist Manager (Material Design 3 WebUI)

This module non-destructively injects user-selected package names into two ColorOS display configuration files on OnePlus 13 (ColorOS 15 / 16), exposing HDR / Dolby Vision and UIR brightness boost capabilities to target apps:

- `/my_product/vendor/etc/multimedia_display_feature_config.xml`
- `/my_product/vendor/etc/multimedia_display_uir_config.xml`

It never modifies read-only partitions and never forces global HDR by wiping `HdrGeneric`. When a stock firmware build already ships an empty `HdrGeneric` allowlist (native global HDR), the module preserves that behavior automatically.

## What's New in v2.1.0

- **Complete Material Design 3 WebUI Overhaul**:
  - Full MD3 tonal design tokens with **System / Light / Dark** modes, 4 curated seed palettes (Indigo, Emerald, Amber, Rose), WebUI X **Monet Dynamic Color** support, and synchronous pre-paint theme initialization with zero flash.
  - **Zero-Flicker Keyed List & Event Delegation**: Reuses card DOM nodes across search, filter chips (`All` / `Enabled` / `OEM Stock`), sorting, and background label resolution so app icons never reload or flicker.
  - **OEM Stock Allowlist Badges & System Apps Toggle**: Automatically inspects clean OEM XML backups to badge apps already in `Stock HDR` or `Stock UIR`, and adds an on-demand **System apps** chip for preinstalled apps like YouTube or Google Photos.
  - **MD3 Control Center Bottom Sheet & Import / Export**: Unified bottom sheet for live runtime overview tiles, mount strategy radio cards, maintenance actions, diagnostics viewer, JSON/package-list import & export (`/sdcard/Download/hdr-oneplus13-apps.json`), and Snackbar **Undo** for bulk actions.
  - Replaced `window.confirm()` (often blocked in custom Android WebViews) with accessible MD3 modal confirmation dialogs.
- **Backend & Cold-Start Performance Optimizations**:
  - Added `hdrctl.sh webui-init` and batched Base64 JSONL logging, collapsing more than a dozen sequential startup shell calls into a single parallel bootstrap.
  - Rewrote package list normalization, deduplication, and set-difference in `hdrctl.sh` as single-pass POSIX `awk` pipelines with XML comment stripping, eliminating hundreds of subshell forks during `post-fs-data`.
  - Added `scripts/build-module.ps1` and `scripts/build-module.sh` to run the test suite and package clean LF-normalized flashable ZIPs.

## Compatibility & Mount Modes

- Inspects actual XML structure (`HdrGeneric/supportApp`, legacy `HdrVision` / `OplusDolbyVision/application`, and UIR `app_list`) rather than relying solely on OS version numbers.
- Hashes clean OEM XML files on every boot; after an OTA update, clean backups are refreshed and merged automatically.
- Mount strategies:
  - **Auto (default)**: Uses a custom-partition-capable Hybrid / Magic metamodule when detected; otherwise falls back to exact file bind mounts.
  - **Prefer Metamodule**: Stages generated XML under `my_product/vendor/etc` with `post-mount` verification and automatic bind fallback.
  - **Force Bind**: Exact read-only file bind mounts in `init`'s mount namespace — ideal for official `meta-overlayfs`, Mountify, or standalone setups.

## Usage & Building

1. Install via Magisk (with [WebUI-X-Portable](https://github.com/MMRLApp/WebUI-X-Portable)), KernelSU, or APatch, then reboot.
2. Open the module WebUI and toggle apps that should receive HDR / UIR support (saved automatically in real time).
3. Reboot to apply cleanly across display services, or tap **Apply** to bind-mount immediately for testing.

Build a flashable ZIP locally:

```powershell
# Windows PowerShell
pwsh -File scripts/build-module.ps1
```

```bash
# Linux / macOS / Git Bash
bash scripts/build-module.sh
```

## Diagnostics

Open WebUI → Control Center → **Mount Diagnostics & Logs**, or run:

```sh
su -c /data/adb/modules/enable-hdr-oneplus13-webui/action.sh status
```

Inspect `featureScheme`, `uirScheme`, `effectiveMode`, and `*Effective`. Use **Recapture OEM XML Next Boot** if you want to force a fresh backup on the next reboot.

## Acknowledgements

- [TrickyAddonModule](https://github.com/KOWX712/Tricky-Addon-Update-Target-List): Early WebUI reference
- [enable-hdr-oneplus13](https://github.com/oxford232/enable-hdr-oneplus13): Original module
