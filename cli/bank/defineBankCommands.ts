import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';
import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

import { PERSONAL_GMAIL, UmbraGmail } from '../UmbraGmail.js';

import type { AccountRow } from './BankStore.js';
import { STATEMENT_SESSION_PREFIX, UmbraBankStore } from './BankStore.js';
import { CATEGORIES, categoryLabel, isCategory } from './categories.js';
import type { Aspsp, AuthorizeSessionResponse } from './EnableBanking.js';
import { EnableBanking } from './EnableBanking.js';
import { exportFinance } from './exportFinance.js';
import {
    importRevolutStatementsFromGmail,
    importStatementFile,
    missingStatement,
    REVOLUT_CREDIT_ALIAS,
} from './importRevolutStatements.js';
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

/** The vault folder the person reads their money in (`bank export`): `<repo>/obsidian/Finanse`. */
export const UMBRA_FINANCE_DIR = defineEnvVariable('UMBRA_FINANCE_DIR', {
    default: () => join(import.meta.dir, '..', '..', 'obsidian', 'Finanse'),
});

const CATEGORY_LIST = Object.keys(CATEGORIES).join(', ');

function checkCategory(value: string) {
    if (!isCategory(value)) {
        throw new UsageError(`Unknown category "${value}". Categories: ${CATEGORY_LIST}`);
    }
}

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
        description: 'Bring in everything new: accounts through the API, credit card statements from Gmail',
        details: `
            The whole ingest, run once a day. Accounts: from some days before the newest booked transaction
            (late bookings), or the first time as far back as the bank gives; pending ones are replaced on every
            sync. Then every Revolut credit card statement in the personal mailbox not imported yet (\`bank import\`),
            and a warning from the 3rd of a month when last month's is missing. Then own transfers are marked
            \`internal\` and the rules categorize what is new. One line per account and statement; a consent ending
            within 14 days is reported with the command that renews it. Exit code 1 when something failed.
            PSD2 allows about 4 reads a day per account without the person present.
        `,
    });

    from = Option.String('--from', { description: 'Read from this date (YYYY-MM-DD) instead' });
    account = Option.String('--account', { description: 'Only this account alias (no statements)' });
    gmail = Option.Boolean('--gmail', true, { description: 'Import credit card statements from Gmail (--no-gmail skips)' });

    override async run() {
        const now = new Date();
        const lines: { alias: string; text: string; error: boolean }[] = [];
        const apiAccounts = this.store.listAccounts().filter(row => !row.session_id.startsWith(STATEMENT_SESSION_PREFIX));
        if (apiAccounts.length === 0) {
            this.context.stdout.write('No connected account: start with `bank connect "<bank>"`.\n');
        } else {
            const only = this.account ? this.requireAccount(this.account).id : undefined;
            lines.push(...(await syncBank(this.client, this.store, now, { from: this.from, only })));
        }

        if (this.gmail && !this.account) {
            try {
                const client = await this.container.resolve(UmbraGmail).authorize(PERSONAL_GMAIL);
                lines.push(
                    ...(await importRevolutStatementsFromGmail(client, this.store, now)).map(result => ({
                        alias: result.source,
                        text: result.text,
                        error: result.error,
                    })),
                );
            } catch (error) {
                lines.push({
                    alias: 'gmail',
                    text: `statements not checked: ${error instanceof Error ? error.message : String(error)}`,
                    error: true,
                });
            }
            const card = this.store.listAccounts().find(row => row.alias === REVOLUT_CREDIT_ALIAS);
            const missing = card && missingStatement(this.store.latestStatementEnd(card.id), now);
            if (missing) {
                lines.push({ alias: REVOLUT_CREDIT_ALIAS, text: missing, error: true });
            }
        }

        this.store.markInternalTransfers();
        const categorized = this.store.applyRules();
        if (categorized > 0) {
            lines.push({ alias: '*', text: `${categorized} transactions categorized by the rules`, error: false });
        }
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
            alias, counterparty, description, category (\`-\` none) with who set it (\`rule:<id>\`, \`manual\`,
            \`internal\`), note.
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
                row.category ? `${row.category} (${row.category_source ?? '?'})` : '-',
                row.note ?? '',
            ]);
        }
    }
}

class BankCategorizeCommand extends BankCommand {
    static override paths = [['bank', 'categorize']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Set the category (and optionally a note) of transactions by hand',
        details: `
            For a one-off the rules cannot know (a transfer to a person, a merchant seen once); a counterparty that
            comes back gets a rule instead (\`bank rule add\`). A category set here wins over the rules; \`-\`
            clears it and hands the transaction back to them. Nothing is changed when an id does not exist.
        `,
        examples: [['Two transfers', 'bank categorize friends 412 415 --note "wyjazd w Tatry"']],
    });

    note = Option.String('--note', { description: 'A note kept with each transaction' });
    category = Option.String({ required: true });
    ids = Option.Rest({ required: 1 });

    override run() {
        if (this.category !== '-') {
            checkCategory(this.category);
        }
        const ids = this.ids.map(id => Number(id));
        if (ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
            throw new UsageError(`Not a transaction id: ${this.ids.join(' ')}`);
        }
        const missing = this.store.categorize(ids, this.category === '-' ? null : this.category, this.note);
        if (missing.length > 0) {
            throw new UsageError(`No transaction with id: ${missing.join(', ')}. Nothing was changed.`);
        }
        if (this.category === '-') {
            this.store.applyRules();
        }
        this.context.stdout.write(`${ids.length} transactions: ${this.category}\n`);
    }
}

