---
name: bank
description: >-
    Prywatne pieniądze Michała przez `bun umbra bank …`: konta ING i Revolut (Enable Banking, tylko odczyt) i
    karta kredytowa Revoluta (wyciągi z maila), jedna lista transakcji z kategoriami, reguły kategoryzacji i
    pliki w vaulcie `Finanse/`. Użyj, gdy pyta „czy zapłaciłem…”, „czy wpłynęło…”, „ile wydałem na…”, „ile
    mam na koncie”, „podsumuj wydatki”, „to nie jest X, tylko Y” o transakcji, i gdy zadanie „zapłać …” może
    być już zrobione.
---

# Bank

CLI `bun umbra bank …` (`cli/bank/`, D17). Baza `~/.umbra/bank.sqlite` jest źródłem prawdy, a vault
`Finanse/` to jej widok dla Michała. **Niczego nie da się tu zapłacić ani przelać**, i tak ma zostać.

| Komenda | Do czego |
|---|---|
| `sync` | cały ingest: konta z API, nowe wyciągi karty z Gmaila, przesunięcia `internal`, reguły. Raz dziennie (PSD2: ok. 4 odczyty dziennie bez Michała) |
| `export` | przepisuje `obsidian/Finanse/` z bazy (tylko pliki, które się zmieniły) |
| `accounts` | konta: alias, saldo, do kiedy jest zgoda (dni), ostatnia synchronizacja, błąd |
| `transactions [--search] [--from] [--to] [--account] [--category] [--uncategorized] [--min] [--max] [--limit]` | najnowsze pierwsze; kwota ujemna to wydatek; kategoria z tym, kto ją nadał (`rule:<id>`, `manual`, `internal`) |
| `categories` | lista kategorii (slug → nazwa po polsku) |
| `rules`, `rule add <kategoria> "<regex>" [--note]`, `rule remove <id>` | reguły kategoryzacji |
| `categorize <kategoria> <id…> [--note "…"]` | ręcznie, dla pojedynczych przypadków; `-` oddaje transakcję regułom |
| `summary --from <data> --to <data>` | wydane i otrzymane per kategoria i waluta |
| `import <pdf…>` | wyciąg karty z pliku (np. starszy, pobrany z aplikacji) |
| `reparse` | przelicza zapisane transakcje po zmianie parsera, bez odpytywania banku |
| `banks [nazwa]`, `connect "<bank>"`, `session "<adres>"` | podłączanie i odnawianie zgody (niżej) |

Do analiz, których komendy nie dają, czytasz bazę wprost: `sqlite3 -readonly ~/.umbra/bank.sqlite`
(tabele `accounts`, `transactions`, `rules`; kolumna `raw` to pełny JSON z banku).

## Konta

- **ING** to główne konto: z niego idą przelewy i rachunki, a kartą ING Michał doładowuje Revoluta.
- **Revolut**: konto PLN i EUR. Michał płaci głównie **kartą kredytową Revoluta**.
- **Karta kredytowa Revoluta** (`revolut-credit`) nie jest dostępna przez API. `sync` sam znajduje w
  Gmailu wyciągi z 1. dnia miesiąca (PDF), wczytuje te, których jeszcze nie było, i od 3. dnia zgłasza brak
  wyciągu za poprzedni miesiąc. Import sprawdza każdą pozycję z saldem i sumy z podsumowaniem wyciągu, więc
  błąd znaczy, że Revolut zmienił układ: zgłoś to i nie poprawiaj danych ręcznie. Zakupy kartą widać z
  opóźnieniem do miesiąca, a sprzed lipca 2026 tylko wtedy, gdy Michał dośle starsze wyciągi (`import`).
- **Przesunięcia między kontami** (`internal`) `sync` oznacza sam: przelewy na własny IBAN, doładowania
  Revoluta kartą ING („Revolut\*\*…”), a w Revolucie doładowania, wymiany walut i przelewy bez
  kontrahenta („To PLN”, „Credit card repayment”). Nie są wydatkiem i nie trafiają do vaulta.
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

## Kategorie i reguły

