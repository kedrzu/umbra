---
name: gmail
description: >-
    Poczta Michała przez `bun umbra gmail …`: szukanie i czytanie wątków jako Markdown, załączniki,
    szkice odpowiedzi (nigdy wysyłka), labelki, wyjmowanie ze skrzynki i filtry. Użyj zawsze, gdy chodzi
    o maila, skrzynkę, załącznik albo odpowiedź do napisania: „znajdź maila od…”, „co pisał…”, „odpisz
    na…”, „zapisz załącznik”.
---

# Gmail

CLI `bun umbra gmail …` z roota repo, a `--help` przy każdej komendzie pokazuje opcje. Każda komenda
poza `accounts` bierze `--account <email>`. Asystent prywatny działa na **kedrzu@gmail.com**. Poczta
służbowa (kedrzu@healed.care) jest poza zakresem (D10).

| Operacja | Komenda |
|---|---|
| szukanie (składnia Gmaila) | `search "<query>" --account kedrzu@gmail.com [--limit 20]` |
| wątek / wiadomość jako Markdown | `thread <threadId>`, `message <messageId>` (`--raw` = oryginał) |
| labelki i miejsce w skrzynce, jednym wywołaniem | `thread label <threadId> --add <Kategoria> --remove INBOX` |
| labelki konta | `labels list`, `labels create <nazwa>` |
| załącznik na dysk | `attachment save <messageId> <partId>` → `~/.cache/gmail-cli/attachments/<messageId>/` |
| szkice | `draft create`, `draft list [--thread <id>]`, `draft get <id>`, `draft update <id>`, `draft discard <id>` |
| filtry (labelki, archiwizacja, Kosz po zgodzie) | `filters list`, `filters create --from/--query --add/--remove` |

- **Labelki to kategorie** z `obsidian/Asystent/Memory/Poczta.md`, po polsku. Żadnych labelek stanu
  (`AI/Done`, `AI/Triage`), priorytetu (`P/*`) ani „do zrobienia” (`Wymaga …`): stan trzyma rejestr, a
  zadania są w Todoist. Stare labelki zostają na starych wątkach.
- **`AI/Skip`** (D14) to jedyny wyjątek: ukryta labelka, którą nadaje filtr obok kategorii, gdy Michał
  zgodził się, żeby agent takiej poczty w ogóle nie czytał. Rejestr wpisuje ją jako `filtered` i nigdy
  nie trafia do kolejki. Ręcznie nadajesz ją tylko istniejącym wątkom poczty, którą obejmuje już
  zaakceptowany filtr ze `AI/Skip`.
- **Wyjęcie ze skrzynki** to `--remove INBOX` z labelką kategorii. Rozmowy z człowiekiem nie wyjmujesz,
  chyba że Michał o to poprosi.
- **Szkice**: treść w Markdownie przez stdin (`--body-file -` z heredoc) albo z pliku. CLI dokleja podpis
  konta i, przy odpowiedzi (`--thread <threadId>`), cytat oraz nagłówki. Nie dopisuj podpisu sam.
  Załączniki dodajesz przez `--attach <ścieżka>`, a obrazek w treści to `![opis](ścieżka)`. Poprawka
  szkicu to `draft update`, nie nowy szkic: przed szkicem odpowiedzi sprawdź `draft list --thread`.
  `draft discard` wolno tylko na własnych, zastąpionych szkicach.
- **Nigdy nie wysyłasz** (takiej komendy nie ma) i nigdy nie oznaczasz jako spam.
- **Kosz** (`thread label <threadId> --add TRASH`, D21) tylko dla wątków, o których wyrzucenie Michał poprosił
  albo które obejmuje reguła „Kosz” w `Poczta.md`. Nigdy z własnego osądu. Najpierw obejrzyj listę wątków, a
  potem powiedz, ile i czego wyrzuciłeś. Cofnięcie w ciągu 30 dni: `--remove TRASH`.
- **Filtry** tworzysz tylko z jawną zgodą Michała na konkretny filtr: zaakceptowana propozycja
  (`catch-up` skill) albo jego wyraźne „tak” w rozmowie na filtr, który nazwałeś z kryterium i akcją
  (labelka kategorii, `AI/Skip`, archiwizacja, Kosz). Kosz (`--add TRASH`) wolno tylko wtedy, gdy zgoda
  wprost go obejmuje (D14). Spamu i przekazywania nie ma nigdy. Przy powtarzalnej poczcie automatów (GitHub, Linear, Luma, Spotify, LinkedIn, marketing
  aplikacji) najpierw proponuj filtr, a dopiero potem przerabianie: Michał nie chce, żeby agent spalał
  tokeny na poczcie, którą da się rozstrzygnąć regułą. Filtr działa tylko na nową pocztę, więc istniejące
  wątki wyjmujesz osobno (`thread label`). Przed pierwszym filtrem sprawdź `filters list`: błąd o braku
  `gmail.settings.basic` znaczy, że Michał musi się zalogować ponownie
  (`bun umbra gmail auth --login-hint kedrzu@gmail.com`). Nie filtruj poczty, za którą może stać
  realny problem (zaległe płatności, zawieszenie konta), nawet od automatu.
- **Stare filtry Michała** (`filters list` pokazuje też te spoza CLI: Kosz, `Śmieci`, przekazywanie) są
  jego. Nie ruszasz ich, najwyżej proponujesz przepięcie na kategorię + `AI/Skip`.
- **Brakuje funkcji w CLI?** Mechanika Gmaila to `@nzyme/gmail-cli`, a rejestr to `@nzyme/assistant`, oba
  w `~/Dev/nzyme`. Zmianę robi tam subagent z pełną specyfikacją, według `git-workflow` tego repo: PR
  bez scalania i bez wydania, bo scala i wydaje Michał. Potem sprawdź PR (`gh pr view`, CI) i przełącz
  `~/Dev/nzyme` z powrotem na `main`, bo subagent zostawia gałąź. Opcja wchodzi do umbry
  (`cli/UmbraLedger.ts`, `cli/umbra.ts`, wersja `@nzyme/*`) dopiero po wydaniu paczki.
- **Hurtowe operacje** robisz pętlą w shellu z listy id wątków (`search … --limit 1000` daje TSV:
  id wątku, data, nadawca, temat, liczba wiadomości). Grupowanie po domenie nadawcy
  (`cut -f3 | sed -E 's/.*<([^>]+)>.*/\1/' | awk -F@ '{print $2}' | sort | uniq -c`) pokazuje, co
  zaśmieca skrzynkę.
- **Logowanie robi Michał**: `invalid_grant` albo „not signed in” zgłaszasz mu z komendą wyżej. Tokeny
  są w pęku kluczy, więc ich nie czytasz.
- Link do wątku: `https://mail.google.com/mail/?authuser=kedrzu@gmail.com#all/<threadId>`.