class BankCategoriesCommand extends BankCommand {
    static override paths = [['bank', 'categories']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'The categories: slug and the label the person reads',
    });

    override run() {
        for (const [slug, label] of Object.entries(CATEGORIES)) {
            this.write([slug, label]);
        }
    }
}

class BankRulesCommand extends BankCommand {
    static override paths = [['bank', 'rules']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'The categorization rules, with how many transactions each one categorizes',
        details: 'One line per rule: id, category, pattern, transactions it categorizes now, note.',
    });

    override run() {
        for (const rule of this.store.listRules()) {
            this.write([rule.id, rule.category, rule.pattern, rule.matches, rule.note ?? '']);
        }
    }
}

class BankRuleAddCommand extends BankCommand {
    static override paths = [['bank', 'rule', 'add']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Add a rule: transactions whose counterparty or description match go to a category',
        details: `
            The pattern is a case-insensitive regular expression tried on "<counterparty> | <description>"; of the
            rules that match, the one matching the longest text wins, so a narrower rule ("witold.*telefon") beats
            a broader one ("witold"). Applied at once to everything not categorized by hand or marked
            internal, and on every sync. Prints the rule id and how many transactions it categorizes.
        `,
        examples: [
            ['Every Lidl', 'bank rule add groceries "\\blidl\\b"'],
            ['Spotify paid to a family member', 'bank rule add subscriptions "Słodyczka.*Spotify" --note "rodzinny plan"'],
        ],
    });

    note = Option.String('--note', { description: 'Why, for whoever reads the rules later' });
    category = Option.String({ required: true });
    pattern = Option.String({ required: true });

    override run() {
        checkCategory(this.category);
        try {
            new RegExp(this.pattern, 'iu');
        } catch (error) {
            throw new UsageError(`Not a regular expression: ${error instanceof Error ? error.message : String(error)}`);
        }
        const id = this.store.addRule(this.pattern, this.category, this.note, new Date());
        this.store.applyRules();
        const matches = this.store.listRules().find(rule => rule.id === id)?.matches ?? 0;
        this.context.stdout.write(`rule ${id}: ${this.category} ← /${this.pattern}/i, ${matches} transactions\n`);
    }
}

class BankRuleRemoveCommand extends BankCommand {
    static override paths = [['bank', 'rule', 'remove']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Remove a rule; what it categorized goes back to the other rules',
    });

    id = Option.String({ required: true });

    override run() {
        if (!this.store.removeRule(Number(this.id))) {
            throw new UsageError(`No rule ${this.id}`);
        }
        this.context.stdout.write(`rule ${this.id} removed\n`);
    }
}

