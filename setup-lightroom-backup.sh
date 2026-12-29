#!/bin/bash
set -e

# Automatyczna kopia katalogu Lightroom Classic do OneDrive - instalator LaunchAgenta.
# Idempotentny, ustawienia w scripts/lightroom-backup.env.
#
# Katalog roboczy i podglądy leżą na dysku lokalnym. Po zamknięciu Lightrooma do OneDrive trafia
# ZIP z samym katalogiem i danymi masek (scripts/lightroom-backup.sh). Starych kopii nic nie kasuje.
#
#   ./setup-lightroom-backup.sh [--status | --dry-run | --uninstall]

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
# shellcheck source=scripts/lightroom-backup.env
source "$PROJECT_ROOT/scripts/lightroom-backup.env"

PLIST_PATH="$HOME/Library/LaunchAgents/$LAUNCHD_LABEL.plist"
LOG_FILE="$LIGHTROOM_STATE_DIR/backup.log"
SERVICE="gui/$(id -u)/$LAUNCHD_LABEL"
MODE_ACTION="install"
DRY_RUN=0

for arg in "$@"; do
    case "$arg" in
        --status)    MODE_ACTION="status" ;;
        --uninstall) MODE_ACTION="uninstall" ;;
        --dry-run)   DRY_RUN=1 ;;
        -h|--help)   sed -n '4,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *)           echo "Nieznany argument: $arg" >&2; exit 1 ;;
    esac
done

# shellcheck source=scripts/require-main-checkout.sh
source "$PROJECT_ROOT/scripts/require-main-checkout.sh"

if [ "$MODE_ACTION" = "status" ]; then
    if launchctl print "$SERVICE" > /dev/null 2>&1; then echo "✓ LaunchAgent działa"; else echo "✗ LaunchAgent nie jest załadowany"; fi
    echo "Katalog: $LIGHTROOM_CATALOG_DIR"
    echo "Kopie:   $LIGHTROOM_BACKUP_DIR"
    tail -5 "$LOG_FILE" 2> /dev/null || echo "Brak logu."
    exit 0
fi

if [ "$MODE_ACTION" = "uninstall" ]; then
    if [ "$DRY_RUN" = "1" ]; then echo "[dry-run] wyładowanie i usunięcie $PLIST_PATH"; exit 0; fi
    launchctl bootout "$SERVICE" 2> /dev/null || true
    rm -f "$PLIST_PATH"
    echo "✓ Odinstalowane. Katalog i kopie zostały."
    exit 0
fi

[ -d "$LIGHTROOM_CATALOG_DIR" ] || { echo "Brak folderu $LIGHTROOM_CATALOG_DIR" >&2; exit 1; }
if [ "$DRY_RUN" = "1" ]; then echo "[dry-run] zapis i załadowanie $PLIST_PATH"; exit 0; fi

mkdir -p "$LIGHTROOM_STATE_DIR" "$(dirname "$PLIST_PATH")"
cat > "$PLIST_PATH" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$LAUNCHD_LABEL</string>
    <key>ProgramArguments</key>
    <array>
        <string>/bin/bash</string>
        <string>$PROJECT_ROOT/scripts/lightroom-backup.sh</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>WatchPaths</key>
    <array>
        <string>$LIGHTROOM_CATALOG_DIR</string>
    </array>
    <key>StartInterval</key>
    <integer>$LIGHTROOM_CHECK_INTERVAL</integer>
    <key>StandardOutPath</key>
    <string>$LOG_FILE</string>
    <key>StandardErrorPath</key>
    <string>$LOG_FILE</string>
</dict>
</plist>
PLIST
plutil -lint "$PLIST_PATH" > /dev/null

launchctl bootout "$SERVICE" 2> /dev/null || true
for _ in $(seq 1 20); do
    launchctl print "$SERVICE" > /dev/null 2>&1 || break
    sleep 0.5
done
launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH"
echo "✓ Kopia katalogu działa. Sprawdzenie: ./setup-lightroom-backup.sh --status"
