import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';
import { defineService } from '@nzyme/ioc/Service.js';

import type { XtbStatement } from './xtbStatement.js';

/** Private investment accounts, outside the (public) repo. */
export const UMBRA_INVEST = defineEnvVariable('UMBRA_INVEST', {
    default: () => join(homedir(), '.umbra', 'invest.sqlite'),
});

const SCHEMA = `
CREATE TABLE IF NOT EXISTS statements (
    message_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    account TEXT NOT NULL,
    date TEXT NOT NULL,
    currency TEXT NOT NULL,
    cash REAL NOT NULL,
    value REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS holdings (
    message_id TEXT NOT NULL REFERENCES statements(message_id),
    symbol TEXT NOT NULL,
    name TEXT NOT NULL,
    isin TEXT NOT NULL,
    units REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
    account TEXT NOT NULL,
    number TEXT NOT NULL,
    fractional INTEGER NOT NULL,
    symbol TEXT NOT NULL,
    date TEXT NOT NULL,
    units REAL NOT NULL,
    price REAL NOT NULL,
    currency TEXT NOT NULL,
    cost REAL NOT NULL,
    PRIMARY KEY (account, number, fractional, date)
);
CREATE TABLE IF NOT EXISTS accounts (account TEXT PRIMARY KEY, label TEXT NOT NULL);
`;

export interface StatementRow {
    message_id: string;
    kind: XtbStatement['kind'];
    account: string;
    date: string;
    currency: string;
    cash: number;
    value: number;
}

export interface OrderRow {
    account: string;
    number: string;
    fractional: number;
    symbol: string;
    date: string;
    units: number;
    price: number;
    currency: string;
    cost: number;
}

export interface AccountState {
    account: string;
    label: string;
    currency: string;
    /** The day of the newest full list of holdings, and of the newest known cash. */
    holdingsDate: string;
    cashDate: string;
    cash: number;
    units: Map<string, number>;
}

export type InvestStore = ReturnType<typeof openInvestStore>;

export function openInvestStore(path: string) {
    if (path !== ':memory:') {
        mkdirSync(dirname(path), { recursive: true });
    }
    const db = new Database(path);
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
    db.exec(SCHEMA);

    const statements = (account: string, kind: string | null) =>
        db
            .query<StatementRow, [string, string | null]>(
                'SELECT * FROM statements WHERE account = ?1 AND (?2 IS NULL OR kind = ?2) ORDER BY date, kind',
            )
            .all(account, kind);

    /** What an account held at the end of `to`: the statement's list and the orders after it. */
    function unitsAt(statement: StatementRow, to: string): Map<string, number> {
        const rows = db
            .query<{ symbol: string; units: number }, [string, string, string, string]>(
                `SELECT symbol, SUM(units) AS units FROM (
                    SELECT symbol, units FROM holdings WHERE message_id = ?1
                    UNION ALL
                    SELECT symbol, units FROM orders WHERE account = ?2 AND date > ?3 AND date <= ?4
                 ) GROUP BY symbol HAVING ABS(SUM(units)) > 0.00005 ORDER BY symbol`,
            )
            .all(statement.message_id, statement.account, statement.date, to);
        return new Map(rows.map(row => [row.symbol, row.units]));
    }

    return {
        db,

        isImported(messageId: string): boolean {
            return db.query('SELECT 1 FROM statements WHERE message_id = ?').get(messageId) !== null;
        },

        storeStatement(messageId: string, statement: XtbStatement) {
            db.transaction(() => {
                const { kind, account, date, currency, cash, value } = statement;
                db.query('INSERT INTO statements VALUES (?, ?, ?, ?, ?, ?, ?)').run(
                    messageId,
                    kind,
                    account,
                    date,
                    currency,
                    cash,
                    value,
                );
                for (const row of statement.holdings) {
                    db.query('INSERT INTO holdings VALUES (?, ?, ?, ?, ?)').run(
                        messageId,
                        row.symbol,
                        row.name,
                        row.isin,
                        row.units,
                    );
                }
                for (const row of statement.orders) {
                    // A confirmation sent again must not count its orders twice.
                    db.query('INSERT OR IGNORE INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
                        account,
                        row.number,
                        row.fractional ? 1 : 0,
                        row.symbol,
                        row.date,
                        row.units,
                        row.price,
                        row.currency,
                        row.cost,
                    );
                }
            })();
        },

        setLabel(account: string, label: string): boolean {
            if (!db.query('SELECT 1 FROM statements WHERE account = ?').get(account)) {
                return false;
            }
            db.query('INSERT OR REPLACE INTO accounts VALUES (?, ?)').run(account, label);
            return true;
        },

        listOrders(): OrderRow[] {
            return db.query<OrderRow, []>('SELECT * FROM orders ORDER BY date, number, fractional').all();
        },

        /** The name and ISIN of a symbol, from the newest statement that lists it. */
        findInstrument(symbol: string): { name: string; isin: string } | null {
            return db
                .query<{ name: string; isin: string }, [string]>(
                    `SELECT name, isin FROM holdings JOIN statements USING (message_id) WHERE symbol = ?
                     ORDER BY date DESC LIMIT 1`,
                )
                .get(symbol);
        },

        listAccounts(): AccountState[] {
            const accounts = db
                .query<{ account: string; label: string }, []>(
                    `SELECT DISTINCT statements.account, COALESCE(label, statements.account) AS label
                     FROM statements LEFT JOIN accounts USING (account) ORDER BY label`,
                )
                .all();
            return accounts.flatMap(({ account, label }) => {
                const full = statements(account, 'quarterly').at(-1);
                const latest = statements(account, null).at(-1);
                if (!full || !latest) {
                    return [];
                }
                return [
                    {
                        account,
                        label,
                        currency: latest.currency,
                        holdingsDate: full.date,
                        cashDate: latest.date,
                        cash: latest.cash,
                        units: unitsAt(full, '9999'),
                    },
                ];
            });
        },

        /** Quarters whose list is not the previous one plus the orders between: a confirmation is missing. */
        findGaps(): string[] {
            const accounts = db.query<{ account: string }, []>('SELECT DISTINCT account FROM statements').all();
            return accounts.flatMap(({ account }) => {
                const quarters = statements(account, 'quarterly');
                return quarters.slice(1).flatMap((quarter, index) => {
                    const expected = unitsAt(quarters[index]!, quarter.date);
                    const actual = unitsAt(quarter, quarter.date);
                    return [...new Set([...expected.keys(), ...actual.keys()])]
                        .filter(symbol => Math.abs((expected.get(symbol) ?? 0) - (actual.get(symbol) ?? 0)) > 0.0005)
                        .map(
                            symbol =>
                                `${account} ${quarter.date} ${symbol}: ${actual.get(symbol) ?? 0} held, ` +
                                `${expected.get(symbol) ?? 0} by the orders`,
                        );
                });
            });
        },
    };
}

export const UmbraInvestStore = defineService({
    name: 'UmbraInvestStore',
    deps: { path: UMBRA_INVEST },
    setup: ({ path }) => openInvestStore(path),
});