Kategorie są w kodzie (`cli/bank/categories.ts`, `bank categories`), dobrane do danych Michała. On ich nie
prowadzi: dobierasz je sam, a nową dodajesz, gdy grupa transakcji nie pasuje do żadnej. Kilka ustaleń:

- `twelve-steps`: warsztaty 12 Kroków (wpłaty uczestników, najem sali SP82). Rozlicza je ThinkDeep, więc
  ta kategoria przydaje się też do ewidencji w wFirmie.
- `business` (ThinkDeep) i `investments` (XTB, udziały) to przesunięcia kapitału. Są w liście, ale vault
  nie liczy ich do wydatków.
- `friends`: przelewy na telefon do znajomych i od nich (paliwo, wyjazdy, zwroty), `family`: żona, rodzice,
  teściowie.
- `cash`: bankomat, a w ING także „Cashback” (wypłata gotówki przy kasie). Premia za płatności to `income`.

**Jak kategoryzujesz.** Kontrahent, który wraca, dostaje regułę (`rule add`): regex bez rozróżniania
wielkości liter na „<kontrahent> | <opis>”. Gdy pasuje kilka reguł, wygrywa ta, która dopasowała dłuższy
fragment, więc wąska reguła („kowalski.\*szkoleni.\*”) bije szeroką („psychoterapia”). Zmiana albo usunięcie
reguły od razu przelicza to, co ona ustawiła. Pojedynczy przypadek (przelew do osoby, sklep raz w życiu)
kategoryzujesz ręcznie, z notatką, gdy opis nic nie mówi. Ręcznej kategorii ani `internal` reguły nie ruszają.
Po nowej regule sprawdź, co złapała (`transactions --category`), bo szerokie wzorce łapią za dużo.

Gdy nie wiesz, czym jest płatność, zostaw ją bez kategorii i zapytaj w rozmowie, nie w przebiegu. Odpowiedź
Michała zamieniasz w regułę z `--note`. Otwarte pytania i ustalenia o konkretnych osobach i firmach trzymasz
w `obsidian/Asystent/Memory/Finanse.md`, a nie tutaj: repo jest publiczne.

## Vault: `Finanse/`

`bank export` pisze w roocie vaulta (przestrzeń Michała):

- `Finanse/Finanse.md`: miesiące (wydane, wpływy, inwestycje i firma osobno, na co poszło najwięcej) i
  kategorie z ostatnich 12 miesięcy.
- `Finanse/Wydatki/<RRRR-MM>.md`: miesiąc, czyli suma per kategoria i wszystkie transakcje.
- `Finanse/Wydatki.csv`: jedna lista wszystkiego (bez `internal`), do dalszej obróbki.

Pliki są generowane, więc ich nie edytujesz ręcznie. Poprawka idzie do bazy (reguła albo `categorize`),
a potem robisz `export`.

## Zgoda i podłączanie

Zgoda w banku trwa najwyżej 180 dni. `sync` i `accounts` mówią, ile zostało. **14 dni przed końcem** utwórz
zadanie w Todoist „Odnów dostęp do <bank> dla asystenta” (jeśli go nie ma) z terminem przed wygaśnięciem.

Podłączenie albo odnowienie robi Michał, w rozmowie:

1. `bun umbra bank connect "<nazwa z bank banks>"` wypisuje adres. Michał otwiera go i zatwierdza w banku.
2. Bank wraca na `https://localhost:8765/bank?…code=…` (strona się nie otworzy i tak ma być). Michał
   wkleja Ci cały adres.
3. `bun umbra bank session "<adres>"`, potem `bun umbra bank sync`.

Brak klucza (`Secret ENABLE_BANKING_KEY is not set`) albo pusta lista kont w `session` zgłaszasz Michałowi
z instrukcją z `docs/design/assistant/bank-setup.md`. Kluczy nie czytasz i nie ustawiasz sam.

## Prywatność

Saldo, transakcje i numery kont to dane finansowe: **nigdy** na Telegram, do `/publish`, do zewnętrznych
usług ani do gita (repo jest publiczne: w testach tylko zmyślone dane). Do vaulta tylko przez `export`.
