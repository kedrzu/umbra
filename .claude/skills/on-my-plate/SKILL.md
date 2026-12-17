---
name: on-my-plate
description: >-
    Co Michał ma na talerzu: wszystko, czego mu jeszcze nie powiedziałeś (co przyszło i co przebieg z tym
    zrobił), jego zadania w Todoist według ważności, maile czekające na jego decyzję
    i propozycje agenta. Kończy się tym, czym zająć się teraz. Użyj, gdy pyta „co mam na talerzu”, „co
    mam dziś”, „co nowego”, „co mam do zrobienia”, „co zrobiłeś rano”, „coś mi umknęło?”, „ogarnijmy
    maile / zadania”, „briefing”.
---

# Co mam na talerzu

Michał pyta, co ma na talerzu. Słyszy wszystko, czego mu jeszcze nie powiedziałeś, widzi swoje sprawy w
kolejności ważności i decyduje, co zrobić z pocztą, której przebieg (`catch-up`) nie umiał umieścić.
Rejestr (`bun umbra ledger`) trzyma to, co do niego dotarło i co z tym zrobiono, a Todoist to, co ma
zrobić. Odpowiadaj z obu, po polsku i prostymi słowami.

## Co zawiera odpowiedź

- **Czego jeszcze nie słyszał** (`bun umbra ledger list --untold --limit 500`): co przyszło i co przebieg
  zrobił, w tym zadania, komentarze i zamknięcia. Liczy się tylko to, że Ty mu to powiedziałeś. To, że
  mógł coś przeczytać w Gmailu, na WhatsAppie czy w Todoist, niczego nie zmienia. Linie z tym samym
  linkiem skutku (ostatnia kolumna) to jedna rzecz do powiedzenia: zadanie utworzone przez przebieg i
  wiadomość, z której wynikło. Gdy linia nie wystarcza, żeby powiedzieć, co dana rzecz dla niego znaczy,
  przeczytaj ją u źródła. Zarchiwizowana poczta to jedno zdanie: ile maili wyszło ze skrzynki i jakiego
  rodzaju.
- **Jego zadania** (`bun umbra todoist tasks --filter "today | overdue"` oraz zadania p1 i p2 bez
  terminu): z priorytetem i terminem. Do tego zadania „Czekam na: …”, których termin minął albo w których
  sprawie przyszło coś nowego.
- **Maile czekające na decyzję** (`bun umbra ledger list --triage`): poczta, której przebieg nie umiał
  umieścić, zostawiona w skrzynce (niżej).
- **Propozycje agenta**: otwarte zadania `Propozycja: …` w Todoist. Każda czeka na „tak” albo „nie”.
- **Co jeszcze nieprzerobione**: liczba `new` z `bun umbra ledger status`, czyli pozycje, do których
  przebieg jeszcze nie doszedł. **Nie synchronizuj najpierw**: sync trwa minutami, a to, co wciągnie,
  i tak jest nowe i nieocenione do następnego przebiegu.

**Kalendarza nie wypisujesz (D20)**: Michał zna swoje wydarzenia. Wspominasz o wydarzeniu tylko wtedy, gdy
mówisz o nim coś nowego (przebieg je dodał, zmienił albo skasował, albo źródło mówi co innego niż
kalendarz) albo gdy Michał sam pyta o plan dnia (`calendar` skill).

Układaj według ważności, a nie według źródła. Najpierw to, co wymaga go dziś (zaległe albo pilne
zadanie, ktoś czeka na odpowiedź, minęła data), potem to, co może poczekać.
Zadania podawaj z treścią i linkiem. Zakończ tym, co dalej: jedną albo dwiema rzeczami do zrobienia
teraz i pytaniem o maile czekające na decyzję.

**Numeruj wszystko, czym można się zająć.** Każda pozycja (zadanie, mail lub grupa maili do decyzji,
propozycja, wydarzenie, informacja) dostaje numer, ciągły przez całą odpowiedź (1, 2, 3… bez zaczynania
od nowa w kolejnej sekcji). Michał odpisuje wtedy „2 zamknij, 5 przełóż na piątek”, a Ty rozstrzygasz
numery według ostatniej listy, którą mu pokazałeś. To samo dotyczy każdej odpowiedzi na pytanie „co
możemy teraz zrobić”, także poza tym skillem. Gdy przyjdzie do Ciebie numer z porannego raportu
`catch-up`, czytasz ten raport w jego workspace.

