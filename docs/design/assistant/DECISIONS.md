# Decyzje

## D1

**Hermes korzysta z mojej subskrypcji Claude przez oficjalny plugin Nous
`claude-subscription-directsdk-experimental`. Plugin uruchamia niezmodyfikowane `claude` zalogowane
na moje konto i nie przechowuje żadnego tokenu.** (2026-12-11, właściciel: „ta opcja, która pozwala
korzystać z subskrypcji”)

**Dlaczego.** Wbudowane logowanie Hermesa (`hermes model` → Anthropic OAuth) przechowuje token
claude.ai i przedstawia się jako Claude Code. Regulamin Anthropic zabrania aplikacjom zewnętrznym jednego
i drugiego. Według dokumentacji Hermesa ta droga rozlicza się wyłącznie z dokupionego extra usage.
Plugin zostawia logowanie w Claude Code, a Agent SDK i `claude -p` korzystają według Anthropic z
limitów planu. Ryzyko nie jest zerowe: Anthropic zabrania też kierowania ruchu narzędzi zewnętrznych
na limity subskrypcji, a w zgłoszeniu NousResearch/hermes-agent#146767 nikt nie rozstrzygnął, czy to
dozwolone.

**Odrzucone.** Wbudowane OAuth Hermesa (wyżej). Klucz API (bez ryzyka dla konta, ale osobne koszty
za tokeny).

## D2

**Vault zostaje w iCloud. Na razie nie przenosimy go do OneDrive.** (2026-12-11, właściciel)

**Dlaczego.** Vault czytam na iPhonie, a Obsidian na iOS synchronizuje tylko przez iCloud albo
Obsidian Sync. Migrację rozważymy osobno.

## D3

**Rejestr jak w healed (D40–D43 tam): każda wiadomość z każdego źródła trafia do SQLite i ma dwa
stany, przerobiona i powiedziana. To, co agent zrobił sam, też jest pozycją do powiedzenia. Rdzeń
leży we wspólnej paczce nzyme `@nzyme/assistant` (nazwa robocza), a nie w paczce „ledger”, bo
trafią tam też inne wspólne narzędzia i integracje asystentów.** (2026-12-11, właściciel: wspólna
paczka tak, ale z nazwą mówiącą o asystencie)

**Dlaczego.** Dzisiejszy `ledger.py` rejestruje sprawy, a nie wiadomości, więc pokrycie zależy od
wyszukiwań agenta. Wspólny kod z openspace oznacza, że jedna poprawka trafia do obu asystentów.

**Zastępuje** rejestr spraw `scripts/ledger.py` (`docs/ledger.md`), gdy nowy rejestr zacznie działać.

## D4

**Agent prowadzi Todoist sam: tworzy, edytuje, przenosi, zamyka i otwiera zadania. Zamyka tylko
wtedy, gdy źródło pokazuje, że sprawa jest zrobiona albo nieaktualna, i pisze w komentarzu dlaczego,
ze źródłem. Zadanie, które ponownie otworzyłem, zamykam już tylko ja. Nigdy niczego nie kasuje,
a CLI nie ma komend kasujących.** (2026-12-11, właściciel: „agent tworzy taski, a ja się z tym muszę
bujać”; granice zaakceptowane)

**Dlaczego.** Zadania, które tylko przybywają, przerzucają porządkowanie na mnie. Komentarz ze
źródłem pozwala sprawdzić zamknięcie, a pozycja w rejestrze sprawia, że się o nim dowiem.
W Hermesie nie ma allowlisty komend, więc zakaz kasowania musi wynikać z samej budowy CLI.

**Zastępuje** zasadę z `CLAUDE.md` „nigdy nie ukańczamy zadań”.

## D5

**Model skrzynki z healed (D34/D35 tam): szum wychodzi ze skrzynki od razu, z labelką. Rozmowa z
człowiekiem zostaje, dopóki sam jej nie zarchiwizuję. To, co wymaga działania albo odpowiedzi, jest
zadaniem w Todoist, a nie markerem w Gmailu. Nie ma odkładania maili na datę.** (2026-12-11,
właściciel: triaż ma działać jak w asystencie healed)

