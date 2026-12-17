# Bank: podłączenie (robi Michał)

Raz na start, potem tylko odnawianie zgody co ~180 dni (kroki 4–5). Decyzja: D17.

1. **Konto w Enable Banking**: <https://enablebanking.com/sign-in/>, logowanie linkiem z maila.
2. **Aplikacja** (Control Panel → API applications → Add a new application):
   - Environment: **Production**.
   - Name: np. `Moje finanse` (bank pokaże tę nazwę przy zgodzie).
   - Redirect URLs: `https://localhost:8765/bank`. Jeśli panel go nie przyjmie, wpisz inny swój adres
     i dopisz go do `.env` jako `UMBRA_BANK_REDIRECT_URL=…`.
   - Klucz: domyślnie „generate in the browser”. Przeglądarka zapisze `<id-aplikacji>.pem` do Pobranych.
3. **Klucz do pęku kluczy** (w terminalu, z roota repo). Id aplikacji to stała `ENABLE_BANKING_APP_ID`
   w `cli/bank/EnableBanking.ts`: przy nowej aplikacji zmień ją tam.
   ```bash
   bun umbra secrets set ENABLE_BANKING_KEY < ~/Downloads/<id-aplikacji>.pem
   ```
   Potem usuń `.pem` z Pobranych.
4. **Aktywacja przez podłączenie własnych kont**: w panelu przy aplikacji „Activate by linking accounts”.
   Podłącz **każde** konto, które asystent ma widzieć: ING (osobiste) i Revolut (konto PLN, inne
   waluty, jeśli ich używasz, i karta kredytowa, jeśli bank ją pokaże). API zwraca tylko podłączone konta.
5. **Zgoda dla asystenta**, osobno dla każdego banku (to inna zgoda niż ta z panelu):
   ```bash
   bun umbra bank connect "ING Bank Śląski"     # wypisze adres: otwórz, zatwierdź w banku
   bun umbra bank session "<adres z paska przeglądarki>"
   bun umbra bank connect "Revolut"
   bun umbra bank session "<adres>"
   bun umbra bank sync
   ```
   Albo daj mi znać w rozmowie, a ja odpalę `connect` i `session`, a Ty tylko zatwierdzasz w banku i
   wklejasz adres.

Dokładne nazwy banków: `bun umbra bank banks ING`. Stan: `bun umbra bank accounts`.
