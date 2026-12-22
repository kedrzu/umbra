#!/bin/bash
set -e

# Asystent na Hermesie: instalator
# Idempotentny: możesz go odpalać dowolną liczbę razy, bo doprowadza Hermesa do
# stanu opisanego w scripts/hermes.env. Projekt i decyzje: docs/design/assistant/.
#
# Co robi:
#   1) instaluje Hermesa (bez przeglądarki i computer-use), gdy go nie ma
#   2) model: subskrypcja Claude przez plugin claude-subscription-directsdk (D1)
#   3) narzędzia: wąski zestaw, bez wbudowanych integracji Hermesa
#   4) pamięć: wyłączona (pamięcią jest vault), skille z repo
#   5) Webapp w gatewayu + hasło + `tailscale serve` (tylko tailnet, HTTPS)
#   6) gateway jako usługa launchd (startuje przy logowaniu)
#   7) cron Hermesa z hermes/cron.tsv (przebieg o 8:00 z nadrabianiem, odświeżanie qmd)
#
# Użycie:
#   ./setup-hermes.sh                     # instalacja / aktualizacja
#   ./setup-hermes.sh --status            # diagnostyka, nic nie zmienia
#   ./setup-hermes.sh --dry-run           # pokaż, co by zrobił
#   ./setup-hermes.sh --rotate-password   # nowe hasło do Webappa
#   ./setup-hermes.sh --restart           # zrestartuj gateway po zmianach
#   ./setup-hermes.sh --recreate-cron     # utwórz zadania crona od nowa (po zmianie hermes/cron.tsv)
#   ./setup-hermes.sh --uninstall         # zdejmij tailscale serve i usługę gatewaya
#
# UWAGA: restart gatewaya przerywa trwające sesje Hermesa. Przy pierwszej
# instalacji gateway startuje sam; później zmiany configu wchodzą po --restart.

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# shellcheck source=scripts/hermes.env
source "$PROJECT_ROOT/scripts/hermes.env"

export PATH="$(dirname "$HERMES_BIN"):$PATH"
export HERMES_HOME

MODE_ACTION="install"
DRY_RUN=0
ROTATE_PASSWORD=0
DO_RESTART=0
RECREATE_CRON=0

for arg in "$@"; do
    case "$arg" in
        --status)          MODE_ACTION="status" ;;
        --uninstall)       MODE_ACTION="uninstall" ;;
        --dry-run)         DRY_RUN=1 ;;
        --rotate-password) ROTATE_PASSWORD=1 ;;
        --restart)         DO_RESTART=1 ;;
        --recreate-cron)   RECREATE_CRON=1 ;;
        -h|--help)
            sed -n '3,29p' "${BASH_SOURCE[0]:-$0}" | sed 's/^# \{0,1\}//'
            exit 0
            ;;
        *)
            echo -e "${RED}Nieznany argument: $arg${NC}"
            exit 1
            ;;
    esac
done

# shellcheck source=scripts/require-main-checkout.sh
source "$PROJECT_ROOT/scripts/require-main-checkout.sh"

run() {
    if [ "$DRY_RUN" = "1" ]; then
        echo -e "  ${YELLOW}[dry-run]${NC} $*"
    else
        "$@"
    fi
}

ok()   { echo -e "  ${GREEN}✓${NC} $*"; }
warn() { echo -e "  ${YELLOW}⚠${NC} $*"; }
fail() { echo -e "  ${RED}✗${NC} $*"; }

# --- Tailscale (jak w setup-paseo-remote.sh) ------------------------------

find_tailscale() {
    local candidate
    for candidate in \
        /Applications/Tailscale.app/Contents/MacOS/Tailscale \
        "$(command -v tailscale 2>/dev/null)"; do
        [ -n "$candidate" ] && [ -x "$candidate" ] || continue
        if "$candidate" status --json >/dev/null 2>&1; then
            echo "$candidate"
            return 0
        fi
    done
    return 1
}

magic_dns_name() {
    "$TS" status --json 2>/dev/null | python3 -c "
import json,sys
d = json.load(sys.stdin)
print((d.get('Self') or {}).get('DNSName','').rstrip('.'))
"
}

