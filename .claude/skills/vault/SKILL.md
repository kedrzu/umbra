---
name: vault
description: >-
    Vault Obsidiana Michała (`obsidian/`, symlink do iCloud): jak go przeszukiwać CLI `qmd` (bez MCP) i
    gdzie co zapisywać: Kontakty, Projekty, Sprawy, pamięć w Asystent/Memory, Rachunki. Użyj zawsze,
    gdy szukasz czegoś w notatkach („co wiem o…”, „kim jest…”, „gdzie to zapisałem”), zanim zapytasz
    Michała o fakt, który może być w vaulcie, i gdy zapisujesz coś do pamięci.
---

# Vault

`obsidian/` w repo to symlink do vaulta w iCloud (osobne repo gita). Struktura przestrzeni i zasady
zapisu są w `CLAUDE.md` („Struktura Plików”, „Memory System”, „Writing to the Vault”).

## Szukanie: CLI `qmd`

Jedna kolekcja: `obsidian`. Wyniki to ścieżki `qmd://obsidian/<ścieżka>` z fragmentami.

| Komenda | Do czego |
|---|---|
| `qmd query "<pytanie>" -n 10` | domyślnie: hybryda (BM25 + semantyka, rozwinięcie zapytania, reranking) |
| `qmd search "<słowa>" -n 10` | dokładne słowa, nazwiska, maile, kody (BM25) |
| `qmd vsearch "<opis>"` | samo podobieństwo znaczeniowe |
| `qmd get <ścieżka>[:linia] [-l N]` | treść dokumentu (albo `Read` na `obsidian/<ścieżka>`) |
| `qmd multi-get "<glob albo lista>" -l 40` | kilka dokumentów naraz |
| `qmd search "<…>" --files` | same ścieżki z wynikiem |

- **Kontaktów nie ładuj hurtem.** Szukaj konkretnej osoby po imieniu, nazwisku albo mailu i czytaj tylko
  jej profil.
- **Dziennik** bywa poza indeksem: tam szukaj `grep -ri` po `obsidian/Dziennik/`.
- **Indeks nie nadąża?** Notatka sprzed chwili nie jest widoczna: `qmd update && qmd embed` (zwykle robi
  to cron co godzinę).
- Do listowania plików używaj `ls`, nie globa, bo `obsidian/` jest symlinkiem.

## Zapis: gdzie co trafia

| Co wiesz | Gdzie |
|---|---|
| osoba (nowa albo nowy fakt) | `Kontakty/<Imię-Nazwisko>.md`, frontmatter wg `CLAUDE.md`, zaktualizuj `ostatni_kontakt` |
| żywy temat z krokami i ludźmi | `Sprawy/<Temat>.md` (`catch-up` skill, „Sprawy”) |
| większe przedsięwzięcie | `Projekty/<Nazwa>/<Nazwa>.md` + wpis w `Projekty/Projekty.md` |
| reguła poczty | `Asystent/Memory/Poczta.md` |
| kontekst prywatny / zawodowy | `Asystent/Memory/Personal.md` / `Work.md` |
| wzorzec, obserwacja, żargon | `Asystent/Memory/Insights.md` |
| zdarzenie z datą | `Asystent/Memory/Timeline.md` |
| sposób, w jaki Michał chce, żeby coś robić | `Asystent/Memory/Preferences.md` |
| faktura za trwałe dobro >100 zł | `Rachunki/` (PDF + notatka `typ: rachunek`) |

`Asystent/` to Twój warsztat, którego Michał nie czyta. To, co jest dla niego, ląduje w roocie vaulta.
Notatek Michała nie przerabiasz: tylko do nich dopisujesz.
