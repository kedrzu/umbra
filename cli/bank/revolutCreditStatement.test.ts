import { expect, test } from 'bun:test';

import { parseRevolutCreditStatement, toTransactions } from './revolutCreditStatement.js';

/** A made-up statement in the layout `pdftotext -layout` gives Revolut's (no real data: the repo is public). */
function statement(rows: string, totals = ['100,00 PLN', '0,00 PLN', '0,00 PLN', '50,00 PLN']) {
    const pad = (text: string, width: number) => text.padEnd(width);
    return `
                                                                                            Wyciąg z karty kredytowej
Transakcje na koncie od 1 listopada 2026 do 30 listopada 2026
Date                       Description                                                                             Money out                     Money in                                 Balance
${rows}
© 2026 Revolut Bank UAB                                                                                                                                            Strona 1 z 2
Rodzaje transakcji
${pad('Płatności kartą', 35)}${pad('Wypłaty z bankomatów', 46)}${pad('Zrealizowane przelewy', 48)}Spłaty i inne uznania
${pad(totals[0] ?? '', 35)}${pad(totals[1] ?? '', 46)}${pad(totals[2] ?? '', 48)}${totals[3]}
`;
}

const ROWS = `1 lis 2026                 Sklep                                                                                   60,00 PLN                                                      -1 060,00 PLN
                           Do: Sklep Spozywczy, Warszawa
                           Karta: 400000******0001
2 lis 2026                 To PLN                                                                                                                50,00 PLN                        -1 010,00 PLN
3 lis 2026                 Chrome                                                                                  40,00 PLN                                                      -1 050,00 PLN
                           Opłata: 0,40 PLN                                                                        39,60 PLN
                           Kurs Revolut: 1,00 PLN = 0,25$ (kurs ECB*: 1,00 PLN = 0,25$)                            10,00$
                           Do: Google *chrome, CA
                           Karta: 400000******0001
4 lis 2026                 Sklep                                                                                                                 20,00 PLN                        -1 030,00 PLN
                           Od: Sklep Spozywczy, Warszawa
                           Karta: 400000******0001
5 lis 2026                 Wypłata cashbacku za płatność kartą kredytową                                                                         1,00 PLN                         -1 029,00 PLN`;

test('reads purchases, a repayment, a refund and a cashback, signed by the running balance', () => {
    const parsed = parseRevolutCreditStatement(statement(ROWS));

    expect(parsed.from).toBe('2026-11-01');
    expect(parsed.to).toBe('2026-11-30');
    expect(parsed.transactions.map(row => [row.date, row.kind, row.amount, row.merchant ?? null])).toEqual([
        ['2026-11-01', 'payment', -60, 'Sklep Spozywczy, Warszawa'],
        ['2026-11-02', 'repayment', 50, null],
        ['2026-11-03', 'payment', -40, 'Google *chrome, CA'],
        ['2026-11-04', 'refund', 20, 'Sklep Spozywczy, Warszawa'],
        ['2026-11-05', 'cashback', 1, null],
    ]);
    expect(parsed.transactions[2]?.details).toContain('Kurs Revolut: 1,00 PLN = 0,25$ (kurs ECB*: 1,00 PLN = 0,25$)  10,00$');

    const transactions = toTransactions(parsed);
    expect(transactions.map(row => [row.entry_reference, row.credit_debit_indicator, row.bank_transaction_code?.code])).toEqual([
        ['statement:2026-11-30:001', 'DBIT', 'CARD_PAYMENT'],
        ['statement:2026-11-30:002', 'CRDT', 'TRANSFER'],
        ['statement:2026-11-30:003', 'DBIT', 'CARD_PAYMENT'],
        ['statement:2026-11-30:004', 'CRDT', 'CARD_REFUND'],
        ['statement:2026-11-30:005', 'CRDT', 'CASHBACK'],
    ]);
    expect(transactions[1]?.creditor ?? transactions[1]?.debtor).toBeNull();
});

test('a row that was not read breaks the running balance', () => {
    const missing = ROWS.split('\n')
        .filter(line => !line.startsWith('2 lis'))
        .join('\n');
    expect(() => parseRevolutCreditStatement(statement(missing))).toThrow('does not move the balance');
});

test('rows that do not add up to the totals are refused', () => {
    expect(() => parseRevolutCreditStatement(statement(ROWS, ['999,00 PLN', '0,00 PLN', '0,00 PLN', '50,00 PLN']))).toThrow(
        "do not match the statement's totals",
    );
});

test('a PDF that is not a credit card statement is refused', () => {
    expect(() => parseRevolutCreditStatement('Faktura VAT 1/2026')).toThrow('Not a Revolut credit card statement');
});
