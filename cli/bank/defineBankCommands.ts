import { randomUUID } from 'node:crypto';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';
import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

import type { AccountRow } from './BankStore.js';
import { STATEMENT_SESSION_PREFIX, UmbraBankStore } from './BankStore.js';
import type { Aspsp, AuthorizeSessionResponse } from './EnableBanking.js';
import { EnableBanking } from './EnableBanking.js';
import { parseRevolutCreditStatement, toTransactions } from './revolutCreditStatement.js';
import { consentDaysLeft, syncBank } from './syncBank.js';

/**
 * Where the bank sends the browser back after the person approves access, with `?code=…&state=…`. Nothing has to
 * listen there: the person copies the address from the browser's bar. It must be whitelisted in the application.
 */
export const UMBRA_BANK_REDIRECT_URL = defineEnvVariable('UMBRA_BANK_REDIRECT_URL', {
    default: 'https://localhost:8765/bank',
});

/** Consent asked for when the bank states no maximum; most give 180 days. */
const DEFAULT_CONSENT_DAYS = 90;
const MAX_CONSENT_DAYS = 180;
const CATEGORY = /^[a-z][a-z0-9-]*$/;

abstract class BankCommand extends Command {
    get store() {
        return this.container.resolve(UmbraBankStore);
    }

    get client() {
        return this.container.resolve(EnableBanking);
    }

    write(fields: (string | number)[]) {
        this.context.stdout.write(formatTsvLine(fields));
    }

    requireAccount(alias: string): AccountRow {
        const account = this.store.findAccount(alias);
        if (!account) {
            const known = this.store.listAccounts().map(row => row.alias);
            throw new UsageError(`No account "${alias}" (or more than one starts so). Accounts: ${known.join(', ') || 'none'}`);
        }
        return account;
    }
}

class BankBanksCommand extends BankCommand {
    static override paths = [['bank', 'banks']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Banks Enable Banking connects to in a country, with the longest consent each gives',
        details: 'One line per bank: name (as `bank connect` takes it), country, consent days, PSU types, `beta`.',
        examples: [['Polish banks named ING', 'bank banks ING']],
    });

    country = Option.String('--country', 'PL', { description: 'Two-letter country code' });
    query = Option.String({ required: false });

    override async run() {
        const { aspsps } = await this.client.get<{ aspsps: Aspsp[] }>('/aspsps', { country: this.country });
        const query = this.query?.toLowerCase();
        for (const aspsp of aspsps) {
            if (query && !aspsp.name.toLowerCase().includes(query)) {
                continue;
            }
            this.write([
                aspsp.name,
                aspsp.country,
                Math.floor(aspsp.maximum_consent_validity / 86400),
                aspsp.psu_types.join(','),
                aspsp.beta ? 'beta' : '',
            ]);
        }
    }
}

class BankConnectCommand extends BankCommand {
    static override paths = [['bank', 'connect']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: "Start the person's approval of read access to their accounts at a bank",
        details: `
            Prints the address the person opens to log in at the bank and approve access (read-only: account
            list, balances, transactions) for the longest the bank allows, at most 180 days. The bank then
            sends the browser to the redirect address with a code; finish with \`bank session <that address>\`.
            Run again before the consent ends to renew it: the accounts keep their aliases and history.
            The person approves; the agent never logs in.
        `,
        examples: [['ING', 'bank connect "ING Bank Śląski"']],
    });

    country = Option.String('--country', 'PL', { description: 'Two-letter country code' });
    business = Option.Boolean('--business', false, { description: 'Business accounts (not in the free personal mode)' });
    bank = Option.String({ required: true });

    override async run() {
        const { aspsps } = await this.client.get<{ aspsps: Aspsp[] }>('/aspsps', { country: this.country });
        const aspsp =
            aspsps.find(row => row.name === this.bank) ??
            aspsps.find(row => row.name.toLowerCase() === this.bank.toLowerCase());
        if (!aspsp) {
            const near = aspsps.filter(row => row.name.toLowerCase().includes(this.bank.toLowerCase()));
            throw new UsageError(
                `No bank "${this.bank}" in ${this.country}.${near.length > 0 ? ` Did you mean: ${near.map(row => row.name).join(', ')}?` : ' See `bank banks`.'}`,
            );
        }

        const now = new Date();
        const seconds = Math.min(
            aspsp.maximum_consent_validity || DEFAULT_CONSENT_DAYS * 86400,
            MAX_CONSENT_DAYS * 86400,
        );
        // A minute short of the maximum: the bank measures from its own clock.
        const validUntil = new Date(now.getTime() + (seconds - 60) * 1000).toISOString();
        const state = randomUUID();
        const redirectUrl = this.container.resolve(UMBRA_BANK_REDIRECT_URL);
        const response = await this.client.post<{ url: string }>('/auth', {
            access: { valid_until: validUntil },
            aspsp: { name: aspsp.name, country: aspsp.country },
            state,
            redirect_url: redirectUrl,
            psu_type: this.business ? 'business' : 'personal',
            language: 'pl',
        });
        this.store.addAuthorization(state, aspsp.name, aspsp.country, validUntil, now);

        this.context.stdout.write(
            `Open and approve at ${aspsp.name} (consent until ${validUntil.slice(0, 10)}):\n${response.url}\n\n` +
                `The bank then opens ${redirectUrl}?code=… (the page may not load; that is fine). ` +
                'Copy the whole address from the bar and run:\n  bank session "<address>"\n',
        );
    }
}

