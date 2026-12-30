import { beforeEach, expect, test } from 'bun:test';

import type { InvestStore } from './InvestStore.js';
import { openInvestStore } from './InvestStore.js';
import { belowHigh, changeSince, fetchQuote, toPln, toYahooSymbol } from './quotes.js';
import { parseXtbStatement } from './xtbStatement.js';

// Made-up account and amounts in the layout `pdftotext -layout` gives.
const quarterly = (to: string, whole: string, fraction: string) => `Kwartalne zestawienie aktywów i środków pieniężnych
Okres od 01.01.2026 do ${to}

Imię i nazwisko      Nr konta     Waluta rachunku     Saldo      Wartość konta     Depozyt zabezpieczający    Wolne środki
Jan Kowalski         1234567      PLN                 1 000,50   21 000,75         0,00                       1 000,50

Instrumenty OMI (1)
Stan na koniec dnia ${to}

Nr    Symbol     Nazwa instrumentu           ISIN             Klasa aktywów    Wartość rynkowa    Wolumen

1     ABCD.DE    Fundusz, UCITS, ACC, EUR    IE00TEST0001     ETFs             1200.00 EUR        ${whole}

      XTB S.A. z siedzibą w Warszawie    1/3
\fPrawa ułamkowe (1)

1     ABCD.DE    Fundusz, UCITS, ACC, EUR    IE00TEST0001     Prawa ułamkowe dot. ETF    50.00 EUR    ${fraction}

\fBrak innych aktywów
`;

const daily = (day: string, side: string, whole: string, fraction: string) => `Potwierdzenie zleceń wykonanych w dniu ${day}
Imię i nazwisko    Konto      Waluta rachunku    Saldo     Wartość konta    Wartość OMI    Depozyt    Wolne środki
Jan Kowalski       1234567    PLN                90,00     30 000,00        29 910,00      0,00       90,00

Wykonane zlecenia ${side} OMI (1)

1     111222333    ABCD.DE    Fundusz, UCITS,    XETA    ${whole} ${day}    rynkowe    100,50000    3 340,00000    ETFs    EUR    4.3364    -75,32    0,00    -75,32
                              ACC, EUR                             07:36:23

\fWykonane zlecenia ${side} Praw Ułamkowych (1)

1     111222333    ABCD.DE    Fundusz, UCITS,    XTB     ${fraction} ${day}    rynkowe    100,50000    19,45836    Prawa ułamkowe    EUR    4.3364    -0,44    0,00    -0,44
                              ACC, EUR                             07:30:01    dot. ETF
`;

let store: InvestStore;
beforeEach(() => {
    store = openInvestStore(':memory:');
});

test('reads a quarterly statement', () => {
    expect(parseXtbStatement(quarterly('31.03.2026', '1 012,00000', '0,25000'))).toEqual({
        kind: 'quarterly',
        account: '1234567',
        date: '2026-03-31',
        currency: 'PLN',
        cash: 1000.5,
        value: 21000.75,
        holdings: [
            { symbol: 'ABCD.DE', name: 'Fundusz, UCITS, ACC, EUR', isin: 'IE00TEST0001', units: 1012 },
            { symbol: 'ABCD.DE', name: 'Fundusz, UCITS, ACC, EUR', isin: 'IE00TEST0001', units: 0.25 },
        ],
        orders: [],
    });
});

test('reads bought and sold orders, whole and fractional', () => {
    const bought = parseXtbStatement(daily('07.04.2026', 'kupna', '16,0000', '0,5015'));
    expect(bought.orders).toEqual([
        {
            number: '111222333',
            fractional: false,
            symbol: 'ABCD.DE',
            date: '2026-04-07',
            units: 16,
            price: 100.5,
            currency: 'EUR',
            cost: 75.32,
        },
        {
            number: '111222333',
            fractional: true,
            symbol: 'ABCD.DE',
            date: '2026-04-07',
            units: 0.5015,
            price: 100.5,
            currency: 'EUR',
            cost: 0.44,
        },
    ]);
    const sold = parseXtbStatement(daily('07.04.2026', 'sprzedaży', '16,0000', '0,5015'));
    expect(sold.orders.map(order => order.units)).toEqual([-16, -0.5015]);
});

