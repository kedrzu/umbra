import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';
import { defineService } from '@nzyme/ioc/Service.js';

import type {
    AccountIdentification,
    AuthorizeSessionResponse,
    Balance,
    PartyIdentification,
    SessionAccount,
    Transaction,
} from './EnableBanking.js';

/**
 * The bank file: accounts and their transactions as the banks report them, plus the assistant's category and note on
 * each. Private, so outside the (public) repo, next to the ledger on the Mac's encrypted disk.
 */
export const UMBRA_BANK = defineEnvVariable('UMBRA_BANK', {
    default: () => join(homedir(), '.umbra', 'bank.sqlite'),
});

/** The session id prefix of an account fed by imported statements, not by the API. */
export const STATEMENT_SESSION_PREFIX = 'statement:';

/** The category of a transfer between two of the person's own accounts: not spending, not income. */
export const INTERNAL_CATEGORY = 'internal';

/**
 * Counterparties (SQL LIKE) that are the person's own accounts without an IBAN to match: a Revolut top-up with the
 * ING card shows as a card payment to `Revolut**<last digits>*  Dublin`.
 */
const INTERNAL_COUNTERPARTIES = ['Revolut**%'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS authorizations (
    state TEXT PRIMARY KEY,
    aspsp_name TEXT NOT NULL,
    aspsp_country TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    session_id TEXT PRIMARY KEY,
    aspsp_name TEXT NOT NULL,
    aspsp_country TEXT NOT NULL,
    valid_until TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    alias TEXT NOT NULL UNIQUE,
    uid TEXT NOT NULL,
    session_id TEXT NOT NULL REFERENCES sessions(session_id),
    aspsp_name TEXT NOT NULL,
    iban TEXT,
    name TEXT,
    product TEXT,
    currency TEXT,
    balance REAL,
    balance_currency TEXT,
    balance_type TEXT,
    balance_at TEXT,
    synced_at TEXT,
    sync_error TEXT
);
CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id),
    key TEXT NOT NULL,
    status TEXT NOT NULL,
    date TEXT NOT NULL,
    booking_date TEXT,
    amount REAL NOT NULL,
    currency TEXT NOT NULL,
    counterparty TEXT,
    counterparty_iban TEXT,
    description TEXT,
    mcc TEXT,
    category TEXT,
    note TEXT,
    raw TEXT NOT NULL,
    first_seen_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (account_id, key)
);
CREATE INDEX IF NOT EXISTS transactions_date ON transactions (date);
CREATE TABLE IF NOT EXISTS rules (
    id INTEGER PRIMARY KEY,
    pattern TEXT NOT NULL,
    category TEXT NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS imported_statements (
    message_id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    period_from TEXT NOT NULL,
    period_to TEXT NOT NULL,
    rows INTEGER NOT NULL,
    imported_at TEXT NOT NULL
);
`;

export interface AccountRow {
    id: string;
    alias: string;
    uid: string;
    session_id: string;
    aspsp_name: string;
    iban: string | null;
    name: string | null;
    product: string | null;
    currency: string | null;
    balance: number | null;
    balance_currency: string | null;
    balance_type: string | null;
    balance_at: string | null;
    synced_at: string | null;
    sync_error: string | null;
    valid_until: string;
}

export interface TransactionRow {
    id: number;
    account_id: string;
    alias: string;
    status: string;
    date: string;
    amount: number;
    currency: string;
    counterparty: string | null;
    counterparty_iban: string | null;
    description: string | null;
    mcc: string | null;
    category: string | null;
    category_source: string | null;
    note: string | null;
}

export interface TransactionFilter {
    accountId?: string;
    from?: string;
    to?: string;
    search?: string;
    category?: string;
    uncategorized?: boolean;
    min?: number;
    max?: number;
    limit?: number;
}

export interface StoredTransactions {
    added: number;
    updated: number;
    pending: number;
}

/** Opens (and creates) the bank file at `path`. */
export function openBankStore(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    const db = new Database(path, { create: true, strict: true });
    db.run('PRAGMA journal_mode = WAL');
    db.run('PRAGMA busy_timeout = 10000');
    db.run('PRAGMA foreign_keys = ON');
    db.exec(SCHEMA);
    // Who set a transaction's category: `internal` (own transfer), `rule:<id>`, or `manual` (the assistant, by hand).
    const columns = db.query<{ name: string }, []>('PRAGMA table_info(transactions)').all();
    if (!columns.some(column => column.name === 'category_source')) {
        db.run('ALTER TABLE transactions ADD COLUMN category_source TEXT');
        db.run("UPDATE transactions SET category_source = 'manual' WHERE category IS NOT NULL");
        db.run(`UPDATE transactions SET category_source = 'internal' WHERE category = '${INTERNAL_CATEGORY}'`);
    }

    return {
        db,

        addAuthorization(state: string, aspspName: string, country: string, validUntil: string, now: Date) {
            db.query(
                'INSERT INTO authorizations (state, aspsp_name, aspsp_country, valid_until, created_at) VALUES (?, ?, ?, ?, ?)',
            ).run(state, aspspName, country, validUntil, now.toISOString());
        },

        findAuthorization(state: string) {
            return db
                .query<
                    { state: string; aspsp_name: string; aspsp_country: string; valid_until: string },
                    [string]
                >('SELECT state, aspsp_name, aspsp_country, valid_until FROM authorizations WHERE state = ?')
                .get(state);
        },

        /** Stores a new session and points its accounts at it; an account seen before keeps its alias and history. */
        addSession(session: AuthorizeSessionResponse, now: Date): AccountRow[] {
            const store = this;
            db.transaction(() => {
                db.query(
                    'INSERT OR REPLACE INTO sessions (session_id, aspsp_name, aspsp_country, valid_until, created_at) VALUES (?, ?, ?, ?, ?)',
                ).run(
                    session.session_id,
                    session.aspsp.name,
                    session.aspsp.country,
                    session.access.valid_until,
                    now.toISOString(),
                );
                for (const account of session.accounts) {
                    const existing = db
                        .query<{ alias: string }, [string]>('SELECT alias FROM accounts WHERE id = ?')
                        .get(account.identification_hash);
                    const alias = existing?.alias ?? store.uniqueAlias(accountAlias(session.aspsp.name, account));
                    db.query(
                        `INSERT INTO accounts (id, alias, uid, session_id, aspsp_name, iban, name, product, currency)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                         ON CONFLICT (id) DO UPDATE SET uid = excluded.uid, session_id = excluded.session_id,
                            iban = excluded.iban, name = excluded.name, product = excluded.product,
                            currency = excluded.currency, sync_error = NULL`,
                    ).run(
                        account.identification_hash,
                        alias,
                        account.uid,
                        session.session_id,
                        session.aspsp.name,
                        account.account_id?.iban ?? null,
                        account.name ?? account.details ?? null,
                        account.product ?? null,
                        account.currency ?? null,
                    );
                }
            })();
            return this.listAccounts().filter(row => row.session_id === session.session_id);
        },

        uniqueAlias(base: string): string {
            let alias = base;
            for (let n = 2; db.query('SELECT 1 FROM accounts WHERE alias = ?').get(alias); n++) {
                alias = `${base}-${n}`;
            }
            return alias;
        },

        /**
         * The account fed by imported statements instead of the API (the Revolut credit card), created on first use.
         * Its session is a placeholder that never expires; `sync` skips it.
         */
        ensureStatementAccount(alias: string, aspspName: string, name: string, currency: string, now: Date): string {
            const sessionId = `${STATEMENT_SESSION_PREFIX}${alias}`;
            db.query(
                `INSERT OR IGNORE INTO sessions (session_id, aspsp_name, aspsp_country, valid_until, created_at)
                 VALUES (?, ?, 'PL', '9999-12-31T00:00:00Z', ?)`,
            ).run(sessionId, aspspName, now.toISOString());
            db.query(
                `INSERT OR IGNORE INTO accounts (id, alias, uid, session_id, aspsp_name, name, currency)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
            ).run(sessionId, alias, sessionId, sessionId, aspspName, name, currency);
            return sessionId;
        },

        listAccounts(): AccountRow[] {
            return db
                .query<AccountRow, []>(
                    `SELECT a.*, s.valid_until FROM accounts a JOIN sessions s ON s.session_id = a.session_id
                     ORDER BY a.aspsp_name, a.alias`,
                )
                .all();
        },

        /** The account by alias, or by a unique alias prefix. */
        findAccount(aliasOrPrefix: string): AccountRow | undefined {
            const accounts = this.listAccounts();
            const exact = accounts.find(row => row.alias === aliasOrPrefix);
            if (exact) {
                return exact;
            }
            const matches = accounts.filter(row => row.alias.startsWith(aliasOrPrefix));
            return matches.length === 1 ? matches[0] : undefined;
        },

        /** The date to read from on the next sync: some days before the newest booked one, for late bookings. */
        nextSyncFrom(accountId: string, overlapDays: number): string | undefined {
            const row = db
                .query<{ newest: string | null }, [string]>(
                    "SELECT max(date) AS newest FROM transactions WHERE account_id = ? AND status = 'BOOK'",
                )
                .get(accountId);
            if (!row?.newest) {
                return undefined;
            }
            const from = new Date(`${row.newest}T00:00:00Z`);
            from.setUTCDate(from.getUTCDate() - overlapDays);
            return from.toISOString().slice(0, 10);
        },

        setBalance(accountId: string, balances: Balance[]) {
            const balance = pickBalance(balances);
            if (!balance) {
                return;
            }
            db.query(
                'UPDATE accounts SET balance = ?, balance_currency = ?, balance_type = ?, balance_at = ? WHERE id = ?',
            ).run(
                Number(balance.balance_amount.amount),
                balance.balance_amount.currency,
                balance.balance_type,
                balance.last_change_date_time ?? balance.reference_date ?? null,
                accountId,
            );
        },

        setSynced(accountId: string, now: Date, error: string | null) {
            if (error) {
                db.query('UPDATE accounts SET sync_error = ? WHERE id = ?').run(error, accountId);
            } else {
                db.query('UPDATE accounts SET synced_at = ?, sync_error = NULL WHERE id = ?').run(
                    now.toISOString(),
                    accountId,
                );
            }
        },

        /**
         * Stores what the bank reported. A booked transaction is matched by its key and keeps the assistant's
         * category and note; pending ones are replaced as a whole, since a bank books them under a new reference.
         */
        storeTransactions(accountId: string, transactions: Transaction[], now: Date): StoredTransactions {
            const result: StoredTransactions = { added: 0, updated: 0, pending: 0 };
            const seen = new Map<string, number>();
            const stamp = now.toISOString();
            const upsert = db.query(
                `INSERT INTO transactions (account_id, key, status, date, booking_date, amount, currency, counterparty,
                    counterparty_iban, description, mcc, raw, first_seen_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (account_id, key) DO UPDATE SET status = excluded.status, date = excluded.date,
                    booking_date = excluded.booking_date, amount = excluded.amount, currency = excluded.currency,
                    counterparty = excluded.counterparty, counterparty_iban = excluded.counterparty_iban,
                    description = excluded.description, mcc = excluded.mcc, raw = excluded.raw,
                    updated_at = excluded.updated_at`,
            );

            db.transaction(() => {
                db.query("DELETE FROM transactions WHERE account_id = ? AND status <> 'BOOK'").run(accountId);
                for (const transaction of transactions) {
                    const row = toRow(transaction);
                    const base = transactionKey(transaction);
                    const count = (seen.get(base) ?? 0) + 1;
                    seen.set(base, count);
                    const key = count === 1 ? base : `${base}#${count}`;
                    const existed = db
                        .query('SELECT 1 FROM transactions WHERE account_id = ? AND key = ?')
                        .get(accountId, key);
                    upsert.run(
                        accountId,
                        key,
                        row.status,
                        row.date,
                        row.bookingDate,
                        row.amount,
                        row.currency,
                        row.counterparty,
                        row.counterpartyIban,
                        row.description,
                        row.mcc,
                        JSON.stringify(transaction),
                        stamp,
                        stamp,
                    );
                    if (row.status !== 'BOOK') {
                        result.pending++;
                    } else if (existed) {
                        result.updated++;
                    } else {
                        result.added++;
                    }
                }
            })();
            return result;
        },

        /**
         * Marks transfers to and from the person's own accounts as internal, where nothing is set yet: by IBAN, and by
         * the counterparties in {@link INTERNAL_COUNTERPARTIES}. At Revolut also top-ups, currency exchanges and
         * transfers without a counterparty: those are between its own pockets, to the credit card ("Credit card
         * repayment", "To PLN") and back from it ("Credit card excess funds transfer"); a payment to a person names them.
         */
        markInternalTransfers(): number {
            const byName = INTERNAL_COUNTERPARTIES.map(() => 'counterparty LIKE ?').join(' OR ');
            return db
                .query(
                    `UPDATE transactions SET category = '${INTERNAL_CATEGORY}', category_source = 'internal'
                     WHERE (category IS NULL OR category_source LIKE 'rule:%') AND (
                        (counterparty_iban IS NOT NULL
                            AND counterparty_iban IN (SELECT iban FROM accounts WHERE iban IS NOT NULL))
                        ${byName ? `OR ${byName}` : ''}
                        OR (account_id IN (SELECT id FROM accounts WHERE aspsp_name = 'Revolut') AND (
                            json_extract(raw, '$.bank_transaction_code.code') IN ('TOPUP', 'EXCHANGE')
                            OR (json_extract(raw, '$.bank_transaction_code.code') = 'TRANSFER' AND counterparty IS NULL))))`,
                )
                .run(...INTERNAL_COUNTERPARTIES).changes;
        },

        /** Recomputes the columns read from each stored transaction's raw JSON; the assistant's category and note stay. */
        reparse(): number {
            const rows = db.query<{ id: number; raw: string }, []>('SELECT id, raw FROM transactions').all();
            const update = db.query(
                `UPDATE transactions SET date = ?, booking_date = ?, amount = ?, currency = ?, counterparty = ?,
                    counterparty_iban = ?, description = ?, mcc = ? WHERE id = ?`,
            );
            db.transaction(() => {
                for (const { id, raw } of rows) {
                    const row = toRow(JSON.parse(raw) as Transaction);
                    update.run(
                        row.date,
                        row.bookingDate,
                        row.amount,
                        row.currency,
                        row.counterparty,
                        row.counterpartyIban,
                        row.description,
                        row.mcc,
                        id,
                    );
                }
            })();
            return rows.length;
        },

        listTransactions(filter: TransactionFilter): TransactionRow[] {
            const where: string[] = [];
            const params: (string | number)[] = [];
            if (filter.accountId) {
                where.push('t.account_id = ?');
                params.push(filter.accountId);
            }
            if (filter.from) {
                where.push('t.date >= ?');
                params.push(filter.from);
            }
            if (filter.to) {
                where.push('t.date <= ?');
                params.push(filter.to);
            }
            if (filter.search) {
                where.push("(t.counterparty LIKE ? OR t.description LIKE ? OR coalesce(t.note, '') LIKE ?)");
                const like = `%${filter.search}%`;
                params.push(like, like, like);
            }
            if (filter.category) {
                where.push('t.category = ?');
                params.push(filter.category);
            }
            if (filter.uncategorized) {
                where.push('t.category IS NULL');
            }
            if (filter.min !== undefined) {
                where.push('abs(t.amount) >= ?');
                params.push(filter.min);
            }
            if (filter.max !== undefined) {
                where.push('abs(t.amount) <= ?');
                params.push(filter.max);
            }
            params.push(filter.limit ?? 100);
            return db
                .query<TransactionRow, (string | number)[]>(
                    `SELECT t.id, t.account_id, a.alias, t.status, t.date, t.amount, t.currency, t.counterparty,
                        t.counterparty_iban, t.description, t.mcc, t.category, t.category_source, t.note
                     FROM transactions t JOIN accounts a ON a.id = t.account_id
                     ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
                     ORDER BY t.date DESC, t.id DESC LIMIT ?`,
                )
                .all(...params);
        },

        /** Sets the category (and the note, when given) of the transactions; returns the ids that do not exist. */
        categorize(ids: number[], category: string | null, note: string | undefined): number[] {
            const missing = ids.filter(id => !db.query('SELECT 1 FROM transactions WHERE id = ?').get(id));
            if (missing.length > 0) {
                return missing;
            }
            db.transaction(() => {
                for (const id of ids) {
                    // A cleared category goes back to the rules.
                    const source = category === null ? null : 'manual';
                    if (note === undefined) {
                        db.query('UPDATE transactions SET category = ?, category_source = ? WHERE id = ?').run(
                            category,
                            source,
                            id,
                        );
                    } else {
                        db.query('UPDATE transactions SET category = ?, category_source = ?, note = ? WHERE id = ?').run(
                            category,
                            source,
                            note,
                            id,
                        );
                    }
                }
            })();
            return [];
        },

        addRule(pattern: string, category: string, note: string | undefined, now: Date): number {
            new RegExp(pattern, 'iu');
            return Number(
                db
                    .query('INSERT INTO rules (pattern, category, note, created_at) VALUES (?, ?, ?, ?)')
                    .run(pattern, category, note ?? null, now.toISOString()).lastInsertRowid,
            );
        },

        listRules() {
            return db
                .query<RuleRow, []>(
                    `SELECT r.id, r.pattern, r.category, r.note,
                        (SELECT count(*) FROM transactions t WHERE t.category_source = 'rule:' || r.id) AS matches
                     FROM rules r ORDER BY r.id`,
                )
                .all();
        },

        /** Removes the rule and hands what it categorized back to the other rules. */
        removeRule(id: number): boolean {
            const removed = db.query('DELETE FROM rules WHERE id = ?').run(id).changes > 0;
            if (removed) {
                db.query('UPDATE transactions SET category = NULL, category_source = NULL WHERE category_source = ?').run(
                    `rule:${id}`,
                );
                this.applyRules();
            }
            return removed;
        },

        /**
         * Categorizes by the rules what nothing else did: each rule is a case-insensitive regular expression tried on
         * "<counterparty> | <description>"; of the rules that match, the one matching the longest text wins (the more
         * specific: "witold.*telefon" over "witold"), the older on a tie. What a rule set is set again, so a changed
         * rule takes effect; a category set by hand or an own transfer is never touched.
         */
        applyRules(): number {
            const rules = db
                .query<{ id: number; pattern: string; category: string }, []>('SELECT id, pattern, category FROM rules')
                .all()
                .map(rule => ({ ...rule, regex: new RegExp(rule.pattern, 'iu') }))
                .sort((a, b) => a.id - b.id);
            const rows = db
                .query<{ id: number; text: string; category: string | null; category_source: string | null }, []>(
                    `SELECT id, coalesce(counterparty, '') || ' | ' || coalesce(description, '') AS text, category,
                        category_source
                     FROM transactions WHERE category IS NULL OR category_source LIKE 'rule:%'`,
                )
                .all();
            const update = db.query('UPDATE transactions SET category = ?, category_source = ? WHERE id = ?');
            let changed = 0;
            db.transaction(() => {
                for (const row of rows) {
                    let rule: (typeof rules)[number] | undefined;
                    let longest = -1;
                    for (const candidate of rules) {
                        const length = candidate.regex.exec(row.text)?.[0].length ?? -1;
                        if (length > longest) {
                            rule = candidate;
                            longest = length;
                        }
                    }
                    const source = rule ? `rule:${rule.id}` : null;
                    const category = rule?.category ?? null;
                    if (category !== row.category || source !== row.category_source) {
                        update.run(category, source, row.id);
                        changed++;
                    }
                }
            })();
            return changed;
        },

        /** Whether the statement in this message was imported already. */
        isStatementImported(messageId: string): boolean {
            return db.query('SELECT 1 FROM imported_statements WHERE message_id = ?').get(messageId) != null;
        },

        recordStatement(messageId: string, accountId: string, from: string, to: string, rows: number, now: Date) {
            db.query(
                `INSERT OR REPLACE INTO imported_statements (message_id, account_id, period_from, period_to, rows, imported_at)
                 VALUES (?, ?, ?, ?, ?, ?)`,
            ).run(messageId, accountId, from, to, rows, now.toISOString());
        },

        /** The last day covered by an imported statement of the account, from the booked rows it gave. */
        latestStatementEnd(accountId: string): string | undefined {
            const row = db
                .query<{ last: string | null }, [string]>(
                    "SELECT max(substr(key, 15, 10)) AS last FROM transactions WHERE account_id = ? AND key LIKE 'ref:statement:%'",
                )
                .get(accountId);
            return row?.last ?? undefined;
        },

        /** Every booked transaction but own transfers, oldest first, for the files in the vault. */
        listForExport() {
            return db
                .query<ExportRow, []>(
                    `SELECT t.id, t.date, a.alias, a.aspsp_name, t.amount, t.currency, t.counterparty, t.description,
                        t.category, t.note
                     FROM transactions t JOIN accounts a ON a.id = t.account_id
                     WHERE t.status = 'BOOK' AND coalesce(t.category, '') <> '${INTERNAL_CATEGORY}'
                     ORDER BY t.date, t.id`,
                )
                .all();
        },

        /** Booked totals per category and currency in the range, transfers between own accounts left out. */
        summary(from: string, to: string, withInternal: boolean) {
            return db
                .query<
                    { category: string; currency: string; spent: number; received: number; count: number },
                    [string, string]
                >(
                    `SELECT coalesce(category, '?') AS category, currency,
                        round(sum(CASE WHEN amount < 0 THEN -amount ELSE 0 END), 2) AS spent,
                        round(sum(CASE WHEN amount > 0 THEN amount ELSE 0 END), 2) AS received,
                        count(*) AS count
                     FROM transactions
                     WHERE status = 'BOOK' AND date >= ? AND date <= ?
                        ${withInternal ? '' : `AND coalesce(category, '') <> '${INTERNAL_CATEGORY}'`}
                     GROUP BY 1, 2 ORDER BY currency, spent DESC`,
                )
                .all(from, to);
        },
    };
}

