---
name: todoist
description: >-
    Todoist Michała przez `bun umbra todoist …`: lista zadań, szczegóły, tworzenie, edycja, przekładanie,
    przenoszenie, zamykanie i otwieranie zadań, komentarze, historia zmian. Agent ma pełną autonomię, ale
    nie ma komend kasujących. Użyj zawsze, gdy chodzi o zadanie, listę rzeczy do zrobienia, przypomnienie
    albo „dodaj / zamknij / przełóż / co mam w Todoist”.
---

# Todoist

CLI `bun umbra todoist …` (`@nzyme/todoist-cli`). Działa tokenem Michała, więc wszystko, co robisz, jest
zrobione jako on. Zadania prowadzisz sam (D4): tworzysz, edytujesz, przekładasz, przenosisz, zamykasz i
otwierasz, a potem mówisz, co zrobiłeś. **Kasować nie możesz**: takich komend po prostu nie ma.

| Komenda | Do czego |
|---|---|
| `tasks [--filter "<zapytanie>"] [--project/--section/--label]` | otwarte zadania; filtr jak w aplikacji: `today \| overdue`, `p1`, `search: faktura`, `#Bieżące` |
| `task show <id>` | zadanie w całości z komentarzami |
| `completed --since <data> [--until] [--project]` | ukończone (okno do 3 miesięcy) |
| `activity [--task <id>] [--event <typ>] [--since]` | historia zmian; kolumna `client` mówi kto: aplikacje Michała czy `umbra-assistant` |
| `projects`, `sections [--project]` | id i nazwy |
| `task add "<treść>" [--description] [--project] [--section] [--label…] [--priority p1-p4] [--due "<tekst>" \| --date]` | nowe zadanie (domyślnie w Skrzynce) |
| `task update <id> [--content] [--description] [--priority] [--add-label…] [--remove-label…]` | edycja, bez terminu |
| `task reschedule <id> (--date <data> \| --due "<tekst>")` | termin: `--date` zachowuje powtarzalność, `--due` ustawia harmonogram |
| `task move <id> (--project \| --section \| --parent)` | przeniesienie |
| `task close <id>`, `task reopen <id>` | zamknięcie zamyka zadanie, a cykliczne przesuwa na następny termin |
| `comment add <id> "<tekst>"` | komentarz; CLI dokleja stopkę `🤖 asystent (umbra)` |

- **Projekt „Bieżące”** to domyślne miejsce zadań z poczty i wiadomości. Sekcje według kategorii
  (`sections --project <id>`).
- **Priorytet** jak w aplikacji: `p1` to najpilniejsze.
- **Termin** podajesz jako `--due` (język naturalny, także po polsku, może być cykliczny) albo jako `--date`.
  Funkcja „deadline” na tym koncie nie działa (403): termin to zawsze due date.
- **Labelka** musi już istnieć, bo CLI nie tworzy nowych.
- **Każda zmiana** zrobiona poza rozmową z Michałem trafia do rejestru: `bun umbra ledger note "…"
  --outcome task|comment --link https://app.todoist.com/app/task/<id>`. Dzięki temu Michał się o niej
  dowie (`catch-up`). W rozmowie dodaj `--told`.
- **Zamykasz na podstawie źródła** i z komentarzem, który mówi dlaczego. Zadanie, które Michał sam
  otworzył ponownie, zamyka już tylko on (`activity --task <id>`).
- Darmowy plan trzyma około tygodnia historii aktywności.
