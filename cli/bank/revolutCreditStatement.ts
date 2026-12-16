import type { Transaction } from './EnableBanking.js';

/**
 * Revolut's monthly credit card statement (PDF, Polish), as `pdftotext -layout` prints it. Revolut does not share the
 * credit card through open banking, so the statement mailed on the 1st is the only feed of what the card bought.
 *
 * A transaction is a line `<d mmm yyyy>  <title>  <amount PLN>  <balance PLN>`, followed by detail lines: `Do:` the
 * merchant (a payment), `Od:` the merchant (a refund), `Kurs Revolut:` the rate and the amount in the card's foreign
 * currency, `Opłata:` the exchange fee (already in the amount), `Karta:` the card. A line without `Do:`/`Od:` is a
 * repayment ("To PLN", "Spłata karty kredytowej") or a cashback ("Wypłata cashbacku…"). Money out or in is read from
 * the running balance, so the column layout does not matter.
 *
 * Checked twice: every row must move the running balance by its amount (no row missed between two read ones), and
 * purchases and repayments must add up to the statement's totals. Those totals leave refunds and cashback out.
 */

export interface CreditStatement {
    /** First and last day the statement covers, YYYY-MM-DD. */
    from: string;
    to: string;
    transactions: CreditStatementRow[];
    /** The totals the statement prints, to check the transactions against. */
    totals: { cardPayments: number; credits: number };
}

export interface CreditStatementRow {
    date: string;
    title: string;
    /** Signed: minus is money out (a purchase), plus money in (a repayment or refund). */
    amount: number;
    balance: number;
    kind: 'payment' | 'refund' | 'repayment' | 'cashback';
    merchant?: string;
    details: string[];
}

const MONTHS: Record<string, number> = {
    sty: 1,
    lut: 2,
    mar: 3,
    kwi: 4,
    maj: 5,
    cze: 6,
    lip: 7,
    sie: 8,
    wrz: 9,
    paź: 10,
    lis: 11,
    gru: 12,
};

const FULL_MONTHS: Record<string, number> = {
    stycznia: 1,
    lutego: 2,
    marca: 3,
    kwietnia: 4,
    maja: 5,
    czerwca: 6,
    lipca: 7,
    sierpnia: 8,
    września: 9,
    października: 10,
    listopada: 11,
    grudnia: 12,
};

const AMOUNT = String.raw`-?\d{1,3}(?: \d{3})*,\d{2} PLN`;
const ROW = new RegExp(String.raw`^\s*(\d{1,2}) (\S{3}) (\d{4})\s{2,}(.+?)\s{2,}(${AMOUNT})\s{2,}(${AMOUNT})\s*$`);
const DETAIL = /^\s{10,}(Do|Od|Kurs Revolut|Opłata|Karta): (.*)$/;