export type BankStore = ReturnType<typeof openBankStore>;

export interface RuleRow {
    id: number;
    pattern: string;
    category: string;
    note: string | null;
    matches: number;
}

export interface ExportRow {
    id: number;
    date: string;
    alias: string;
    aspsp_name: string;
    amount: number;
    currency: string;
    counterparty: string | null;
    description: string | null;
    category: string | null;
    note: string | null;
}

/** The bank file at {@link UMBRA_BANK}, opened on first use. */
export const UmbraBankStore = defineService({
    name: 'UmbraBankStore',
    deps: { path: UMBRA_BANK },
    setup: ({ path }) => openBankStore(path),
});

/** A short name to type: the bank's first word, the currency and the account number's last 4 digits. */
export function accountAlias(aspspName: string, account: SessionAccount): string {
    const bank =
        aspspName
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .find(Boolean) ?? 'bank';
    const number =
        account.account_id?.iban ??
        account.account_id?.other?.identification ??
        account.all_account_ids?.[0]?.identification ??
        account.uid;
    const digits = number.replace(/[^0-9A-Za-z]/g, '').slice(-4);
    return [bank, account.currency?.toLowerCase(), digits.toLowerCase()].filter(Boolean).join('-');
}

/** The balance to show: what is booked, before what is available, before anything else. */
function pickBalance(balances: Balance[]): Balance | undefined {
    const order = ['CLBD', 'ITBD', 'XPCD', 'CLAV', 'ITAV', 'OPBD'];
    return [...balances].sort((a, b) => rank(a) - rank(b))[0];

    function rank(balance: Balance) {
        const index = order.indexOf(balance.balance_type);
        return index === -1 ? order.length : index;
    }
}

