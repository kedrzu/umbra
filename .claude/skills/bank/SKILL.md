---
name: bank
description: >-
    Prywatne konta bankowe Michała (ING, Revolut) przez `bun umbra bank …`: saldo, transakcje, sprawdzanie,
    czy coś zapłacił albo czy coś wpłynęło, kategorie wydatków i podsumowania miesiąca. Tylko odczyt, przez
    Enable Banking (PSD2). Użyj, gdy pyta „czy zapłaciłem…”, „czy wpłynęło…”, „ile wydałem na…”, „ile mam
    na koncie”, „podsumuj wydatki”, i gdy zadanie „zapłać …” może być już zrobione.
---

# Bank

CLI `bun umbra bank …` (`cli/bank/`, D17). Dane idą z banków przez Enable Banking (PSD2, tylko odczyt) do
lokalnego pliku `~/.umbra/bank.sqlite`. **Niczego nie da się tu zapłacić ani przelać**, i tak ma zostać.

| Komenda | Do czego |
|---|---|
| `accounts` | konta: alias, saldo, do kiedy jest zgoda (dni), ostatnia synchronizacja, błąd |
| `sync [--account <alias>] [--from <data>]` | nowe transakcje i salda; raz dziennie (PSD2: ok. 4 odczyty dziennie bez Michała) |
| `transactions [--search <tekst>] [--from] [--to] [--account] [--category] [--uncategorized] [--min] [--max] [--limit]` | z lokalnego pliku, najnowsze pierwsze; kwota ujemna = wydatek |
| `categorize <kategoria> <id…> [--note "…"]` | kategoria (i notatka); `-` czyści; synchronizacja jej nie rusza |
| `summary --from <data> --to <data> [--with-internal]` | wydane i otrzymane per kategoria i waluta |
| `import <pdf…>` | wyciąg z karty kredytowej Revoluta (niżej); ponowny import niczego nie zmienia |
| `reparse` | przelicza zapisane transakcje po zmianie parsera, bez odpytywania banku |
| `banks [nazwa]`, `connect "<bank>"`, `session "<adres>"` | podłączanie i odnawianie zgody (niżej) |

Do analiz, których komendy nie dają, możesz czytać plik wprost: `sqlite3 -readonly ~/.umbra/bank.sqlite`
(tabele `accounts`, `transactions`, kolumna `raw` to pełny JSON z banku).

## Konta

- **ING** to główne konto: z niego idą przelewy i rachunki.
- **Revolut**: Michał przelewa tam pieniądze z ING i płaci głównie **kartą kredytową Revoluta**. Przelewy
  ING → Revolut i spłaty karty to przesunięcia między jego kontami, a nie wydatki: kategoria
  `internal` (sync nadaje ją sam, gdy IBAN drugiej strony jest jego). Wydatkiem jest zakup kartą.
- **Karta kredytowa Revoluta** (`revolut-credit`) nie jest dostępna przez API. Revolut wysyła 1. dnia
  miesiąca mail „…wyciąg z karty kredytowej” z PDF-em `<data>_statement.pdf`. Szukasz go przez
  `bun umbra gmail search --account kedrzu@gmail.com 'from:revolut.com "wyciąg z karty kredytowej" has:attachment'`,
  zapisujesz (`gmail attachment save … 1`) i wczytujesz `bank import <ścieżka>`. Import sprawdza każdą pozycję
  z saldem i sumy z podsumowaniem wyciągu, więc błąd importu znaczy, że Revolut zmienił układ: zgłoś
  to i nie poprawiaj danych ręcznie. Zakupy kartą widać z opóźnieniem do miesiąca. Spłaty karty to
  `internal` po obu stronach (w Revolucie PLN jako „To PLN”/„Credit card repayment”).
- **Kantor Alior** (konto walutowe, prywatne): na razie poza API. Od 7.02.2027 Alior przenosi kantor do
  Alior Online, wtedy spróbuj `connect "Alior Bank"`.
- **Erste** jest firmowe: poza zakresem (D10, a darmowy tryb Enable Banking wyklucza konta firmowe).

## Sprawdzanie płatności

„Czy zapłaciłem X” albo „czy wpłynęło od Y”: najpierw `sync` (jeśli dziś jeszcze nie było), potem
`transactions --search <odbiorca lub numer faktury> --from <data>`, ewentualnie `--min/--max` wokół kwoty.
Pending (`PDNG`) znaczy „wyszło, jeszcze niezaksięgowane”. Brak wyniku sprawdź jeszcze innym słowem i bez
`--search`, po kwocie, zanim powiesz, że płatności nie ma. Opis przelewu bywa skrócony przez bank.

Zadanie „zapłać …” w Todoist zamykasz, gdy znajdziesz przelew, z komentarzem: data, kwota, odbiorca,
tytuł (D4). Transakcja nie ma linku, więc źródło to „ING, <data>, <kwota>, <tytuł>”.

## Kategorie

Angielskie slugi, w raportach po polsku:

| slug | po polsku |
|---|---|
| `groceries` | spożywcze |
| `restaurants` | restauracje i kawiarnie |
| `transport` | transport, paliwo, parkingi |
| `housing` | mieszkanie (czynsz, media, internet) |
| `health` | zdrowie |
| `shopping` | zakupy (ubrania, elektronika, dom) |
| `subscriptions` | subskrypcje |
| `travel` | podróże |
| `leisure` | rozrywka, sport, hobby |
| `gifts` | prezenty |
| `taxes` | podatki i ZUS |
| `fees` | opłaty bankowe |
| `income` | wpływy (wynagrodzenie, faktury) |
| `internal` | przesunięcia między własnymi kontami |
| `other` | inne |

Kategoryzujesz po kontrahencie, opisie i MCC (`raw`). Gdy nie wiesz, co to za płatność, zostaw bez
kategorii i zapytaj w rozmowie, a nie w przebiegu. Reguły typu „Żabka → groceries”, które Michał
potwierdzi albo poprawi, zapisuj w `obsidian/Asystent/Memory/Finanse.md`, żeby kolejne przebiegi
kategoryzowały tak samo. Nową kategorię dodajesz tylko po jego słowie, i wtedy także do tej tabeli.

## Zgoda i podłączanie

Zgoda w banku trwa najwyżej 180 dni. `sync` i `accounts` mówią, ile zostało. **14 dni przed końcem** utwórz
zadanie w Todoist „Odnów dostęp do <bank> dla asystenta” (jeśli go nie ma) z terminem przed wygaśnięciem.

Podłączenie albo odnowienie robi Michał, w rozmowie:

1. `bun umbra bank connect "<nazwa z bank banks>"` wypisuje adres. Michał otwiera go i zatwierdza w banku.
2. Bank wraca na `https://localhost:8765/bank?…code=…` (strona się nie otworzy i tak ma być). Michał
   wkleja Ci cały adres.
3. `bun umbra bank session "<adres>"`, potem `bun umbra bank sync`.

Brak klucza (`Secret ENABLE_BANKING_… is not set`) albo pusta lista kont w `session` zgłaszasz Michałowi
z instrukcją z `docs/design/assistant/bank-setup.md`. Kluczy nie czytasz i nie ustawiasz sam.

## Prywatność

Saldo, transakcje i numery kont to dane finansowe: **nigdy** na Telegram, do `/publish` ani do
zewnętrznych usług. Podsumowania do vaulta tylko na prośbę Michała.