**Zmienione przez D22**: maile można odkładać na datę.

**Zastępuje** `Wymaga działania`/`Wymaga odpowiedzi`, statusy `AI/Done`/`AI/Triage` oraz odkładanie
z `due` w rejestrze.

## D6

**Maili, których przebieg nie umiał przypisać, rejestr pilnuje jako sterty triażu. Przerabiamy ją
przy pytaniu „co mam na talerzu”, a nie w osobnej sesji. Moja odpowiedź porządkuje te wątki i
staje się regułą.** (2026-12-11, właściciel)

**Zastępuje** osobny skill `/email-triage` i podwójne potwierdzanie każdej reguły.

## D7

**Sprawy (*matters* z healed, D44 tam) to notatki w vaulcie, jedna na żywy temat: gdzie stoi, zadania
i źródła, dziennik zmian. Każde zdanie wskazuje źródło. Wersja dla jednej osoby, bez akapitów per
partner i bez reguł rozwiązywania konfliktów.** (2026-12-11, propozycja agenta, do potwierdzenia
przy etapie 3)

## D8

**Poczta służbowa (healed.care) jest poza zakresem.** (2026-12-11, właściciel: zajmuje się nią
asystent w openspace)

## D9

**WhatsApp: czytamy wszystkie czaty. Większość to prywatne rozmowy bez zadań, więc wyciągamy z nich
tylko zobowiązania i rzeczy do zapamiętania, a reszta kończy jako „nic do zrobienia”.** (2026-12-11,
właściciel)

**Dlaczego.** Inaczej niż w healed (D17 tam) nie ma tu wspólnego Lineara, do którego mogłoby
wyciec coś prywatnego. Wszystko zostaje u mnie: w Todoist i w vaulcie.

## D10

**Zero spraw firmowych w prywatnym asystencie. Wyjątkiem jest pogranicze, które dotyczy mnie
prywatnie: faktury, które wystawiam firmom, płatności od nich i podobne. Czaty firmowe na WhatsAppie
(Healed Founders Team, grupy Sigmy, dawne grupy HealthLabs) są wykluczone ze źródła. W rozmowach 1:1
ze wspólnikami (Michał Wrodarczyk, Frank Spiegel) agent reaguje na sprawy prywatne, a służbowe
pomija, bo to także znajomi i oba tematy mieszają się w jednej rozmowie.** (2026-12-14, właściciel)

**Dlaczego.** Sprawami firmowymi zajmuje się asystent w openspace. Gdyby czytały je oba, to samo
zobowiązanie trafiłoby i do Lineara, i do Todoista. Rozmów 1:1 nie da się wykluczyć w całości, bo są
w nich też sprawy prywatne, więc granicę wyznacza osąd przy każdej wiadomości, a nie reguła.

**Na razie** źródło WhatsApp nie umie wykluczać czatów (`chats` to `'all'` albo lista do czytania).
Opcja `exclude` jest dodawana w `@nzyme/assistant`. Do tego czasu przebieg oznacza wiadomości z czatów
firmowych jako `nothing --told`.

## D11

**Pierwszy import WhatsAppa (27 650 wiadomości, cała historia z aplikacji na Macu) został uznany za
przejrzany do 2026-11-30, a czaty firmowe w całości (`nothing`, `told`). Agent zaczyna od ostatnich
dwóch tygodni.** (2026-12-14, właściciel: granica 14 dni)

**Dlaczego.** Stare prywatne rozmowy rzadko kryją otwarte zobowiązania, a przerobienie całej historii
zajęłoby wiele przebiegów. Inaczej niż w healed (D28 tam), gdzie pierwszy przebieg czyta całą skrzynkę.

## D12

