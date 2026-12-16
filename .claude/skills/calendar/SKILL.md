---
name: calendar
description: >-
    Kalendarze Michała (Google Calendar) przez `bun umbra calendar …`: które kalendarze śledzić, jak
    czytać plan dnia, sprawdzać duplikaty, tworzyć wydarzenia w kalendarzu Przypomnienia, zmieniać i
    kasować wydarzenia (z dziennikiem do cofania). Użyj, gdy chodzi o plan dnia, spotkanie, wolny
    termin, wizytę, termin z maila do wpisania albo przesunięcie lub odwołanie wydarzenia.
---

# Kalendarz

CLI `bun umbra calendar …` z roota repo, a `--help` przy każdej komendzie pokazuje opcje. Każda komenda
poza `auth` i `accounts` bierze `--account <email>`. Konta: **kedrzu@gmail.com** (prywatne, z nim
kalendarz wspólny z żoną i Przypomnienia) i **kedrzu@healed.care** (służbowe, tylko po to, żeby wiedzieć, kiedy
Michał jest zajęty, D10). Strefa czasowa to strefa Maca (Europe/Warsaw), a `--tz` ją zmienia.

| Operacja | Komenda |
|---|---|
| wydarzenia (domyślnie od dziś na 7 dni) | `events --account kedrzu@gmail.com --calendar <id> [--from 2026-12-15] [--to 2026-12-16]` |
| szukanie po tekście (tytuł, opis, miejsce, goście) | `events --calendar <id> --query "<tekst>" --from … --to …` |
| zajętość bez treści (np. konto work) | `busy <id…> --account kedrzu@healed.care --from … --to …` |
| wydarzenie z godziną | `create --title "…" --start 2026-12-20T10:00 --duration 1h --calendar <Przypomnienia> --location "…" --description "…"` |
| wydarzenie całodniowe | `create --title "…" --start 2026-12-20 [--end 2026-12-21] --calendar <Przypomnienia>` (`--end` to ostatni dzień, wliczony) |
| zmiana | `update <id> --calendar <id> [--title] [--start --end/--duration] [--location] [--description]` |
| skasowanie | `delete <id> --calendar <id>` |

`--calendar` domyślnie wskazuje kalendarz główny, więc przy M&M i Przypomnieniach podawaj go zawsze.
Wydarzenie cykliczne: id z `events` (`recurring: yes`) to jedno wystąpienie, a `--series` działa na całą
serię. Logowanie robi Michał: `bun umbra calendar auth --login-hint <email>`. Przy „not signed in” albo
`invalid_grant` zgłoś mu tę komendę.

## Śledzone kalendarze

Jedyna lista, z której czytasz plan dnia i na której sprawdzasz duplikaty przed `create`. Samo `primary`
nie wystarcza: wspólne spotkania lądują w M&M, a agent, który tam nie zajrzał, zdublował je w
Przypomnieniach. Pozostałych kalendarzy (żony, Krąg, kancelarie parafialne, Todoist, Songkick, święta)
nie śledzisz.

| Konto | Kalendarz | ID (`--calendar`) |
|-------|-----------|-------------------|
| `kedrzu@gmail.com` | Prywatny (główny) | `primary` |
| `kedrzu@gmail.com` | M&M (wspólny z żoną) | `fe92cbc25d69f63272463661de3b1cfde649659ccff7574a479de9bdf7b9be86@group.calendar.google.com` |
| `kedrzu@gmail.com` | Przypomnienia (tu tworzysz wydarzenia) | `ee7429e7ee36212354ab72908721fad6b78f7920acf49ce7d837edcc712f9ead@group.calendar.google.com` |
| `kedrzu@healed.care` | główny | `primary` (czytasz przez `busy`) |

Kalendarz `work` czytasz tylko po to, żeby wiedzieć, kiedy Michał jest zajęty. Firmowe sprawy z niego
nie są Twoje (D10), więc wystarczy `busy`, bez tytułów.

## Tworzenie wydarzeń

- Wydarzenia tworzysz **w Przypomnieniach** i **tylko z twardym terminem** ze źródła (wizyta, przegląd,
  odbiór, zebranie, data graniczna), bez pytania (zgoda z 2026-09-02). Miejsce idzie do `--location`, a
  link do źródła do `--description`. Data graniczna bez godziny to wydarzenie całodniowe.
- Przed utworzeniem przejrzyj śledzone kalendarze w tym dniu (`events --from <dzień> --to <dzień>` dla
  każdego, albo `--query`), żeby nie zdublować wydarzenia.
- Gości (`--with`) nie dodajesz bez prośby Michała: Google wysyła im zaproszenie od razu.
- Miękkie propozycje bez terminu nie trafiają do kalendarza. Michał usłyszy o nich w rozmowie.

## Zmiany i kasowanie (D18)

- Wydarzenia **zmieniasz i kasujesz sam**, bez pytania, gdy źródło to uzasadnia: termin się przesunął
  (`update`, nie nowe wydarzenie obok starego), wizytę odwołano (`delete`), powstał duplikat. CLI rusza
  tylko wydarzenia, których organizatorem jest Michał albo jego kalendarz. Cudze zaproszenia odrzuca.
- Przy wydarzeniu z gośćmi Google mail o zmianie wysyła im od razu (`--no-notify` to wyłącza). Zmień je
  tylko wtedy, gdy źródło jasno mówi, co ma się stać.
- Każdą zmianę mówisz Michałowi (raport przebiegu albo `ledger note`): co, gdzie i dlaczego.
- **Dziennik**: każde `create`, `update` i `delete`, które coś zapisało, dopisuje linię do
  `~/.umbra/calendar-journal.jsonl` (`at`, `command`, `account`, `calendarId`, `eventId`, `before`,
  `after`, czyli całe wydarzenie przed i po). Gdy CLI zgłosi, że zapis w Google się udał, a w dzienniku
  nie, wpis jest w treści błędu: dopisz go do dziennika sam i powiedz o tym Michałowi.

### Cofanie

Szukaj w dzienniku (`grep`/`jq` po tytule, dacie albo `eventId`, najnowsze na końcu pliku).

- Skasowane (`after: null`): odtwórz `create` z pól `before` (`summary`, `start`, `end`, `location`,
  `description`, ten sam `calendarId`). Dostanie nowe id. Gości z `before.attendees` dodaj tylko, jeśli
  byli, bo dostaną nowe zaproszenie.
- Zmienione: `update <eventId>` z wartościami z `before`.
- Utworzone (`before: null`): `delete <eventId>`.