# tailscaled sam binduje port TLS na adresach tailnetu; gdy zajmuje go ktoś inny
# (np. Caddy z sigmy na *:443), handshake przejmuje tamten proces.
port_squatter() {
    lsof +c 0 -nP -iTCP:"$1" -sTCP:LISTEN 2>/dev/null \
        | awk 'NR>1 && $1 !~ /^(tailscaled|IPNExtension|Tailscale)/ {print $1" (pid "$2")"; exit}'
}

serve_mapping() {
    "$TS" serve status --json 2>/dev/null | python3 -c "
import json,sys
try:
    d = json.load(sys.stdin)
except Exception:
    raise SystemExit
for host, cfg in (d.get('Web') or {}).items():
    if host.endswith(':$TLS_PORT'):
        h = (cfg.get('Handlers') or {}).get('/') or {}
        print(f\"{host} -> {h.get('Proxy','?')}\")
"
}

# --- Hermes --------------------------------------------------------------

hermes_installed() { [ -x "$HERMES_BIN" ]; }

CONFIG_SOURCE="$PROJECT_ROOT/hermes/config.yaml"
SOUL_SOURCE="$PROJECT_ROOT/hermes/SOUL.md"

config_get() { "$HERMES_BIN" config get "$1" 2>/dev/null | tr -d '\n' ; }

config_hash() { shasum "$HERMES_HOME/config.yaml" 2>/dev/null | cut -d' ' -f1; }

# Nakłada hermes/config.yaml z repo na ~/.hermes/config.yaml, klucz po kluczu.
# `hermes config set` z tą samą wartością nie rusza pliku, więc zmianę (= potrzebę
# restartu gatewaya) poznajemy po sumie kontrolnej.
apply_repo_config() {
    local before after line key value count=0
    before="$(config_hash)"
    while IFS= read -r line || [ -n "$line" ]; do
        case "$line" in ''|\#*) continue ;; esac
        key="${line%%:*}"
        value="${line#*: }"
        value="${value//\{repo\}/$PROJECT_ROOT}"
        value="${value//\{home\}/$HOME}"
        if [ "$value" = "<unset>" ]; then
            # Klucz usunięty z repo: zdejmij go też z configu Hermesa (brak klucza to nie błąd).
            run "$HERMES_BIN" config unset "$key" >/dev/null 2>&1 || true
        else
            run "$HERMES_BIN" config set "$key" "$value" >/dev/null
        fi
        count=$((count + 1))
    done < "$CONFIG_SOURCE"
    after="$(config_hash)"
    if [ "$before" != "$after" ]; then
        ok "nałożono $count kluczy z hermes/config.yaml (config się zmienił)"
        NEEDS_RESTART=1
    else
        ok "$count kluczy z hermes/config.yaml: bez zmian"
    fi
}

config_ensure() {
    local key="$1" value="$2" before
    before="$(config_hash)"
    run "$HERMES_BIN" config set "$key" "$value" >/dev/null
    if [ "$before" != "$(config_hash)" ]; then
        ok "$key → $value"
        NEEDS_RESTART=1
    else
        ok "$key = $value"
    fi
}

install_hermes() {
    local dir
    dir="$(mktemp -d)"
    curl -fsSL "$HERMES_INSTALL_URL" -o "$dir/install.sh"
    # shellcheck disable=SC2086
    bash "$dir/install.sh" $HERMES_INSTALL_FLAGS
}

plugin_installed() {
    [ -d "$HERMES_HOME/plugins/$MODEL_PLUGIN_DIR" ]
}

gateway_running() {
    # Ręcznie: "Gateway is running (PID …)"; pod launchd: "Gateway is supervised by launchd (PID …)".
    "$HERMES_BIN" gateway status 2>/dev/null | grep -qE "Gateway is (running|supervised)"
}

webapp_status() {
    "$HERMES_BIN" webapp --status 2>&1 | head -1
}

write_password() {
    local new
    new="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$PASSWORD_LENGTH")"
    umask 077
    printf '%s\n' "$new" > "$PASSWORD_FILE"
    chmod 600 "$PASSWORD_FILE"
    printf '%s\n' "$new" | "$HERMES_BIN" webapp password --username "$WEBAPP_USERNAME" --password-stdin >/dev/null
    ok "nowe hasło: odczytaj je u siebie poleceniem  cat $PASSWORD_FILE"
}