**Skille w modelu openspace: `catch-up` (przebieg z harmonogramu, bez pytań) i `on-my-plate` (rozmowa)
plus skille narzędziowe `gmail`, `todoist`, `calendar` i `vault`. Zastępują `email-review`,
`email-triage`, `email-analysis`, `daily-briefing`, `do-your-job` i `unsubscribe-review`. Nazwy skilli
są angielskie, treść polska, a foldery vaulta polskie (`Sprawy/`). Labelki Gmaila to tylko polskie
kategorie, bez stanu, priorytetu i markerów. Dziennego dashboardu w `Inbox/` już nie ma. Reguły poczty
leżą w `Asystent/Memory/Poczta.md` (przeniesione ze starego rulebooka). Sprawy (D7) są potwierdzone.**
(2026-12-14, właściciel)

**Dlaczego.** Cele i twarde granice zamiast procedur (D23 w healed). Odpowiedź w rozmowie zastępuje
dashboard, a mechanika narzędzi przechodzi z `CLAUDE.md` do skilli, które ładują się wtedy, gdy są
potrzebne.

## D13

**`catch-up` uruchamia cron Hermesa codziennie o 8:00 z nadrabianiem (`catch-up on`): uruchomienie
przegapione przez uśpionego albo wyłączonego Maca idzie raz po powrocie. Indeks qmd odświeża się co
godzinę (`qmd-refresh`, bez agenta). Vault przeszukujemy przez CLI `qmd`, a nie przez MCP. Zadania żyją
w `hermes/cron.tsv`.** (2026-12-14, właściciel: 8:00; qmd z MCP do CLI, bo MCP kosztuje tokeny)

**Dlaczego.** Cron Hermesa sam nadrabia przegapione uruchomienia, więc odpada dwuwarstwowa konstrukcja
Paseo ze strażnikiem LaunchAgent. Indeks qmd nie był odświeżany od 147 dni (hook Claude Code robił
tylko `embed`, bez `update`).

**Zaległości Gmaila** (921 maili bez `AI/Done` z pierwszego importu) zostają nowe. Przechodzimy przez
nie razem w `on-my-plate`. (2026-12-14, właściciel)

## D14

**Labelka `AI/Skip` (ukryta w Gmailu) oznacza pocztę, której agent nie czyta. Nadają ją filtry Gmaila
razem z kategorią. Źródło Gmaila w rejestrze wpisuje taki mail od razu jako przerobiony i powiedziany,
ze skutkiem `filtered`, także wtedy, gdy labelka trafiła na pozycję już po jej wejściu do rejestru.
Mail zostaje w rejestrze, ale nie trafia do kolejki, do „co mam na talerzu” ani do ponownej oceny
Spraw. `AI/Skip` dostaje tylko poczta, którą zaakceptowałem z nazwy nadawcy albo rodzaju (np.
newsletter, który chcę czytać). Nieznany newsletter nie pasuje do żadnego filtra, więc agent go widzi
i pyta, co z nim zrobić.** (2026-12-14, właściciel: nazwa `AI/Skip`, obok triażu)

**Dlaczego.** Filtry same w sobie oszczędzają skrzynkę, ale nie tokeny: rejestr wciąga każdy mail,
który dotarł, także zarchiwizowany. Gdyby pomijać wszystko, co zostało zarchiwizowane, przepadłby też
mail od człowieka, który zarchiwizowałem z telefonu bez odpowiedzi. Jawna labelka nadawana przez
filtr jest jedynym pewnym sygnałem, że mail jest szumem z mojego wyboru. To wyjątek od D12 (bez
markerów): `AI/Skip` nie mówi, co zrobiono z mailem, tylko że agent ma go nie czytać.

**Filtry Gmaila mogą przenosić pocztę do Kosza**, jeśli tak ustalimy dla danego rodzaju poczty. Każdy
filtr, a Koszowy tym bardziej, agent tworzy tylko po mojej jawnej zgodzie na propozycję, która nazywa
go wprost (kryterium i akcję). Kosz to jedyne „kasowanie”, jakie robią filtry (do odzyskania 30 dni).
Wątki poza filtrami: D21. (2026-12-14, właściciel)

