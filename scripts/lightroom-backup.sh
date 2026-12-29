#!/bin/bash
# Kopia katalogu Lightroom Classic (bez podglądów) jako ZIP do OneDrive.
# Odpala ją launchd po zmianie w folderze katalogu i co godzinę. Nic nie robi, gdy Lightroom działa
# albo katalog nie zmienił się od ostatniej kopii. Nigdy nie kasuje starych kopii.
# Instalacja: ./setup-lightroom-backup.sh
set -uo pipefail

# shellcheck source=scripts/lightroom-backup.env
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lightroom-backup.env"

mkdir -p "$LIGHTROOM_STATE_DIR"
STATE_FILE="$LIGHTROOM_STATE_DIR/last-backup"
ALERT_FILE="$LIGHTROOM_STATE_DIR/last-alert"
WORK=""
trap '[ -n "$WORK" ] && rm -rf "$WORK"' EXIT

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

# Błąd wraca co godzinę, a powiadomienie najwyżej raz dziennie.
fail() {
    log "BŁĄD: $1"
    if [ "$(cat "$ALERT_FILE" 2> /dev/null)" != "$(date +%F)" ]; then
        date +%F > "$ALERT_FILE"
        osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "Kopia Lightrooma nie powstała"' \
            -e 'end run' "$1" > /dev/null 2>&1 || true
    fi
    exit 1
}

lightroom_running() {
    pgrep -f '^/Applications/Adobe Lightroom Classic/.*/MacOS/Adobe Lightroom Classic$' > /dev/null
}

signature() {
    find "$CATALOG" "$CATALOG-data" "$CATALOG-wal" -type f -size +0 -exec stat -f '%N %z %Fm' {} + 2> /dev/null | sort
}

# Plik blokady znika chwilę przed końcem procesu.
for _ in $(seq 1 24); do
    lightroom_running || break
    sleep 5
done
lightroom_running && { log "Lightroom działa, kopia później."; exit 0; }

# Po aktualizacji Lightroom zakłada katalog pod nową nazwą, więc bierzemy ostatnio używany.
CATALOG=""
for file in "$LIGHTROOM_CATALOG_DIR"/*.lrcat; do
    [ -f "$file" ] || continue
    if [ -z "$CATALOG" ] || [ "$file" -nt "$CATALOG" ]; then CATALOG="$file"; fi
done
[ -n "$CATALOG" ] || fail "Nie widzę katalogu w $LIGHTROOM_CATALOG_DIR"

before=$(signature)
[ "$before" = "$(cat "$STATE_FILE" 2> /dev/null)" ] && { log "Bez zmian."; exit 0; }
[ -d "$LIGHTROOM_BACKUP_DIR" ] || fail "Nie widzę folderu $LIGHTROOM_BACKUP_DIR"

name=$(basename "$CATALOG" .lrcat)
WORK=$(mktemp -d) || fail "Nie mogę utworzyć folderu tymczasowego"
copy="$WORK/$name"
mkdir "$copy"
for file in "$CATALOG" "$CATALOG-wal" "$CATALOG-data"; do
    [ -e "$file" ] || continue
    cp -Rcp "$file" "$copy/" || fail "Nie mogę skopiować $(basename "$file")"
done

if lightroom_running || [ "$before" != "$(signature)" ]; then
    log "Katalog zmienił się w trakcie kopiowania, kopia później."
    exit 0
fi

# Wciela dziennik WAL do kopii, żeby w ZIP-ie był jeden kompletny plik.
sqlite3 "$copy/$name.lrcat" 'pragma journal_mode=delete;' > /dev/null || fail "Nie mogę otworzyć kopii katalogu"
check=$(sqlite3 "$copy/$name.lrcat" 'pragma integrity_check;' 2>&1)
[ "$check" = "ok" ] || fail "Katalog nie przeszedł testu spójności"

zip="$name $(date '+%Y-%m-%d %H%M%S').zip"
ditto -c -k --norsrc --keepParent "$copy" "$WORK/$zip" || fail "Nie mogę spakować kopii"
unzip -tq "$WORK/$zip" > /dev/null || fail "Spakowana kopia jest uszkodzona"
[ ! -e "$LIGHTROOM_BACKUP_DIR/$zip" ] || fail "Kopia $zip już istnieje"
mv "$WORK/$zip" "$LIGHTROOM_BACKUP_DIR/$zip" || fail "Nie mogę zapisać kopii w OneDrive"

printf '%s\n' "$before" > "$STATE_FILE"
log "Kopia gotowa: $zip"
