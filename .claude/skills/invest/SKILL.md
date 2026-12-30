---
name: invest
description: Inwestycje Michała przez `bun umbra invest …`: portfel na XTB odtworzony z zestawień z maila, wyceniony po bieżących kursach, historia zleceń i notowania ETF-ów, akcji i złota. Użyj, gdy pyta „co mam na XTB”, „ile wart jest mój portfel”, „jak stoi…”, „co kupić / sprzedać”, o ETF, spółkę, IKE, IKZE, OKI albo rekomendacje domów maklerskich.
---

# Invest

Tylko odczyt: CLI niczego nie kupi ani nie sprzeda. Zlecenia składa Michał, a Ty radzisz i pokazujesz liczby.

| Komenda | Do czego |
|---|---|
| `invest sync` | wczytuje nowe zestawienia XTB z Gmaila; `NOT READ` to zmieniony układ PDF, `GAP` to brakujące potwierdzenie zlecenia |
| `invest portfolio` | rachunki, a niżej suma per instrument (po ISIN), w złotych i z udziałem |
| `invest quote <symbole>` | kurs, zmiana 1 dzień / miesiąc / rok, ile poniżej szczytu z 5 lat, a w złotych rok i 5 lat |
| `invest orders` | potwierdzone zlecenia z kosztem przewalutowania |
| `invest label <rachunek> <nazwa>` | nazwa rachunku, np. IKE |

Symbole jak w XTB (`CSPX.UK`, `CDR.PL`, `AAPL.US`). Kolumny opisuje `--help`. Przed `portfolio` zrób `sync`.

- **Skąd są dane.** XTB nie ma API. Kwartalne zestawienie (ok. 10. dnia po kwartale) ma cały stan rachunku, a
  potwierdzenie przychodzi rano po dniu z transakcją. Dzisiejszych zakupów jeszcze nie widać.
- **Gotówka jest stara**: pochodzi z dnia podanego w nawiasie. Późniejsze wpłaty i przelewy między rachunkami
  sprawdź w `bank transactions --search xtb` albo zapytaj.
- **Nie ma ceny zakupu**: zestawienia jej nie podają, a zlecenia sięgają tylko najstarszego maila. Zysku na pozycji
  nie zgaduj. Da go eksport historii z xStation (Excel).
- **Notowania** są z nieoficjalnego Yahoo Finance, a kursy walut do wyceny z NBP. Historii WIG tam nie ma: weź
  `ETFBW20TR.PL` i `ETFBM40TR.PL`.
- **Sieć**: w sandboxie podaj `allowed_domains`: `query1.finance.yahoo.com`, `api.nbp.pl`.
- **Hasło do PDF-ów** (`XTB_PDF_PASSWORD`) jest w pęku kluczy. Gdy XTB je zmieni, Michał wpisuje nowe:
  `bun umbra secrets set XTB_PDF_PASSWORD`.

## Doradzanie

- Cel, horyzont i ustalony podział portfela są w `obsidian/Projekty/Inwestowanie/Inwestowanie.md`. Zacznij od niej, a
  nowe ustalenia dopisz tam.
- Wynik porównuj z ETF-em na cały świat, w złotych i z dywidendami. Sam wzrost to za mało, bo mógł go dać rynek.
- Liczby bierz z komend albo ze źródła z datą, nigdy z pamięci. Oddziel fakt od swojej opinii i podaj, co przemawia
  przeciw niej. Nie obiecuj zysków.
- Podatki i limity (IKE, IKZE, OKI) zmieniają się co roku: sprawdź je przed odpowiedzią.

Portfel to dane finansowe: nigdy na Telegram, do `/publish`, do zewnętrznych usług ani do gita.