**Jak to jest zbudowane.** Źródło Gmaila w `@nzyme/assistant` bierze hook `skip(mail)` (metadane:
nadawca, adresaci, temat, nazwy labelek, data), a nie nazwę labelki w konfiguracji. Umbra podaje w
`cli/UmbraLedger.ts` funkcję, która sprawdza głównie `AI/Skip`, więc filtry Gmaila pozostają źródłem
prawdy zmienianym bez wdrożenia. Zaległości ocenia ponownie osobna komenda rejestru (`refilter`), a nie
każda synchronizacja. Filtry z Koszem `gmail-cli` przyjmuje domyślnie; spam i przekazywanie są zawsze
odrzucane. (2026-12-14, właściciel: „proste hooki zamiast konfiguracji labelek”, „Kosz by default”)

**Działa od 2026-12-17** (`@nzyme/*` z PR-ami #404 i #405 z `nzyme`): rejestr pomija `AI/Skip`, a
`gmail filters create --add TRASH` tworzy filtr z Koszem.

## D15

**Wracamy do Claude Code w Paseo. Hermes zostaje odstawiony: usługa gatewaya, `tailscale serve` na
9443 i jego cron są zdjęte albo wstrzymane, a konfiguracja zostaje w repo (`hermes/`, `setup-hermes.sh`),
żeby dało się do niego wrócić. Model asystenta (rejestr, `catch-up`, `on-my-plate`, Sprawy, reguły
poczty) zostaje bez zmian, bo nie zależy od środowiska. `catch-up` uruchamia harmonogram Paseo
od poniedziałku do piątku o 8:00 (`/catch-up unattended`) ze strażnikiem LaunchAgent, a przebieg sam odświeża indeks
qmd i kończy się pushem z Paseo oraz Telegramem.** (2026-12-15, właściciel: „nie chce mi się bawić z
Hermesem”; 2026-12-19, właściciel: od poniedziałku do piątku zamiast codziennie)

**Zastępuje** D1 (model w Hermesie) i D13 (cron Hermesa) w części dotyczącej środowiska.

## D16

**Poranny przebieg ma swój przypięty workspace „☕ Poranna odprawa · <dzień> <DD.MM>”, którego Paseo nie
archiwizuje. Przypięty jest zawsze tylko dzisiejszy, bo `scripts/paseo-pin.sh` odpina wczorajszy. Raport
to podsumowanie dnia w sekcjach (do zrobienia, czeka na decyzję, co zrobiłem rano, warto wiedzieć,
problemy) z numeracją ciągłą przez całą odpowiedź. Tak samo numerowana jest każda odpowiedź „co teraz”.
Telegram z przebiegu znika.** (2026-12-15, właściciel)

**Dlaczego.** Raport ma być pierwszym, co Michał widzi rano, i dać się przeczytać bez szukania. Numery
pozwalają odpowiedzieć krótko („co do 2…”). Push z Paseo wystarcza za powiadomienie.

**Uwaga techniczna.** Paseo nie ma komendy przypinania. `scripts/paseo-pin.mjs` wywołuje
`setWorkspacePinned` z klienta demona, a funkcję połączenia wyszukuje w CLI wbudowanym w aplikację. Po
aktualizacji Paseo może przestać działać, a wtedy przebieg zgłasza to w sekcji problemów. Docelowo
warto dodać `paseo workspace pin` do Paseo.

## D17

**Asystent widzi moje prywatne konta bankowe (ING, Revolut) przez Enable Banking w darmowym trybie dla
osób prywatnych: PSD2, tylko odczyt, wyłącznie konta, które sam podłączę. `bun umbra bank sync` zapisuje
salda i transakcje do `~/.umbra/bank.sqlite`. Przebieg synchronizuje raz dziennie, zamyka zadania „zapłać
…” na podstawie przelewu i kategoryzuje wydatki. Przelewy między moimi kontami (ING → Revolut, spłata
karty) mają kategorię `internal` i nie liczą się jako wydatki. Konta firmowe (Erste) zostają poza
zakresem.** (2026-12-15, właściciel: „zróbmy to”)

**Dlaczego.** Żeby sprawdzić, czy coś zapłaciłem albo czy coś wpłynęło, i żeby wydatki były
skategoryzowane bez mojej ręcznej pracy. Enable Banking ma ING, Revoluta, Aliora i Erste w Polsce, a od
2026 jest darmowy dla osób prywatnych przy własnych kontach. GoCardless (dawny Nordigen) nie przyjmuje
nowych klientów od lipca 2025.

**Jak to jest zbudowane.** Kod w `cli/bank/`: klient (JWT RS256 kluczem aplikacji), plik SQLite i
komendy. Id aplikacji to stała w kodzie (nie jest sekretem), a klucz prywatny jest w pęku kluczy (`ENABLE_BANKING_KEY`).
Zgodę w banku zatwierdzam ja (`bank connect` → bank → `bank session`), najwyżej na 180 dni. Przebieg
zakłada zadanie o odnowieniu 14 dni przed końcem. Agent nie ma żadnej komendy, która inicjuje płatność.
Podłączenie: `bank-setup.md`.

**Ograniczenia.** Kantor Aliora to dziś osobny serwis, więc jest poza API. Alior przenosi go do Alior
Online 7.02.2027 i wtedy spróbujemy. Karty kredytowej Revoluta nie ma w API (zgoda dała tylko konta PLN
i EUR), więc czytamy ją z miesięcznego wyciągu PDF z maila (`bank import`, konto `revolut-credit`).
Parser sprawdza każdą pozycję z saldem i sumy z podsumowaniem wyciągu. Zakupy kartą widać więc z
opóźnieniem do miesiąca. Dane finansowe nigdy nie idą na Telegram ani do publikacji.


## D18

**Kalendarz prowadzi asystent sam: tworzy, zmienia i kasuje wydarzenia bez pytania, gdy źródło to
uzasadnia (przesunięta wizyta to zmiana, a nie drugie wydarzenie obok, odwołana to skasowanie), i mówi,
co zrobił. Każdy zapis trafia do dziennika `~/.umbra/calendar-journal.jsonl` z całym wydarzeniem przed i
po, żeby kolejny agent mógł znaleźć, co zostało zmienione albo skasowane, i to przywrócić. Kalendarz
idzie przez CLI `bun umbra calendar` (`@nzyme/gcal-cli`), a serwer MCP w Dockerze (`umbra-calendar`)
znika.** (2026-12-15, właściciel: „to jest celowe, to jest okej”, „wszystko automatycznie, tylko zróbmy
log wszystkich tych akcji”)

**Zastępuje** zasadę „kalendarz: tylko tworzysz”.

**Dlaczego.** Przy samym tworzeniu przesunięty termin zostawiał w kalendarzu stare wydarzenie obok
nowego. Dziennik zastępuje zakaz: zmianę da się cofnąć, a CLI nie wnosi do sesji schematów narzędzi.

**Granice.** CLI rusza tylko wydarzenia, których organizatorem jest konto albo jego kalendarz (cudze
zaproszenia odrzuca), i nie dotyka kalendarzy ani udostępniania. Gości asystent nie zaprasza bez prośby,
bo Google wysyła im maile od razu. Konto healed.care czyta tylko zajętość (D10).

## D19

**Wszystkie transakcje z prywatnych kont trafiają do jednej listy z kategoriami, a ja się kategoriami nie
zajmuję. `bank sync` to cały ingest: konta z API, wyciągi karty kredytowej Revoluta, które sync sam
bierze z Gmaila (bez polegania na tym, że agent przeczyta mail), przesunięcia między kontami i reguły
kategoryzacji. Kategorie dobiera agent. Kontrahent, który wraca, dostaje regułę (regex na kontrahenta i
opis, wygrywa najdłuższe dopasowanie), a pojedynczy przypadek ręczną kategorię. Widok dla mnie to
`Finanse/` w vaulcie (`Finanse.md`, `Wydatki/RRRR-MM.md`, `Wydatki.csv`), generowany z bazy przez
`bank export`.** (2026-12-16, właściciel: „żeby nam te wszystkie wydatki wpadały do jednej wielkiej
listy”, „nie chce mi się samemu wymyślać” kategorii)

**Dlaczego.** Baza zostaje źródłem prawdy (reguły, kto nadał kategorię, surowe dane z banku), a pliki w
vaulcie da się czytać na telefonie i przetwarzać dalej. Reguły trzymamy w bazie, a nie w notatce, bo
działają deterministycznie przy każdym syncu, także bez agenta. Przelewy do XTB oraz między mną a
ThinkDeep są w liście, ale nie liczą się do wydatków: inaczej miesiąc z wpłatą do brokera wyglądałby
na miesiąc ogromnych wydatków.

## D20

**Raport z przebiegu i „co mam na talerzu” nie wypisują kalendarza. Wydarzenie pojawia się tylko wtedy,
gdy asystent mówi o nim coś nowego: sam je dodał, zmienił albo skasował, albo źródło mówi co innego niż
kalendarz. O plan dnia pytam sam.** (2026-12-17, właściciel: „nie potrzebuję mieć zestawienia rzeczy,
które mam w kalendarzu i o których wiem”)

**Zastępuje** sekcję „Dziś” w raporcie (D16).

**Dlaczego.** Raport ma mówić to, czego nie wiem. Przepisany kalendarz zajmuje miejsce na górze i
odsuwa to, co wymaga decyzji.

## D21

**Asystent może przenosić wątki Gmaila do Kosza, gdy o to poproszę albo gdy obejmuje je moja reguła
„Kosz” w `Poczta.md`. Nie robi tego z własnego osądu. Spam nadal jest zablokowany.** (2026-12-17,
właściciel: „wyłączmy ten zakaz przenoszenia wątków do kosza przez asystenta”, Kosz ma 30 dni retencji)

**Zastępuje** zdanie z D14, że poza filtrami agent niczego nie przenosi do Kosza. Z
`.claude/settings.json` znikają blokady `thread label … TRASH`, a blokady spamu zostają.

**Dlaczego.** Filtr działa tylko na nową pocztę, więc stare maile tego samego rodzaju musiałem wyrzucać
ręcznie. Kosz trzyma pocztę 30 dni, a `--remove TRASH` ją przywraca.

## D22

**Pozycję rejestru można odłożyć na dzień (`ledger defer`). Etykieta w Gmailu mówi, co wtedy zrobi skrypt
bez agenta: `Auto/Kosz` wyrzuca wątek, `Auto/Archiwizacja` wyjmuje go ze skrzynki. Skrypt (`ledger expire`)
działa na początku przebiegu, zanim agent spojrzy na kolejkę. Przedawniona pozycja bez etykiety wraca do
kolejki i agent przegląda ją jeszcze raz.** (2026-12-21, właściciel: odkładanie w rejestrze jako pamięć
agenta, „tą logikę już robi skrypt po stronie naszego CLI”)

**Zastępuje** zdanie „Nie ma odkładania maili na datę” z D5. Poczta z terminem ważności (alerty, zaproszenia,
koncerty) zostaje do niego w skrzynce, według reguł z `Poczta.md`. D21 obowiązuje dalej: `Auto/Kosz` dostaje
tylko poczta objęta regułą „Kosz”.

**Zmienione przez D23**: akcje są w rejestrze, a w Gmailu jest jedna etykieta `Auto`.

**Dlaczego.** Agent czyta taki mail raz, gdy go odkłada. Późniejsze sprzątanie to porównanie daty i etykiety,
więc nie zużywa tokenów. Etykietę widać w Gmailu: zdjęcie jej oddaje mail agentowi.

**Bezpieczniki.** Do agenta, zamiast do Kosza albo archiwum, wraca też wątek z gwiazdką, z nowszą wiadomością
albo z obiema etykietami. Terminy i komendy daje paczka `@nzyme/assistant` (tabela `deferrals` w rejestrze),
a etykiety i ruszanie poczty są w `cli/ledger/GmailDeferralHandler.ts`. `ledger expire --dry-run --on <dzień>` pokazuje, co by się stało.

## D23

**Odłożona pozycja ma w rejestrze listę akcji, które skrypt wykona w jej dniu: `ledger defer 12 --days 7
--then label:<labelka> --then archive`. Dla poczty są to `label:<labelka>`, `unlabel:<labelka>`, `archive`,
`trash` i `read`, zawsze na całym wątku. W Gmailu odłożony wątek z akcjami ma jedną etykietę `Auto`, która
tylko pokazuje, że coś jest zaplanowane.** (2026-12-21, właściciel zatwierdził projekt: „Zrób to wszystko
samodzielnie”)

**Zastępuje** etykiety `Auto/Kosz` i `Auto/Archiwizacja` z D22. Reszta D22 obowiązuje dalej, a `trash`
nadal dostaje tylko poczta objęta regułą „Kosz” (D21).

**Dlaczego.** Etykieta na każdą akcję mieściła tylko jedną akcję naraz, a nowa akcja wymagała nowej etykiety
i kodu w umbrze. Lista w rejestrze pozwala je łączyć.

**Bezpieczniki.** Zdjęcie etykiety `Auto` oddaje mail agentowi, także gdy inny mail z tego wątku dostanie
później własny plan. Do agenta wraca też wątek z gwiazdką albo z nowszą wiadomością. Mail, który sam trafił
do Kosza, to `gone`. Przypadku „obie etykiety” już nie ma. `label:` nie dodaje Kosza ani spamu: taka lista
kończy się jako `FAILED`, a mail zostaje odłożony.

Kod jest w `@nzyme/assistant` (`defineGmailDeferralHandler`), a nie w `cli/ledger/`. Umbra tylko podaje mu
konto w `cli/umbra.ts`.

## D24

**Portfel XTB odtwarzamy z zestawień PDF przychodzących mailem, a notowania bierzemy z Yahoo Finance
(`bun umbra invest`). Wszystko jest tylko do odczytu.** (2026-12-30, właściciel: „tak” na budowę)

**Dlaczego.** XTB wyłączyło API w marcu 2025. Logowanie do platformy automatem oznaczałoby trzymanie hasła do
rachunku, z którego da się handlować. Hasło do PDF-ów otwiera tylko dokumenty.

**Bezpieczniki.** Liczba odczytanych wierszy musi się zgadzać z nagłówkiem tabeli, a kwartał z poprzednim kwartałem
i zleceniami pomiędzy (`GAP`). Dane są w `~/.umbra/invest.sqlite`, poza publicznym repo.

## D25

**Agent steruje Spotify i prowadzi własne playlisty. Utwory usuwa sam tylko z playlist, które utworzył, a z
playlist właściciela wyłącznie na prośbę. Całych playlist i polubień nie usuwa.** (2027-01-01, właściciel
przyjął propozycję)

**Dlaczego.** Playlistę trzeba móc poprawiać, a nie tylko dokładać do niej. CLI nie ma cofania, więc
playlisty właściciela zostają pod ochroną.

**Bezpieczniki.** `playlist create` kończy opis tekstem „Playlista od asystenta” (`playlistMark` w
`cli/umbra.ts`). Bez niego `playlist remove` odmawia, chyba że dostanie `--any-playlist`. Gdy właściciel skasuje
ten tekst z opisu, playlista liczy się jako jego. Komend usuwających playlistę albo polubienie paczka
`@nzyme/spotify-cli` nie ma.

## D26

**Muzykę odkrywamy przez publiczne API Deezera (`bun umbra deezer`), a nie przez Last.fm.** (2027-01-02,
właściciel: „tak”)

**Dlaczego.** Od 1 grudnia 2026 nowy klucz Last.fm i odczyt danych wymagają płatnego Pro. Spotify nie daje prywatnym
aplikacjom podobnych artystów ani rekomendacji. Deezer daje je bez konta i klucza.

**Czego brakuje.** Utworów podobnych do konkretnego utworu i rankingów według tagów.