class BankSessionCommand extends BankCommand {
    static override paths = [['bank', 'session']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Finish `bank connect`: turn the address the bank redirected to into access to the accounts',
        details: `
            Takes the whole redirect address (with code and state) or the code alone. Prints the accounts it
            gives access to, one line each: alias, bank, name, IBAN, currency. An empty list in restricted
            mode means the accounts are not linked to the application in the Control Panel.
        `,
        examples: [['After approving', 'bank session "https://localhost:8765/bank?state=…&code=…"']],
    });

    address = Option.String({ required: true });

    override async run() {
        let code = this.address;
        if (/^https?:\/\//.test(this.address)) {
            const url = new URL(this.address);
            const error = url.searchParams.get('error');
            if (error) {
                throw new UsageError(`The bank refused: ${error} ${url.searchParams.get('error_description') ?? ''}`);
            }
            const state = url.searchParams.get('state');
            if (state && !this.store.findAuthorization(state)) {
                throw new UsageError('This address answers no `bank connect` started here (unknown state).');
            }
            code = url.searchParams.get('code') ?? '';
        }
        if (!code) {
            throw new UsageError('No code in the address.');
        }

        const session = await this.client.post<AuthorizeSessionResponse>('/sessions', { code });
        const accounts = this.store.addSession(session, new Date());
        if (accounts.length === 0) {
            this.context.stdout.write(
                `${session.aspsp.name}: the session gives no account. In restricted mode only accounts linked to ` +
                    'the application in the Control Panel are returned ("Activate by linking accounts").\n',
            );
            return;
        }
        for (const account of accounts) {
            this.write([account.alias, account.aspsp_name, account.name ?? '', account.iban ?? '', account.currency ?? '']);
        }
        this.context.stdout.write(`Consent until ${session.access.valid_until.slice(0, 10)}. Now: bank sync\n`);
    }
}

class BankAccountsCommand extends BankCommand {
    static override paths = [['bank', 'accounts']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Connected accounts: balance, how long the consent lasts, last sync',
        details:
            'One line per account: alias, bank, name, IBAN, balance with currency, consent end and days left, ' +
            'last sync (`-` never), error of the last sync.',
    });

    override run() {
        const now = new Date();
        for (const account of this.store.listAccounts()) {
            this.write([
                account.alias,
                account.aspsp_name,
                account.name ?? '',
                account.iban ?? '',
                account.balance == null ? '-' : `${account.balance.toFixed(2)} ${account.balance_currency}`,
                account.session_id.startsWith(STATEMENT_SESSION_PREFIX)
                    ? 'statements'
                    : `${account.valid_until.slice(0, 10)} (${Math.max(0, Math.floor(consentDaysLeft(account, now)))} d)`,
                account.synced_at?.slice(0, 16) ?? '-',
                account.sync_error ?? '',
            ]);
        }
    }
}