/** The bank's own reference when it gives one (stable across sessions), otherwise a hash of what identifies it. */
export function transactionKey(transaction: Transaction): string {
    if (transaction.entry_reference && transaction.status === 'BOOK') {
        return `ref:${transaction.entry_reference}`;
    }
    const row = toRow(transaction);
    const fingerprint = JSON.stringify([
        row.status,
        transaction.booking_date ?? null,
        transaction.transaction_date ?? null,
        transaction.transaction_amount.amount,
        transaction.transaction_amount.currency,
        transaction.credit_debit_indicator,
        row.counterparty,
        row.description,
    ]);
    return `hash:${createHash('sha256').update(fingerprint).digest('hex').slice(0, 20)}`;
}

function toRow(transaction: Transaction) {
    const outgoing = transaction.credit_debit_indicator === 'DBIT';
    const party = outgoing ? transaction.creditor : transaction.debtor;
    const partyAccount = outgoing ? transaction.creditor_account : transaction.debtor_account;
    const amount = Math.abs(Number(transaction.transaction_amount.amount));
    const description = (transaction.remittance_information ?? []).join(' ').replace(/\s+/g, ' ').trim();
    return {
        status: transaction.status,
        date:
            transaction.transaction_date ??
            transaction.booking_date ??
            transaction.value_date ??
            new Date().toISOString().slice(0, 10),
        bookingDate: transaction.booking_date ?? null,
        amount: outgoing ? -amount : amount,
        currency: transaction.transaction_amount.currency,
        counterparty: partyName(party),
        counterpartyIban: accountNumber(partyAccount),
        description: description || null,
        mcc: transaction.merchant_category_code ?? null,
    };
}

/** The party's name, or (ING) the first line of its address, which holds the name. */
function partyName(party: PartyIdentification | null | undefined): string | null {
    const name = party?.name ?? party?.postal_address?.address_line?.[0] ?? '';
    return name.replace(/\s+/g, ' ').trim() || null;
}

/** The IBAN; a Polish 26-digit account number (ING gives it as BBAN) becomes one with `PL` in front. */
function accountNumber(account: AccountIdentification | null | undefined): string | null {
    const iban = account?.iban?.replace(/\s+/g, '');
    if (iban) {
        return iban;
    }
    const other = account?.other?.identification?.replace(/\s+/g, '') ?? '';
    if (/^\d{26}$/.test(other)) {
        return `PL${other}`;
    }
    return other || null;
}