class BankSummaryCommand extends BankCommand {
    static override paths = [['bank', 'summary']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Booked money out and in per category and currency over a period',
        details:
            'One line per category and currency: category, label, currency, spent, received, count. ' +
            'Transfers between own accounts (`internal`) are left out unless --with-internal.',
        examples: [['November', 'bank summary --from 2026-11-01 --to 2026-11-30']],
    });

    from = Option.String('--from', { required: true, description: 'From this date, YYYY-MM-DD' });
    to = Option.String('--to', { required: true, description: 'To this date, YYYY-MM-DD' });
    withInternal = Option.Boolean('--with-internal', false);

    override run() {
        for (const row of this.store.summary(this.from, this.to, this.withInternal)) {
            const category = row.category === '?' ? null : row.category;
            this.write([
                row.category,
                categoryLabel(category),
                row.currency,
                row.spent.toFixed(2),
                row.received.toFixed(2),
                row.count,
            ]);
        }
    }
}

class BankImportCommand extends BankCommand {
    static override paths = [['bank', 'import']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Import Revolut credit card statements (PDF files) into the bank file',
        details: `
            \`bank sync\` imports the statements from Gmail by itself; this is for a PDF from elsewhere (an older
            statement downloaded from the app). Each file is read with \`pdftotext\` and checked: every row must
            move the running balance and the rows must add up to the statement's totals, else nothing from it is
            stored. Importing a statement again changes nothing. The account is \`${REVOLUT_CREDIT_ALIAS}\`.
            One line per file: period, rows, purchases, repayments.
        `,
        examples: [['A downloaded statement', 'bank import ~/Downloads/2026-05-31_statement.pdf']],
    });

    files = Option.Rest({ required: 1 });

    override run() {
        const now = new Date();
        let failed = false;
        for (const file of this.files) {
            try {
                const statement = importStatementFile(this.store, file, now);
                this.write([
                    `${statement.from}..${statement.to}`,
                    `${statement.transactions.length} rows (${statement.added} new)`,
                    `purchases ${statement.totals.cardPayments.toFixed(2)} PLN`,
                    `repayments ${statement.totals.credits.toFixed(2)} PLN`,
                ]);
            } catch (error) {
                failed = true;
                this.write([file, `ERROR ${error instanceof Error ? error.message : String(error)}`]);
            }
        }
        this.store.markInternalTransfers();
        this.store.applyRules();
        return failed ? 1 : 0;
    }
}

class BankExportCommand extends BankCommand {
    static override paths = [['bank', 'export']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: "Write the person's transactions into the vault (Finanse/)",
        details: `
            Every booked transaction but own transfers: \`Wydatki.csv\` (one list), \`Wydatki/<YYYY-MM>.md\` (a
            month: totals per category, then its transactions) and \`Finanse.md\` (months and categories at a
            glance). Generated from the bank file: a file changes only when its content does. Prints what changed.
        `,
    });

    dir = Option.String('--dir', { description: 'The folder, instead of the vault\'s Finanse/' });

    override run() {
        const dir = this.dir ?? this.container.resolve(UMBRA_FINANCE_DIR);
        const written = exportFinance(this.store.listForExport(), dir, new Date());
        this.context.stdout.write(
            written.length === 0 ? `${dir}: nothing changed\n` : `${dir}: ${written.join(', ')}\n`,
        );
    }
}

class BankReparseCommand extends BankCommand {
    static override paths = [['bank', 'reparse']];
    static override usage = Command.Usage({
        category: 'Bank',
        description: 'Re-read the stored transactions after the parsing changed, without asking the banks again',
        details:
            'Recomputes counterparty, account, description and amounts from the raw JSON, then marks own ' +
            'transfers and applies the rules; categories set by hand and notes stay.',
    });

    override run() {
        const count = this.store.reparse();
        const internal = this.store.markInternalTransfers();
        const categorized = this.store.applyRules();
        this.context.stdout.write(
            `${count} transactions re-read, ${internal} newly marked internal, ${categorized} changed by the rules\n`,
        );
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
 * `bank …`: the person's bank accounts through Enable Banking (PSD2, read-only) and the Revolut credit card from its
 * statements: connect a bank, sync everything into the local bank file, categorize by rules, export to the vault.
 * Nothing here can move money.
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
        BankCategoriesCommand,
        BankRulesCommand,
        BankRuleAddCommand,
        BankRuleRemoveCommand,
        BankSummaryCommand,
        BankImportCommand,
        BankExportCommand,
        BankReparseCommand,
    ];
}