class BankSyncCommand extends BankCommand {
    static override paths = [['bank', 'sync']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Bring new balances and transactions of every connected account into the bank file',
        details: `
            From some days before the newest booked transaction (late bookings), or the first time as far
            back as the bank gives. Pending transactions are replaced on every sync. Transfers to and from the
            person's own IBANs are marked \`internal\`. One line per account; a consent ending within 14 days
            is reported with the command that renews it. Exit code 1 when an account failed.
            PSD2 allows about 4 reads a day per account without the person present: sync once a day.
        `,
    });

    from = Option.String('--from', { description: 'Read from this date (YYYY-MM-DD) instead' });
    account = Option.String('--account', { description: 'Only this account alias' });

    override async run() {
        // Before the client: without a connected account there is nothing to read, and no key is needed yet.
        if (this.store.listAccounts().length === 0) {
            this.context.stdout.write('No connected account: start with `bank connect "<bank>"`.\n');
            return 0;
        }
        const only = this.account ? this.requireAccount(this.account).id : undefined;
        const lines = await syncBank(this.client, this.store, new Date(), { from: this.from, only });
        for (const line of lines) {
            this.write([line.alias, line.error ? `ERROR ${line.text}` : line.text]);
        }
        return lines.some(line => line.error) ? 1 : 0;
    }
}

class BankTransactionsCommand extends BankCommand {
    static override paths = [['bank', 'transactions']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Transactions from the bank file, newest first',
        details: `
            Reads the local file only (\`bank sync\` first for fresh data). One line per transaction: id, date,
            status (BOOK booked, PDNG pending), signed amount with currency (minus is money out), account
            alias, counterparty, description, category (\`-\` none), note.
        `,
        examples: [
            ['Did I pay the electricity bill?', 'bank transactions --search tauron --from 2026-11-01'],
            ['To categorize', 'bank transactions --uncategorized --limit 200'],
        ],
    });

    account = Option.String('--account', { description: 'Only this account alias' });
    from = Option.String('--from', { description: 'From this date, YYYY-MM-DD' });
    to = Option.String('--to', { description: 'To this date, YYYY-MM-DD' });
    search = Option.String('--search', { description: 'Text in counterparty, description or note' });
    category = Option.String('--category', { description: 'Only this category' });
    uncategorized = Option.Boolean('--uncategorized', false, { description: 'Only without a category' });
    min = Option.String('--min', { description: 'Absolute amount at least' });
    max = Option.String('--max', { description: 'Absolute amount at most' });
    limit = Option.String('--limit', '100', { description: 'At most this many lines' });

    override run() {
        const rows = this.store.listTransactions({
            accountId: this.account ? this.requireAccount(this.account).id : undefined,
            from: this.from,
            to: this.to,
            search: this.search,
            category: this.category,
            uncategorized: this.uncategorized,
            min: parseNumber(this.min, '--min'),
            max: parseNumber(this.max, '--max'),
            limit: parseNumber(this.limit, '--limit'),
        });
        for (const row of rows) {
            this.write([
                row.id,
                row.date,
                row.status,
                `${row.amount.toFixed(2)} ${row.currency}`,
                row.alias,
                row.counterparty ?? '',
                row.description ?? '',
                row.category ?? '-',
                row.note ?? '',
            ]);
        }
    }
}

class BankCategorizeCommand extends BankCommand {
    static override paths = [['bank', 'categorize']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Set the category (and optionally a note) of transactions',
        details: `
            The category is a lowercase slug (\`groceries\`, \`internal\`…); \`-\` clears it. A sync keeps it.
            Nothing is changed when an id does not exist.
        `,
        examples: [['Two grocery payments', 'bank categorize groceries 412 415 --note "Biedronka"']],
    });

    note = Option.String('--note', { description: 'A note kept with each transaction' });
    category = Option.String({ required: true });
    ids = Option.Rest({ required: 1 });

    override run() {
        if (this.category !== '-' && !CATEGORY.test(this.category)) {
            throw new UsageError('A category is a lowercase slug: letters, digits and dashes.');
        }
        const ids = this.ids.map(id => Number(id));
        if (ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
            throw new UsageError(`Not a transaction id: ${this.ids.join(' ')}`);
        }
        const missing = this.store.categorize(ids, this.category === '-' ? null : this.category, this.note);
        if (missing.length > 0) {
            throw new UsageError(`No transaction with id: ${missing.join(', ')}. Nothing was changed.`);
        }
        this.context.stdout.write(`${ids.length} transactions: ${this.category}\n`);
    }
}

class BankSummaryCommand extends BankCommand {
    static override paths = [['bank', 'summary']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Booked money out and in per category and currency over a period',
        details:
            'One line per category and currency: category (`?` none yet), currency, spent, received, count. ' +
            'Transfers between own accounts (`internal`) are left out unless --with-internal.',
        examples: [['November', 'bank summary --from 2026-11-01 --to 2026-11-30']],
    });

    from = Option.String('--from', { required: true, description: 'From this date, YYYY-MM-DD' });
    to = Option.String('--to', { required: true, description: 'To this date, YYYY-MM-DD' });
    withInternal = Option.Boolean('--with-internal', false);

    override run() {
        for (const row of this.store.summary(this.from, this.to, this.withInternal)) {
            this.write([row.category, row.currency, row.spent.toFixed(2), row.received.toFixed(2), row.count]);
        }
    }
}