test('fails when a table has fewer readable rows than announced', () => {
    const text = quarterly('31.03.2026', '12,00000', '0,25000');
    expect(() => parseXtbStatement(text.replace('OMI (1)', 'OMI (2)'))).toThrow('Read 2 rows');
    expect(() => parseXtbStatement('something else')).toThrow('Not a quarterly');
});

test('the portfolio is the last quarter plus the orders after it, each once', () => {
    store.storeStatement('q1', parseXtbStatement(quarterly('31.03.2026', '12,00000', '0,25000')));
    const order = parseXtbStatement(daily('07.04.2026', 'kupna', '16,0000', '0,5015'));
    store.storeStatement('d1', order);
    store.storeStatement('d1-again', order);
    store.setLabel('1234567', 'IKE');

    const [account] = store.listAccounts();
    expect(account).toMatchObject({ label: 'IKE', cash: 90, cashDate: '2026-04-07', holdingsDate: '2026-03-31' });
    expect(account!.units.get('ABCD.DE')).toBeCloseTo(28.7515, 4);
});

test('reports a quarter that does not follow from the orders', () => {
    store.storeStatement('q1', parseXtbStatement(quarterly('31.03.2026', '12,00000', '0,25000')));
    store.storeStatement('d1', parseXtbStatement(daily('07.04.2026', 'kupna', '16,0000', '0,5015')));
    store.storeStatement('q2', parseXtbStatement(quarterly('30.06.2026', '28,00000', '0,75150')));
    expect(store.findGaps()).toEqual([]);
    store.storeStatement('q3', parseXtbStatement(quarterly('30.09.2026', '30,00000', '0,75150')));
    expect(store.findGaps()).toHaveLength(1);
});

test('maps XTB symbols to Yahoo', () => {
    expect(['CSPX.UK', 'CDR.PL', 'AAPL.US', 'SXR8.DE', 'BRK.B.US', 'EURPLN=X'].map(toYahooSymbol)).toEqual([
        'CSPX.L',
        'CDR.WA',
        'AAPL',
        'SXR8.DE',
        'BRK.B',
        'EURPLN=X',
    ]);
});

test('reads a quote in pence as pounds and skips days without a close', async () => {
    const body = JSON.stringify({
        chart: {
            result: [
                {
                    meta: { currency: 'GBp', regularMarketPrice: 250, longName: 'Fund' },
                    timestamp: [1767000000, 1767086400, 1767172800],
                    indicators: { quote: [{}], adjclose: [{ adjclose: [200, null, 250] }] },
                },
            ],
            error: null,
        },
    });
    const quote = await fetchQuote(async () => ({ status: 200, body }), 'ABCD.UK');
    expect(quote).toMatchObject({ currency: 'GBP', price: 2.5 });
    expect(quote.history.map(row => row.close)).toEqual([2, 2.5]);
});

test('says why a symbol has no quote', async () => {
    const body = JSON.stringify({ chart: { result: null, error: { description: 'No data found' } } });
    expect(fetchQuote(async () => ({ status: 404, body }), 'NOPE.DE')).rejects.toThrow('NOPE.DE: No data found');
    expect(fetchQuote(async () => ({ status: 429, body: 'slow down' }), 'A.DE')).rejects.toThrow('A.DE: HTTP 429');
});

test('returns, also in zloty at the rate of the day', () => {
    const history = [
        { date: '2026-01-01', close: 100 },
        { date: '2026-01-02', close: 200 },
        { date: '2026-01-05', close: 150 },
    ];
    expect(changeSince(history, '2026-01-01')).toBeCloseTo(50);
    expect(changeSince(history, '2025-12-31')).toBeNull();
    expect(belowHigh(history)).toBeCloseTo(-25);
    const rates = [
        { date: '2026-01-01', close: 4 },
        { date: '2026-01-04', close: 2 },
    ];
    expect(toPln(history, rates).map(row => row.close)).toEqual([400, 800, 300]);
});
