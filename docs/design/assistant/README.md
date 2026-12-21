# Asystent na Hermesie

Przebudowa umbry w jedno miejsce, do którego spływa wszystko, co do mnie dociera (poczta, WhatsApp,
Todoist), i w którym załatwiam sprawy rozmową z agentem. Model jest przeniesiony z asystenta healed
(`healedcare/healed`, `docs/design/personal-assistant/`, implementacja w `healedcare/openspace`),
przycięty do jednej osoby. Decyzje z datami i uzasadnieniem: [DECISIONS.md](DECISIONS.md).

## Co się zmienia

- **Nic nie ginie.** Skrypt synchronizacji wciąga każdą nową wiadomość z każdego źródła do rejestru
  (SQLite na Macu). Agent przerabia tę kolejkę zamiast polegać na wyszukiwaniach, które sam ułożył.
  Każda pozycja ma dwa stany: *przerobiona* (agent zrobił, co trzeba) i *powiedziana* (agent mi to
  przekazał w rozmowie). [D3](DECISIONS.md#d3)
- **Todoist to lista zobowiązań, a agent prowadzi ją sam.** Tworzy, edytuje, przenosi, zamyka i
  otwiera zadania bez pytania, a przy każdym zamknięciu zostawia komentarz ze źródłem. Nigdy niczego
  nie kasuje. [D4](DECISIONS.md#d4)
- **Skrzynka trzyma tylko to, co mam przeczytać albo czym się zająć w Gmailu.** Szum wychodzi od razu
  z labelką. Rozmowa z człowiekiem zostaje, dopóki sam jej nie zarchiwizuję. Nie ma markerów
  `Wymaga …` ani statusów `AI/*`. Mail z terminem ważności można odłożyć na dzień razem z akcjami, które
  skrypt wtedy wykona. [D5](DECISIONS.md#d5), [D22](DECISIONS.md#d22), [D23](DECISIONS.md#d23)
- **Triaż dzieje się w „co mam na talerzu”**, a nie w osobnej sesji. Agent pokazuje maile, których
  nie umiał przypisać, a moja odpowiedź od razu porządkuje te wątki i staje się regułą.
  [D6](DECISIONS.md#d6)
- **Sprawy** to notatki w vaulcie, jedna na żywy temat. Każde zdanie wskazuje źródło, a agent czyta
  sprawę, zanim oceni nową wiadomość. [D7](DECISIONS.md#d7)

## Elementy

| Element | Gdzie |
|---|---|
| Todoist CLI (`schema`, `get` i nazwane zapisy, bez kasowania) | `@nzyme/todoist-cli`, w umbrze `bun umbra todoist …` |
| Rejestr i wspólne narzędzia asystenta | `@nzyme/assistant` (nazwa robocza), wydzielony z `openspace/cli/ledger/`; źródła healed (Slack, Linear, Fireflies) zostają w openspace, a źródła umbry (Gmail prywatny, Todoist, WhatsApp) w umbrze |
| Przebieg zaplanowany (odpowiednik `catch-up`) | skill w umbrze, uruchamiany cronem Hermesa |
| „Co mam na talerzu” (odpowiednik `on-my-plate`) | skill w umbrze, interaktywny |
| Środowisko i telefon | Hermes Agent: model z subskrypcji Claude, Webapp po Tailscale, docelowo Hermes Mobile [D1](DECISIONS.md#d1) |

## Hermes na tym Macu

**Konfiguracja żyje w repo, a `~/.hermes` to tylko runtime.** W repo leżą `hermes/config.yaml`
(klucze nakładane na config Hermesa), `hermes/SOUL.md` (podlinkowany jako `~/.hermes/SOUL.md`),
`hermes/skills/` (skille, które Hermes tworzy sam, `skills.create_dir`) i `.claude/skills/` (skille
wspólne z Claude Code). Poza repo zostaje to, co nie może trafić do publicznego gita albo jest
stanem: `.env` i hash hasła, sesje (`state.db`), logi, kod Hermesa i pluginów.

`./setup-hermes.sh` (instalacja i zdalny dostęp w `scripts/hermes.env`, flagi `--status` /
`--dry-run` / `--rotate-password` / `--restart` / `--uninstall`). Skrypt jest idempotentny i robi to:

- model: Opus przez plugin `claude-subscription-directsdk` na subskrypcji ([D1](DECISIONS.md#d1));
- narzędzia na platformach `cli` (TUI, Webapp, Desktop) i `cron`: `terminal`, `file`, `skills`,
  `todo`, `clarify`, `session_search`, `delegation`, `cronjob`, `vision`. Bez wbudowanych integracji
  Hermesa (web, przeglądarka, connections, computer-use, pamięć), bez dołączonych skilli i bez
  pluginów `google`/`qqbot`/`weixin`;
- katalog roboczy to repo umbry, więc Hermes wczytuje `CLAUDE.md`. Skille czyta z `.claude/skills`;
- Webapp gatewaya na `127.0.0.1:9120`, wystawiony przez `tailscale serve` na
  `https://<maszyna>.ts.net:9443`, tylko w tailnecie. Port 443 zajmuje Caddy z sigmy, a 8443 Paseo.
  Logowanie hasłem: hash jest w configu Hermesa, a jawne hasło w `~/.hermes/webapp-password` (0600);
- gateway działa jako usługa launchd `ai.hermes.gateway`;
- Hermes Desktop jest zbudowany z zainstalowanego runtime'u (`hermes desktop --build-only`), a skrót
  leży w `~/Applications/Hermes.app`. Korzysta z tego samego `~/.hermes` i tego samego gatewaya.

## Kolejność

1. `@nzyme/todoist-cli` i podpięcie go do `bun umbra`.
2. `@nzyme/assistant`: rejestr wydzielony z openspace oraz źródła umbry.
3. Skille przebiegu i „na talerzu”, rulebook przepisany pod D5/D6, Sprawy w vaulcie. Najpierw w
   Claude Code, na prawdziwej skrzynce.
4. Hermes: instalacja, logowanie, Webapp po Tailscale, przeniesienie skilli i crona. Paseo działa
   równolegle, dopóki Hermes się nie sprawdzi.

## Poza zakresem

Poczta służbowa (healed.care). Zajmuje się nią asystent w openspace. [D8](DECISIONS.md#d8)
