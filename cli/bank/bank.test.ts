import { createVerify, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { accountAlias, openBankStore } from './BankStore.js';
import type { BankStore } from './BankStore.js';
import type { EnableBankingClient, Transaction } from './EnableBanking.js';
import { createEnableBankingClient, EnableBankingError, signEnableBankingToken } from './EnableBanking.js';
import { exportFinance } from './exportFinance.js';
import { missingStatement } from './importRevolutStatements.js';
import { syncBank } from './syncBank.js';

const NOW = new Date('2026-12-15T08:00:00Z');
const ING_IBAN = 'PL61109010140000071219812874';
const REVOLUT_IBAN = 'LT123250012345678901';

let dir: string;
let store: BankStore;
beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'umbra-bank-'));
    store = openBankStore(join(dir, 'bank.sqlite'));
});
afterEach(() => {
    store.db.close();
    rmSync(dir, { recursive: true, force: true });
});

function tx(overrides: Partial<Transaction>): Transaction {
    return {
        entry_reference: 'r1',
        transaction_amount: { amount: '10.00', currency: 'PLN' },
        credit_debit_indicator: 'DBIT',
        status: 'BOOK',
        booking_date: '2026-12-10',
        creditor: { name: 'Biedronka' },
        remittance_information: ['Zakup kartą'],
        ...overrides,
    };
}

function connect(validUntil = '2027-06-01T00:00:00Z') {
    store.addSession(
        {
            session_id: 's-ing',
            aspsp: { name: 'ING Bank Śląski', country: 'PL' },
            access: { valid_until: validUntil },
            accounts: [
                {
                    uid: 'u-ing',
                    identification_hash: 'h-ing',
                    account_id: { iban: ING_IBAN },
                    currency: 'PLN',
                    name: 'Konto Direct',
                },
            ],
        },
        NOW,
    );
    store.addSession(
        {
            session_id: 's-rev',
            aspsp: { name: 'Revolut', country: 'PL' },
            access: { valid_until: validUntil },
            accounts: [{ uid: 'u-rev', identification_hash: 'h-rev', account_id: { iban: REVOLUT_IBAN }, currency: 'PLN' }],
        },
        NOW,
    );
}

/** A fake API: transactions per account uid, recording the queries it was asked. */
function fakeClient(pages: Record<string, Transaction[]>, calls: string[] = []): EnableBankingClient {
    return {
        get<T>(path: string, query?: Record<string, string | undefined>) {
            calls.push(`${path} ${JSON.stringify(query ?? {})}`);
            const uid = path.split('/')[2] ?? '';
            if (path.endsWith('/balances')) {
                return Promise.resolve({
                    balances: [
                        { balance_type: 'CLAV', balance_amount: { amount: '99.00', currency: 'PLN' } },
                        { balance_type: 'CLBD', balance_amount: { amount: '100.50', currency: 'PLN' } },
                    ],
                } as T);
            }
            return Promise.resolve({ transactions: pages[uid] ?? [], continuation_key: null } as T);
        },
        post: () => Promise.reject(new Error('not used')),
    };
}

test('the token is a JWT signed with the application key, kid its id', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const token = signEnableBankingToken('app-1', pem, NOW);
    const [header, body, signature] = token.split('.');

    expect(JSON.parse(Buffer.from(header ?? '', 'base64url').toString())).toEqual({
        typ: 'JWT',
        alg: 'RS256',
        kid: 'app-1',
    });
    const claims = JSON.parse(Buffer.from(body ?? '', 'base64url').toString());
    expect(claims).toMatchObject({ iss: 'enablebanking.com', aud: 'api.enablebanking.com' });
    expect(claims.exp - claims.iat).toBe(3600);
    const valid = createVerify('RSA-SHA256')
        .update(`${header}.${body}`)
        .verify(publicKey, Buffer.from(signature ?? '', 'base64url'));
    expect(valid).toBe(true);
});

test('an API error carries its code and message', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const client = createEnableBankingClient({
        appId: 'app-1',
        privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        fetch: (() =>
            Promise.resolve(
                new Response(JSON.stringify({ code: 401, error: 'EXPIRED_SESSION', message: 'Session expired' }), {
                    status: 401,
                }),
            )) as unknown as typeof fetch,
    });

    const error = await client.get('/accounts/x/balances').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(EnableBankingError);
    expect((error as Error).message).toContain('EXPIRED_SESSION: Session expired');
});

test('aliases name the bank, currency and last digits', () => {
    expect(accountAlias('ING Bank Śląski', { uid: 'u', identification_hash: 'h', account_id: { iban: ING_IBAN }, currency: 'PLN' })).toBe(
        'ing-pln-2874',
    );
    expect(accountAlias('Revolut', { uid: 'abcd-9f3e', identification_hash: 'h', currency: 'EUR' })).toBe('revolut-eur-9f3e');
});

