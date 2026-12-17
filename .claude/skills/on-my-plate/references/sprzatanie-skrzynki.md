# Sprzątanie zapchanej skrzynki z Michałem

Gdy Michał chce „zacząć z czystą kartą” i przejść zaległą pocztę razem.

## Kolejność

1. **Obraz całości.** Zrzuć skrzynkę do pliku w scratchu
   (`bun umbra gmail search "in:inbox" --account kedrzu@gmail.com --limit 1000 > inbox.tsv`), policz
   wątki per domena nadawcy i per miesiąc. Osobno `bun umbra ledger status`.
2. **Najpierw filtry, potem ręczna robota.** Powtarzalne automaty (powiadomienia narzędzi, GitHub,
   eventy, LinkedIn, marketing aplikacji) to propozycja filtrów Gmaila w jednej tabeli: co, ile,
   jaka labelka, czy `AI/Skip` (agent przestaje czytać), czy archiwizacja albo Kosz. Michał woli wyciąć je
   regułą niż przerabiać agentem, bo każdy przeczytany automat to stracone tokeny. Tworzysz tylko to,
   na co powiedział „tak”. Filtry: `gmail` skill.
3. **To, co już rozstrzygają reguły z `Poczta.md`, wyjmij od razu** (pętla `thread label --add
   <Kategoria> --remove INBOX`) i powiedz jednym zdaniem, ile i czego. Gdy nadawcę obejmuje
   zaakceptowany filtr ze `AI/Skip`, dodaj ją też istniejącym wątkom (`--add AI/Skip`). Synchronizacja
   rejestru oznaczy wtedy ich zaległe pozycje jako `filtered`, więc nie oznaczasz ich ręcznie.
4. **Reszta partiami według rodzaju**, jak sterta triażu: grupa, pytanie, reguła do `Poczta.md`.
   Rozmowy z ludźmi zostają. Pilne rzeczy (zawieszone konto, odwołana wizyta, termin) wyciągnij na
   wierzch, sprawdzając najpierw, czy zadanie w Todoist już jest.
5. Decyzje do podjęcia zbieraj w jedno pytanie (`clarify` z kilkoma pytaniami), a gdy nie odpowie,
   zakończ krótką listą tego, na co czekasz.

## Pułapki

- **Skrzynka i rejestr się rozjeżdżają.** Rejestr zna tylko pocztę od pierwszego importu, a większość
  jego nowych pozycji jest już poza skrzynką. Po wyjęciu wątków dopasuj id wątku do kolumny 4 z
  `ledger list --new --source gmail` i oznaczaj tylko to, co się znalazło. `ledger mark` bez id kończy
  się błędem, więc pustą listę sprawdź przed wywołaniem.
- **Zaległe pozycje rejestru to osobny temat niż skrzynka**: mów o nich osobno (ile, jakiego rodzaju),
  nie mieszaj z liczbą wątków w skrzynce. To w większości automaty, więc wycinaj je filtrem ze `AI/Skip`
  i `--add AI/Skip` na starych wątkach, a nie czytaniem pozycja po pozycji.
- **Daj znać wcześnie.** Przy długich operacjach hurtowych powiedz, co robisz i ile tego jest, zanim
  zaczniesz, a nie dopiero w raporcie.