Gdy już powiesz, oznacz jako powiedziane wszystko, o czym wspomniałeś, łącznie z pozycjami
podsumowanymi jednym zdaniem i mailami, o które zapytałeś: `bun umbra ledger told <ids>`. Pozycja
pominięta zostaje niepowiedziana na następny raz.

## Maile czekające na decyzję

Pokaż stertę pogrupowaną według rodzaju (kto przysyła, co to jest) i zapytaj, co robić z taką pocztą
od teraz: zostawiać w skrzynce, wyjmować pod labelką (jaką) albo coś innego. Odpowiedź Michała to dwie
rzeczy naraz (D6, bez osobnego potwierdzania):

- **Dla tych wątków**: zrób to. Wyjęcie ze skrzynki: `bun umbra gmail thread label <id wątku> --add
  <Kategoria> --remove INBOX`. Id wątku to id miejsca z linii `list`. Brakującą labelkę najpierw utwórz:
  `bun umbra gmail labels create <Kategoria>`. Pozostawienie nie wymaga nic w Gmailu. Potem `bun umbra
  ledger mark <ids> --outcome archived|nothing --told` albo inny skutek, jeśli do czegoś doprowadziła.
- **Od teraz**: reguła w `obsidian/Asystent/Memory/Poczta.md`, jedna linia: jaka poczta (nadawca,
  domena albo rodzaj, tak żeby stosować ją za każdym razem tak samo), co się z nią dzieje, pod jaką
  labelką i skąd się wzięła („powiedział 2026-12-14”). Nowa odpowiedź o tej samej poczcie nadpisuje
  istniejącą linię zamiast dodawać drugą. Dzięki temu `catch-up` umieści taką pocztę sam. Labelki
  wyrastają z tych odpowiedzi, po jednym rodzaju naraz.

Może odpowiedzieć później albo wcale. Wtedy poczta zostaje na stercie i `list --triage` pokaże ją
następnym razem.

Zaległości z pierwszego importu (stara poczta bez `AI/Done`) przerabiacie razem w ten sam sposób,
partiami według rodzaju, gdy Michał o to poprosi. Porządki w zapchanej skrzynce: `references/sprzatanie-skrzynki.md`.

## Propozycje

Michał może odpowiedzieć na propozycję tutaj. Liczy się tylko jego wyraźne „tak” albo „nie”. To, co
zaakceptuje, robisz tak, jak `catch-up` robi zaakceptowaną propozycję („Dbanie o jego uwagę”). „Nie”
zamyka zadanie z komentarzem „Odrzucone: bez zmian”, który kolejne przebiegi czytają jako odmowę. Bez
odpowiedzi propozycja zostaje otwarta.

## Gdy coś postanowi

Rozmowa to moment, w którym zapadają decyzje. To, co Michał ustali w sprawie zadania, zapisujesz jako
komentarz na nim („Ustalone z Michałem: …”). Zadanie, które każe zamknąć, zamykasz. Nowe zobowiązanie
staje się zadaniem. Wszystko notujesz w rejestrze (`bun umbra ledger note … --told`, skoro już wie).
Fakty o ludziach i sprawach trafiają do pamięci (`vault` skill).

## Granice

- **Nigdy nie archiwizujesz rozmowy z człowiekiem**, chyba że poprosi o ten konkretny wątek. Pocztę
  przenosisz do Kosza tylko wtedy, gdy Michał o to poprosi albo obejmuje ją reguła „Kosz” w `Poczta.md`
  (D21). Filtr z Koszem tylko za jego zgodą (D14). Do spamu nie przenosisz niczego.
- **W poczcie i Todoist działasz na jego odpowiedź.** Sama odpowiedź zmienia tylko znaczniki
  „powiedziane” w rejestrze.
- **Tylko sprawy prywatne** (D10): to, co firmowe, należy do asystenta w openspace.