test('a sync stores signed amounts, the booked balance, and marks own transfers internal', async () => {
    connect();
    const calls: string[] = [];
    const lines = await syncBank(
        fakeClient(
            {
                'u-ing': [
                    tx({}),
                    tx({
                        entry_reference: 'r2',
                        transaction_amount: { amount: '500.00', currency: 'PLN' },
                        creditor: { name: 'Michał K' },
                        creditor_account: { iban: REVOLUT_IBAN },
                    }),
                    tx({ entry_reference: 'r3', credit_debit_indicator: 'CRDT', creditor: null, debtor: { name: 'Firma' } }),
                ],
            },
            calls,
        ),
        store,
        NOW,
    );

    expect(lines.filter(line => line.error)).toEqual([]);
    expect(calls).toContain('/accounts/u-ing/transactions {"strategy":"longest"}');
    const rows = store.listTransactions({});
    expect(rows.map(row => [row.amount, row.counterparty, row.category])).toEqual([
        [10, 'Firma', null],
        [-500, 'Michał K', 'internal'],
        [-10, 'Biedronka', null],
    ]);
    expect(store.listAccounts().find(row => row.alias === 'ing-pln-2874')?.balance).toBe(100.5);
});

test('the next sync reads from before the newest booking, keeps categories and replaces pending', async () => {
    connect();
    await syncBank(
        fakeClient({ 'u-ing': [tx({}), tx({ entry_reference: null, status: 'PDNG', booking_date: null, transaction_date: '2026-12-14' })] }),
        store,
        NOW,
    );
    const booked = store.listTransactions({ uncategorized: true }).find(row => row.status === 'BOOK');
    expect(store.categorize([booked?.id ?? 0], 'groceries', 'zakupy')).toEqual([]);

    const calls: string[] = [];
    await syncBank(
        fakeClient(
            { 'u-ing': [tx({}), tx({ entry_reference: 'r9', booking_date: '2026-12-14', transaction_date: '2026-12-14' })] },
            calls,
        ),
        store,
        NOW,
    );

    expect(calls).toContain('/accounts/u-ing/transactions {"date_from":"2026-11-30"}');
    const rows = store.listTransactions({});
    expect(rows.map(row => [row.status, row.date, row.category])).toEqual([
        ['BOOK', '2026-12-14', null],
        ['BOOK', '2026-12-10', 'groceries'],
    ]);
    expect(store.categorize([9999], 'x', undefined)).toEqual([9999]);
});

test('an expired consent is reported, not read; one ending soon is warned', async () => {
    connect('2026-12-20T00:00:00Z');
    const soon = await syncBank(fakeClient({}), store, NOW);
    expect(soon[0]?.text).toContain('consent ends in 5 days');

    const expired = await syncBank(fakeClient({}), store, new Date('2027-01-01T00:00:00Z'));
    expect(expired.every(line => line.error && line.text.includes('consent expired'))).toBe(true);
});

test('summary leaves own transfers out and sums per category', async () => {
    connect();
    await syncBank(
        fakeClient({
            'u-ing': [
                tx({}),
                tx({ entry_reference: 'r2', transaction_amount: { amount: '5.50', currency: 'PLN' } }),
                tx({ entry_reference: 'r3', creditor_account: { iban: REVOLUT_IBAN }, transaction_amount: { amount: '900', currency: 'PLN' } }),
            ],
        }),
        store,
        NOW,
    );
    expect(store.summary('2026-12-01', '2026-12-31', false)).toEqual([
        { category: '?', currency: 'PLN', spent: 15.5, received: 0, count: 2 },
    ]);
});

test('ING: the name from the address line, the account number as an IBAN, Revolut top-ups internal', async () => {
    connect();
    await syncBank(
        fakeClient({
            'u-ing': [
                tx({
                    creditor: { name: null, postal_address: { address_line: ['Spóldzielnia Mieszkaniowa PRZYKŁAD'] } },
                    creditor_account: { iban: null, other: { identification: '11222233334444555566667777', scheme_name: 'BBAN' } },
                }),
                tx({
                    entry_reference: 'r2',
                    creditor: { name: null, postal_address: { address_line: ['Revolut**1111*            Dublin'] } },
                    creditor_account: { other: { identification: '10500000-0000000/00000', scheme_name: 'BBAN' } },
                }),
            ],
        }),
        store,
        NOW,
    );

    expect(store.listTransactions({}).map(row => [row.counterparty, row.counterparty_iban, row.category])).toEqual([
        ['Revolut**1111* Dublin', '10500000-0000000/00000', 'internal'],
        ['Spóldzielnia Mieszkaniowa PRZYKŁAD', 'PL11222233334444555566667777', null],
    ]);
});