/** Reads the statement text; throws when it is not one or when the transactions do not add up to its balances. */
export function parseRevolutCreditStatement(text: string): CreditStatement {
    // pdftotext writes the non-breaking spaces of amounts as such.
    const lines = text.replace(/ /g, ' ').split('\n');
    const period = /Transakcje na koncie od (\d{1,2}) (\S+) (\d{4}) do (\d{1,2}) (\S+) (\d{4})/.exec(text);
    if (!period || !text.includes('Wyciąg z karty kredytowej')) {
        throw new Error('Not a Revolut credit card statement (no "Transakcje na koncie od … do …")');
    }
    const from = isoDate(period[3], FULL_MONTHS[period[2] ?? ''], period[1]);
    const to = isoDate(period[6], FULL_MONTHS[period[5] ?? ''], period[4]);

    const rows: CreditStatementRow[] = [];
    let current: CreditStatementRow | undefined;
    for (const line of lines) {
        const row = ROW.exec(line);
        if (row) {
            const title = (row[4] ?? '').trim();
            current = {
                date: isoDate(row[3], MONTHS[row[2] ?? ''], row[1]),
                title,
                amount: parseAmount(row[5] ?? ''),
                balance: parseAmount(row[6] ?? ''),
                kind: /cashback/i.test(title) ? 'cashback' : 'repayment',
                details: [],
            };
            rows.push(current);
            continue;
        }
        const detail = DETAIL.exec(line);
        if (detail && current) {
            const [, label, rest = ''] = detail;
            const value = rest.replace(/\s{2,}/g, '  ').trim();
            if (label === 'Do' || label === 'Od') {
                current.kind = label === 'Do' ? 'payment' : 'refund';
                current.merchant = value;
            }
            if (label !== 'Karta') {
                current.details.push(`${label}: ${value}`);
            }
        } else if (/Strona \d+ z \d+/.test(line) || /^\s*Rodzaje transakcji/.test(line)) {
            current = undefined;
        }
    }
    if (rows.length === 0) {
        throw new Error(`No transactions in the statement for ${from} – ${to}`);
    }

    // The sign from the running balance: the first row against the second's balance before it.
    for (const [index, row] of rows.entries()) {
        const before = index === 0 ? undefined : rows[index - 1]?.balance;
        if (before === undefined) {
            row.amount = row.kind === 'payment' ? -row.amount : row.amount;
        } else {
            const delta = round(row.balance - before);
            if (Math.abs(Math.abs(delta) - row.amount) > 0.005) {
                throw new Error(
                    `${row.date} ${row.title}: ${row.amount} does not move the balance from ${before} to ${row.balance}; ` +
                        'a transaction was not read',
                );
            }
            row.amount = delta;
        }
    }

    const totals = readTotals(lines);
    const out = round(rows.filter(row => row.kind === 'payment').reduce((sum, row) => sum - row.amount, 0));
    const credits = round(rows.filter(row => row.kind === 'repayment').reduce((sum, row) => sum + row.amount, 0));
    if (Math.abs(out - totals.cardPayments) > 0.005 || Math.abs(credits - totals.credits) > 0.005) {
        throw new Error(
            `The transactions (card ${out}, repayments ${credits}) do not match the statement's totals ` +
                `(card ${totals.cardPayments}, repayments ${totals.credits}) for ${from} – ${to}`,
        );
    }

    return { from, to, transactions: rows, totals };
}

/** The statement's rows as the API's transactions, so the bank file stores them like any other account's. */
export function toTransactions(statement: CreditStatement): Transaction[] {
    return statement.transactions.map((row, index) => {
        const amount = { amount: Math.abs(row.amount).toFixed(2), currency: 'PLN' };
        const party = row.kind === 'repayment' ? null : { name: row.title };
        return {
            // Stable across imports of the same statement: its month and the row's place in it.
            entry_reference: `statement:${statement.to}:${String(index + 1).padStart(3, '0')}`,
            transaction_amount: amount,
            credit_debit_indicator: row.amount < 0 ? 'DBIT' : 'CRDT',
            status: 'BOOK',
            booking_date: row.date,
            transaction_date: row.date,
            creditor: row.amount < 0 ? party : null,
            debtor: row.amount < 0 ? null : party,
            remittance_information: row.details,
            bank_transaction_code: { code: CODES[row.kind] },
        };
    });
}

/** The kinds as the codes Revolut gives the same transactions through the API. */
const CODES: Record<CreditStatementRow['kind'], string> = {
    payment: 'CARD_PAYMENT',
    refund: 'CARD_REFUND',
    repayment: 'TRANSFER',
    cashback: 'CASHBACK',
};

/** "Płatności kartą" (purchases, refunds not taken off) and "Spłaty i inne uznania" from the summary page. */
function readTotals(lines: string[]) {
    const index = lines.findIndex(line => /^\s*Płatności kartą\s{2,}Wypłaty z bankomatów/.test(line));
    const values = lines
        .slice(index + 1, index + 3)
        .join(' ')
        .match(new RegExp(AMOUNT, 'g'));
    if (index === -1 || !values || values.length < 4) {
        throw new Error('No totals ("Rodzaje transakcji") in the statement');
    }
    const [card = '', atm = '', transfers = '', credits = ''] = values;
    if (parseAmount(atm) !== 0 || parseAmount(transfers) !== 0) {
        throw new Error('The statement has ATM withdrawals or transfers, which the parser does not read yet');
    }
    return { cardPayments: parseAmount(card), credits: parseAmount(credits) };
}

function parseAmount(text: string): number {
    return Number(text.replace(' PLN', '').replace(/ /g, '').replace(',', '.'));
}

function isoDate(year: string | undefined, month: number | undefined, day: string | undefined): string {
    if (!year || !month || !day) {
        throw new Error(`Unreadable date: ${day} ${month} ${year}`);
    }
    return `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
}

function round(value: number): number {
    return Math.round(value * 100) / 100;
}