/** The Revolut credit card's account in the bank file, fed by its monthly statements. */
const REVOLUT_CREDIT_ALIAS = 'revolut-credit';

class BankImportCommand extends BankCommand {
    static override paths = [['bank', 'import']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: "Import Revolut credit card statements (PDF) into the bank file",
        details: `
            Revolut does not share the credit card through open banking; its statement, mailed on the 1st
            (\`from:revolut.com "wyciąg z karty kredytowej"\`, attachment \`<date>_statement.pdf\`), lists every
            purchase, refund and repayment. Each file is read with \`pdftotext\` and checked: every row must move the
            running balance and the rows must add up to the statement's totals, else nothing from it is stored.
            Importing a statement again changes nothing. The account is \`${REVOLUT_CREDIT_ALIAS}\`; repayments are
            marked internal. One line per file: period, rows, purchases, repayments.
        `,
        examples: [['November', 'bank import ~/.cache/gmail-cli/attachments/<message-id>/2026-11-30_statement.pdf']],
    });

    files = Option.Rest({ required: 1 });

    override run() {
        const now = new Date();
        let failed = false;
        for (const file of this.files) {
            try {
                const pdf = Bun.spawnSync(['pdftotext', '-layout', file, '-']);
                if (pdf.exitCode !== 0) {
                    throw new Error(`pdftotext failed: ${pdf.stderr.toString().trim()}`);
                }
                const statement = parseRevolutCreditStatement(pdf.stdout.toString());
                const accountId = this.store.ensureStatementAccount(
                    REVOLUT_CREDIT_ALIAS,
                    'Revolut',
                    'Karta kredytowa Revolut',
                    'PLN',
                    now,
                );
                const stored = this.store.storeTransactions(accountId, toTransactions(statement), now);
                const last = statement.transactions.at(-1);
                const account = this.store.listAccounts().find(row => row.id === accountId);
                if (last && (!account?.balance_at || account.balance_at <= statement.to)) {
                    this.store.setBalance(accountId, [
                        {
                            balance_type: 'CLBD',
                            balance_amount: { amount: last.balance.toFixed(2), currency: 'PLN' },
                            reference_date: statement.to,
                        },
                    ]);
                }
                this.store.setSynced(accountId, now, null);
                this.write([
                    `${statement.from}..${statement.to}`,
                    `${statement.transactions.length} rows (${stored.added} new)`,
                    `purchases ${statement.totals.cardPayments.toFixed(2)} PLN`,
                    `repayments ${statement.totals.credits.toFixed(2)} PLN`,
                ]);
            } catch (error) {
                failed = true;
                this.write([file, `ERROR ${error instanceof Error ? error.message : String(error)}`]);
            }
        }
        this.store.markInternalTransfers();
        return failed ? 1 : 0;
    }
}

class BankReparseCommand extends BankCommand {
    static override paths = [['bank', 'reparse']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Re-read the stored transactions after the parsing changed, without asking the banks again',
        details: 'Recomputes counterparty, account, description and amounts from the raw JSON; categories and notes stay.',
    });

    override run() {
        const count = this.store.reparse();
        const internal = this.store.markInternalTransfers();
        this.context.stdout.write(`${count} transactions re-read, ${internal} newly marked internal\n`);
    }
}

function parseNumber(value: string | undefined, name: string): number | undefined {
    if (value === undefined) {
        return undefined;
    }
    const number = Number(value.replace(',', '.'));
    if (!Number.isFinite(number)) {
        throw new UsageError(`${name}: not a number`);
    }
    return number;
}

/**
 * `bank …`: the person's bank accounts through Enable Banking (PSD2, read-only): connect a bank, sync into the local
 * bank file, then query and categorize. Nothing here can move money.
 */
export function defineBankCommands(): CommandClass[] {
    return [
        BankBanksCommand,
        BankConnectCommand,
        BankSessionCommand,
        BankAccountsCommand,
        BankSyncCommand,
        BankTransactionsCommand,
        BankCategorizeCommand,
        BankSummaryCommand,
        BankImportCommand,
        BankReparseCommand,
    ];
}