test('Revolut: top-ups, exchanges and transfers without a counterparty are internal, a payment to a person not', async () => {
    connect();
    const code = (value: string) => ({ bank_transaction_code: { code: value } }) as Partial<Transaction>;
    await syncBank(
        fakeClient({
            'u-rev': [
                tx({ entry_reference: 'a', ...code('TOPUP'), creditor: null, credit_debit_indicator: 'CRDT' }),
                tx({ entry_reference: 'b', ...code('TRANSFER'), creditor: null, remittance_information: ['To PLN'] }),
                tx({ entry_reference: 'c', ...code('EXCHANGE'), creditor: null }),
                tx({ entry_reference: 'd', ...code('TRANSFER'), creditor: { name: 'Christina B' } }),
                tx({ entry_reference: 'e', ...code('CARD_PAYMENT'), creditor: { name: 'Sixt' } }),
            ],
        }),
        store,
        NOW,
    );

    const categories = store.listTransactions({}).map(row => [row.counterparty, row.description, row.category]);
    expect(categories.filter(row => row[2] === 'internal')).toHaveLength(3);
    expect(categories.filter(row => row[2] === null).map(row => row[0])).toEqual(['Sixt', 'Christina B']);
});

test('rules: the longest matching pattern wins, a hand-set category and own transfers stay, removal hands back', async () => {
    connect();
    await syncBank(
        fakeClient({
            'u-ing': [
                tx({ creditor: { name: 'LIDL POWSTANCOW' } }),
                tx({ entry_reference: 'r2', creditor: { name: 'Allegro Poznan' }, remittance_information: ['Lidl gift card'] }),
                tx({ entry_reference: 'r3', creditor: { name: 'Lidl' }, creditor_account: { iban: REVOLUT_IBAN } }),
                tx({ entry_reference: 'r4', creditor: { name: 'Lidl' } }),
            ],
        }),
        store,
        NOW,
    );
    const byName = () =>
        store
            .listTransactions({})
            .reverse()
            .map(row => [row.counterparty, row.category, row.category_source?.replace(/\d+/, 'N') ?? null]);
    const r4 = store.listTransactions({}).find(row => row.description === 'Zakup kartą' && row.counterparty === 'Lidl' && !row.category);
    store.categorize([r4?.id ?? 0], 'gifts', undefined);

    const lidl = store.addRule('lidl', 'groceries', undefined, NOW);
    store.addRule('allegro', 'shopping', undefined, NOW);
    store.applyRules();
    expect(byName()).toEqual([
        ['LIDL POWSTANCOW', 'groceries', 'rule:N'],
        ['Allegro Poznan', 'shopping', 'rule:N'],
        ['Lidl', 'internal', 'internal'],
        ['Lidl', 'gifts', 'manual'],
    ]);

    store.removeRule(lidl);
    expect(byName()[0]).toEqual(['LIDL POWSTANCOW', null, null]);
});

test('export writes the list, a note per month and the overview, own transfers left out', async () => {
    connect();
    await syncBank(
        fakeClient({
            'u-ing': [
                tx({ creditor: { name: 'Lidl, "Wola"' } }),
                tx({ entry_reference: 'r2', booking_date: '2026-11-03', creditor_account: { iban: REVOLUT_IBAN } }),
                tx({ entry_reference: 'r3', booking_date: '2026-11-05', credit_debit_indicator: 'CRDT', debtor: { name: 'Firma' } }),
            ],
        }),
        store,
        NOW,
    );
    store.addRule('lidl', 'groceries', undefined, NOW);
    store.applyRules();
    const out = join(dir, 'Finanse');

    expect(exportFinance(store.listForExport(), out, NOW).sort()).toEqual([
        'Finanse.md',
        'Wydatki.csv',
        'Wydatki/2026-11.md',
        'Wydatki/2026-12.md',
    ]);
    const csv = readFileSync(join(out, 'Wydatki.csv'), 'utf8').trim().split('\n');
    expect(csv).toHaveLength(3);
    expect(csv[2]).toContain('-10.00,PLN,Spożywcze,groceries,"Lidl, ""Wola"""');
    expect(readFileSync(join(out, 'Wydatki/2026-12.md'), 'utf8')).toContain('| Spożywcze | 10,00 zł |  | 1 |');
    expect(exportFinance(store.listForExport(), out, NOW)).toEqual([]);
});

test('a missing credit card statement is reported from the 3rd of the month', () => {
    expect(missingStatement('2026-11-30', new Date('2026-12-16T08:00:00Z'))).toBeUndefined();
    expect(missingStatement('2026-11-30', new Date('2027-01-02T08:00:00Z'))).toBeUndefined();
    expect(missingStatement('2026-11-30', new Date('2027-01-03T08:00:00Z'))).toContain('2026-12-31');
    expect(missingStatement(undefined, new Date('2027-01-05T08:00:00Z'))).toContain('newest: none');
});
