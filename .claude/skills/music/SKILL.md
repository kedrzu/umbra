---
name: music
description: Muzyka Michała przez `bun umbra spotify …` i `bun umbra deezer …`: układanie i poprawianie playlist, odkrywanie nowych artystów według jego gustu, sterowanie odtwarzaniem na Macu i głośnikach. Użyj, gdy mówi „zrób mi playlistę”, „znajdź coś w stylu…”, „czego mogę posłuchać”, „puść…”, „zatrzymaj”, „ciszej”, „puść to w kuchni”, „co to za utwór”, „polub to”, „co mam na playliście”, albo pyta o koncerty artysty.
---

# Muzyka

Spotify zna gust i gra, a Deezer podpowiada podobnych (bez konta i klucza, D26). Opcje i kolumny pokazuje
`--help` przy komendzie. W sandboxie podaj `allowed_domains`: `api.spotify.com`, `accounts.spotify.com`, `api.deezer.com`.

Logowanie robi Michał: `bun umbra spotify auth` (ważne 6 miesięcy, datę pokazuje `spotify me`).

## Projekt: wyprawy muzyczne

Eksploracje zapisujesz w `obsidian/Projekty/Odkrywanie Muzyki/`. Zacznij od `Odkrywanie Muzyki.md`: są tam wyprawy, dziennik
odkryć i pomysły na następne. Każdy temat ma własną notatkę. Wzorem jest `Sing Street i lata 80.md`.

- **Cel to cali artyści i albumy.** Playlista-mapa (30–40 typowych utworów, rozdziałami) służy tylko do wyboru. Do każdej
  wyprawy dodaj listę około 10 albumów z linkiem, rokiem i powodem, a przy wydaniach z dodatkami napisz, które utwory
  to właściwa płyta. Na mapie mogą być znani artyści, na liście albumów daj pierwszeństwo nowym.
- **Fakty o muzyce** (kto się na kim wzorował, daty, sceny) sprawdzasz w sieci i dajesz link. Swoją ocenę oznaczasz.
- **Wrażenia z rozmowy** („Siouxsie super, Bauhaus nie”) zapisujesz od razu w dzienniku odkryć i w notatce wyprawy, a
  kolejne propozycje opierasz na nich. Artysta, który się spodobał, dostaje kolejność płyt i własną playlistę.
- Wersję utworu bierz z oryginalnego albumu, nie z koncertu, remiksu ani składanki: `spotify get /search` pokazuje album i rok.

## Playlista z nową muzyką

1. **Punkt wyjścia.** Artysta, nastrój albo okazja z prośby. Gdy go nie ma, weź `spotify top artists --range short`
   i `recent`. Nie dopytuj o to, co widać w danych.
2. **Co już zna.** `scripts/known-artists.sh` wypisuje artystów słuchanych, obserwowanych i z zapisanych utworów.
   Pomijasz ich, chyba że prosi o znane rzeczy. Porównuj bez wielkości liter i akcentów.
3. **Kandydaci.** `deezer similar-artists` dla 2–4 artystów wyjściowych. Kto wraca przy kilku, pasuje najlepiej.
   Mała liczba fanów to mniej znany artysta. Potem `deezer artist-top` po 1–2 utwory. `deezer radio` daje gotową
   mieszankę, ale ze znanymi artystami.
4. **Odszukanie w Spotify.** `spotify search 'artist:"…" track:"…"' --type track --limit 3`. Bierz wynik tylko wtedy, gdy
   zgadza się artysta i tytuł: Spotify przy braku trafienia zwraca coś innego.
5. **Zapis.** `playlist create "<nazwa>" --description "<skąd pomysł>"`, potem `playlist add` (do 100 naraz).
   Domyślnie około 20 utworów, najwyżej 2 na artystę, ułożone tak, żeby dało się słuchać po kolei.
6. **Odpowiedź.** Link `https://open.spotify.com/playlist/<id>`, 3–5 artystów wartych uwagi z jednym zdaniem, do czego są
   podobni, i czego nie znalazłeś.

Poprawki („za smutne”, „więcej takich jak 3”) robisz w tej samej playliście, nie w nowej. Trwałą opinię o muzyce
zapisz w `obsidian/Asystent/Memory/Preferences.md`.

## Playlisty: co wolno (D25)

- **Utworzone przez Ciebie**: `add`, `edit`, `move` i `remove` bez pytania. CLI poznaje je po tekście „Playlista od
  asystenta” na końcu opisu.
- **Playlisty Michała**: zmieniasz tylko na jego prośbę. `remove` wymaga wtedy `--any-playlist`. Przed usunięciem
  wypisz `playlist items`, żeby dało się to odtworzyć, bo cofania nie ma.
- Całych playlist i polubień CLI nie usuwa. Michał robi to w aplikacji.
- **Nowa playlista jest widoczna na profilu**, choć CLI prosi o prywatną: Spotify przyjmuje `public: false` i je
  ignoruje (sprawdzone 2027-01-02, także `edit --no-public`). Nie obiecuj prywatności. Ukryć ją można tylko w aplikacji.
  Do nazwy i opisu nie wpisuj niczego osobistego.
- `playlist remove` usuwa każde wystąpienie utworu, a `playlist move` liczy pozycje od 1.

## Odtwarzanie

- **Nie włączaj, nie zatrzymuj i nie zmieniaj głośności bez prośby**: ktoś może właśnie słuchać. Po ułożeniu playlisty
  zaproponuj jej puszczenie. `queue add` nie przerywa tego, co gra, a `play` tak.
- `--device` bierze nazwę, jej fragment albo id z `devices`. Uśpionego głośnika tam nie ma: trzeba go obudzić
  albo raz wybrać w aplikacji. Głośnik, który zamiast nazwy ma długie id, wskazuj tym id.
- „Polub to”: id z `now-playing`, potem `save`.

## Czego nie ma

Spotify nie daje takim aplikacjom rekomendacji, podobnych artystów, gatunków ani tempa i nastroju utworu. Nastrój
oceniasz z wiedzy o artyście, więc mów wtedy, że to Twoja ocena. Koncerty: `bun umbra ticketmaster` (gdy jest klucz),
a polskie kluby przeglądarką.