# Id zadania crona o danej nazwie (puste, gdy go nie ma).
cron_job_id() {
    local jobs="$HERMES_HOME/cron/jobs.json"
    [ -f "$jobs" ] || return 0
    python3 - "$jobs" "$1" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
jobs = data["jobs"] if isinstance(data, dict) else data
print(next((j["id"] for j in jobs if j.get("name") == sys.argv[2]), ""))
PY
}

# Doprowadza cron Hermesa do hermes/cron.tsv: skrypty kopiuje (Hermes nie przyjmuje symlinków spoza
# ~/.hermes/scripts), brakujące zadania tworzy, a z --recreate-cron tworzy wszystkie od nowa.
ensure_cron() {
    run mkdir -p "$HERMES_HOME/scripts"
    local f
    for f in "$PROJECT_ROOT"/hermes/scripts/*; do
        [ -f "$f" ] || continue
        if ! cmp -s "$f" "$HERMES_HOME/scripts/$(basename "$f")"; then
            run cp "$f" "$HERMES_HOME/scripts/"
            ok "skrypt $(basename "$f") skopiowany"
        fi
    done
    local name schedule mode what catchup id
    while IFS=$'\t' read -r name schedule mode what catchup; do
        case "$name" in ''|\#*) continue ;; esac
        id="$(cron_job_id "$name")"
        if [ -n "$id" ] && [ "$RECREATE_CRON" = "1" ]; then
            run "$HERMES_BIN" cron remove "$id" >/dev/null
            id=""
        fi
        if [ -n "$id" ]; then
            ok "$name ($schedule)"
            continue
        fi
        if [ "$mode" = "skill" ]; then
            run "$HERMES_BIN" cron create "$schedule" "Wykonaj skill $what." --name "$name" \
                --skill "$what" --workdir "$PROJECT_ROOT" --catch-up "$catchup" >/dev/null
        else
            run "$HERMES_BIN" cron create "$schedule" --name "$name" --script "$what" --no-agent \
                --catch-up "$catchup" >/dev/null
        fi
        ok "$name ($schedule): utworzone"
    done < "$PROJECT_ROOT/hermes/cron.tsv"
}

# --- Akcje ---------------------------------------------------------------

do_status() {
    local dns
    echo -e "${BLUE}Hermes: diagnostyka${NC}"
    echo
    if ! hermes_installed; then
        fail "Hermes nie jest zainstalowany ($HERMES_BIN)"
        return
    fi
    ok "$("$HERMES_BIN" --version 2>/dev/null | head -1)"
    echo "  Model     : $(config_get model.provider) / $(config_get model.default)"
    echo "  Katalog   : $(config_get terminal.cwd)"
    echo "  Pamięć    : memory_enabled=$(config_get memory.memory_enabled)"
    echo "  Skille    : $(config_get skills.external_dirs) (własne: $(config_get skills.create_dir))"
    if [ "$(readlink "$HERMES_HOME/SOUL.md")" = "$SOUL_SOURCE" ]; then
        ok "SOUL.md → hermes/SOUL.md"
    else
        fail "SOUL.md nie wskazuje na hermes/SOUL.md"
    fi
    echo
    local platform
    for platform in cli cron; do
        echo "  Narzędzia ($platform): $("$HERMES_BIN" tools list --platform "$platform" 2>/dev/null | awk '$2=="enabled" {printf "%s ", $3}')"
    done
    echo
    echo "  Gateway   : $("$HERMES_BIN" gateway status 2>/dev/null | grep -E "Gateway is" | head -1)"
    echo "  Webapp    : $(webapp_status)"
    TS="$(find_tailscale || true)"
    if [ -n "$TS" ]; then
        dns="$(magic_dns_name)"
        local mapping
        mapping="$(serve_mapping)"
        if [ -n "$mapping" ]; then
            ok "tailscale serve: $mapping"
            echo "  Z telefonu: https://$dns:$TLS_PORT  (login: $WEBAPP_USERNAME, hasło: cat $PASSWORD_FILE)"
        else
            fail "brak tailscale serve na porcie $TLS_PORT"
        fi
    else
        fail "nie znalazłem działającego CLI Tailscale"
    fi
}

do_install() {
    echo -e "${BLUE}╔════════════════════════════════════════════════════════════╗${NC}"
    echo -e "${BLUE}║        Asystent na Hermesie: instalacja / aktualizacja      ║${NC}"
    echo -e "${BLUE}╚════════════════════════════════════════════════════════════╝${NC}"
    echo

    TS="$(find_tailscale || true)"
    if [ -z "$TS" ]; then
        fail "Nie znalazłem działającego CLI Tailscale. Sprawdź, czy Tailscale działa i czy jesteś zalogowany."
        exit 1
    fi
    local dns
    dns="$(magic_dns_name)"
    [ -n "$dns" ] || { fail "Nie odczytałem nazwy MagicDNS z Tailscale."; exit 1; }

    # --- 1. Hermes ---
    echo -e "${YELLOW}Hermes...${NC}"
    if hermes_installed; then
        ok "$("$HERMES_BIN" --version 2>/dev/null | head -1)"
    else
        run install_hermes
        FIRST_INSTALL=1
    fi
    echo

    # --- 2. Model ---
    echo -e "${YELLOW}Model (subskrypcja Claude)...${NC}"
    if ! command -v claude >/dev/null 2>&1; then
        fail "brak CLI claude: plugin subskrypcji go wymaga"
        exit 1
    fi
    if plugin_installed; then
        ok "plugin $MODEL_PLUGIN"
    else
        run "$HERMES_BIN" plugins install "$MODEL_PLUGIN" >/dev/null
        ok "zainstalowano plugin $MODEL_PLUGIN"
        NEEDS_RESTART=1
    fi
    echo

    # --- 3. Konfiguracja z repo: model, narzędzia, pamięć, skille, katalog roboczy ---
    echo -e "${YELLOW}Konfiguracja z repo (hermes/)...${NC}"
    apply_repo_config
    if [ "$(readlink "$HERMES_HOME/SOUL.md")" = "$SOUL_SOURCE" ]; then
        ok "SOUL.md → hermes/SOUL.md"
    else
        [ -e "$HERMES_HOME/SOUL.md" ] && run mv "$HERMES_HOME/SOUL.md" "$HERMES_HOME/SOUL.md.bak-setup"
        run ln -s "$SOUL_SOURCE" "$HERMES_HOME/SOUL.md"
        ok "SOUL.md → hermes/SOUL.md (poprzedni: SOUL.md.bak-setup)"
        NEEDS_RESTART=1
    fi
    if [ "$BUNDLED_SKILLS_OPT_OUT" = "1" ]; then
        if [ -f "$HERMES_HOME/.no-bundled-skills" ]; then
            ok "dołączone skille Hermesa: wyłączone"
        else
            run "$HERMES_BIN" skills opt-out --remove --yes >/dev/null
            ok "usunięto dołączone skille Hermesa (przywrócisz je: hermes skills opt-in)"
        fi
    fi
    echo

    # --- 4. Webapp ---
    echo -e "${YELLOW}Webapp...${NC}"
    WEBAPP_PORT="$(config_get webapp.port)"
    config_ensure webapp.public_url "https://$dns:$TLS_PORT"
    if [ ! -f "$PASSWORD_FILE" ] || [ "$ROTATE_PASSWORD" = "1" ]; then
        if [ "$DRY_RUN" = "1" ]; then
            echo -e "  ${YELLOW}[dry-run]${NC} nowe hasło → $PASSWORD_FILE"
        else
            write_password
        fi
        NEEDS_RESTART=1
    else
        ok "hasło ustawione ($PASSWORD_FILE)"
    fi
    run "$HERMES_BIN" webapp --build-only >/dev/null
    ok "bundle Webappa zbudowany"
    echo

    # --- 6. Tailscale serve ---
    echo -e "${YELLOW}HTTPS w tailnecie (tailscale serve)...${NC}"
    local squatter mapping
    squatter="$(port_squatter "$TLS_PORT")"
    if [ -n "$squatter" ]; then
        fail "port $TLS_PORT zajmuje: $squatter. Zmień TLS_PORT w scripts/hermes.env."
        exit 1
    fi
    mapping="$(serve_mapping)"
    if echo "$mapping" | grep -qF -- "-> http://127.0.0.1:$WEBAPP_PORT"; then
        ok "już wystawione: $mapping"
    else
        # Nigdy funnel: hasło jest tylko na zaufaną sieć.
        run "$TS" serve --bg --https="$TLS_PORT" "$WEBAPP_PORT"
        ok "https://$dns:$TLS_PORT → 127.0.0.1:$WEBAPP_PORT (tylko tailnet)"
    fi
    echo

    # --- 7. Gateway ---
    echo -e "${YELLOW}Gateway (usługa launchd)...${NC}"
    if ! "$HERMES_BIN" gateway service-status 2>/dev/null | grep -q '"installed": *true'; then
        run "$HERMES_BIN" gateway install
        ok "zainstalowano usługę gatewaya"
        # Gateway uruchomiony ręcznie (np. przez instalator) musi przejść pod usługę.
        FIRST_INSTALL=1
        NEEDS_RESTART=1
    fi
    if ! gateway_running; then
        run "$HERMES_BIN" gateway start
        ok "gateway uruchomiony"
    elif [ "${NEEDS_RESTART:-0}" = "1" ] || [ "$DO_RESTART" = "1" ]; then
        if [ "$DO_RESTART" = "1" ] || [ "${FIRST_INSTALL:-0}" = "1" ]; then
            run "$HERMES_BIN" gateway restart --yes
            ok "gateway zrestartowany"
        else
            warn "zmiany wejdą po restarcie gatewaya (przerywa trwające sesje): ./setup-hermes.sh --restart"
        fi
    else
        ok "gateway działa"
    fi
    echo

    # --- 7b. Cron (hermes/cron.tsv) ---
    echo -e "${YELLOW}Cron...${NC}"
    ensure_cron
    echo

    # --- 8. Aplikacja desktopowa ---
    # Hermes Desktop budowany z zainstalowanego runtime'u (ten sam ~/.hermes, ten sam gateway).
    # Skrót w ~/Applications wskazuje na build, więc `hermes update` + przebudowa go odświeża.
    echo -e "${YELLOW}Hermes Desktop...${NC}"
    if [ ! -d "$DESKTOP_APP" ]; then
        run "$HERMES_BIN" desktop --build-only
    fi
    if [ "$(readlink "$DESKTOP_LINK")" = "$DESKTOP_APP" ]; then
        ok "$DESKTOP_LINK"
    else
        run mkdir -p "$(dirname "$DESKTOP_LINK")"
        run ln -sfn "$DESKTOP_APP" "$DESKTOP_LINK"
        ok "$DESKTOP_LINK → build Hermes Desktop"
    fi
    echo

    echo -e "${GREEN}Gotowe.${NC}"
    if [ "$DRY_RUN" != "1" ]; then
        echo "  Na Macu: aplikacja Hermes (Spotlight / ~/Applications)"
        echo "  Z telefonu (Tailscale włączony): https://$dns:$TLS_PORT"
        echo "  Login: $WEBAPP_USERNAME   Hasło: cat $PASSWORD_FILE"
        echo "  Diagnostyka: ./setup-hermes.sh --status"
    fi
}

do_uninstall() {
    TS="$(find_tailscale || true)"
    echo -e "${YELLOW}Zdejmuję tailscale serve i usługę gatewaya...${NC}"
    [ -n "$TS" ] && run "$TS" serve --https="$TLS_PORT" off || true
    hermes_installed && run "$HERMES_BIN" gateway uninstall || true
    ok "zdjęte. Hermes, jego config i sesje zostają w $HERMES_HOME"
}

case "$MODE_ACTION" in
    status)    do_status ;;
    uninstall) do_uninstall ;;
    install)   do_install ;;
esac
