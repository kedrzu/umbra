import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { GmailClient } from '@nzyme/gmail-cli/defineGmailClient.js';
import { extractAttachments } from '@nzyme/gmail-cli/gmailContent.js';

import type { BankStore } from './BankStore.js';
import type { CreditStatement } from './revolutCreditStatement.js';
import { parseRevolutCreditStatement, toTransactions } from './revolutCreditStatement.js';

/** The Revolut credit card's account in the bank file, fed by its monthly statements. */
export const REVOLUT_CREDIT_ALIAS = 'revolut-credit';

/** The statement mails: sent on the 1st, with `<last day>_statement.pdf`. */
const STATEMENT_QUERY = 'from:no-reply@revolut.com "karty kredytowej" has:attachment filename:pdf';

export interface StatementImport {
    source: string;
    text: string;
    error: boolean;
}

/** Reads one statement PDF (`pdftotext -layout`) and stores it under {@link REVOLUT_CREDIT_ALIAS}. */
export function importStatementFile(store: BankStore, file: string, now: Date): CreditStatement & { added: number } {
    const pdf = Bun.spawnSync(['pdftotext', '-layout', file, '-']);
    if (pdf.exitCode !== 0) {
        throw new Error(`pdftotext failed: ${pdf.stderr.toString().trim()}`);
    }
    const statement = parseRevolutCreditStatement(pdf.stdout.toString());
    const accountId = store.ensureStatementAccount(REVOLUT_CREDIT_ALIAS, 'Revolut', 'Karta kredytowa Revolut', 'PLN', now);
    const stored = store.storeTransactions(accountId, toTransactions(statement), now);

    const last = statement.transactions.at(-1);
    const account = store.listAccounts().find(row => row.id === accountId);
    if (last && (!account?.balance_at || account.balance_at <= statement.to)) {
        store.setBalance(accountId, [
            {
                balance_type: 'CLBD',
                balance_amount: { amount: last.balance.toFixed(2), currency: 'PLN' },
                reference_date: statement.to,
            },
        ]);
    }
    store.setSynced(accountId, now, null);
    return { ...statement, added: stored.added };
}

/**
 * Imports every Revolut credit card statement in the mailbox not imported before, so none is missed even when no one
 * reads the mail. A message whose statement fails the checks is reported and tried again on the next run.
 */
export async function importRevolutStatementsFromGmail(
    client: GmailClient,
    store: BankStore,
    now: Date,
): Promise<StatementImport[]> {
    const { gmail, call } = client;
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
        const page = await gmail.users.messages.list({ userId: 'me', q: STATEMENT_QUERY, pageToken }, call);
        ids.push(...(page.data.messages ?? []).map(message => message.id ?? '').filter(Boolean));
        pageToken = page.data.nextPageToken ?? undefined;
    } while (pageToken);

    const results: StatementImport[] = [];
    for (const id of ids.reverse()) {
        if (store.isStatementImported(id)) {
            continue;
        }
        const dir = mkdtempSync(join(tmpdir(), 'umbra-statement-'));
        try {
            const message = await gmail.users.messages.get({ userId: 'me', id, format: 'full' }, call);
            const attachment = extractAttachments(message.data.payload ?? {}).find(part =>
                /statement\.pdf$/i.test(part.filename),
            );
            if (!attachment) {
                continue;
            }
            const body = await gmail.users.messages.attachments.get(
                { userId: 'me', messageId: id, id: attachment.gmailId },
                call,
            );
            const file = join(dir, 'statement.pdf');
            writeFileSync(file, Buffer.from(body.data.data ?? '', 'base64url'));
            const statement = importStatementFile(store, file, now);
            const accountId = store.listAccounts().find(row => row.alias === REVOLUT_CREDIT_ALIAS)?.id ?? '';
            store.recordStatement(id, accountId, statement.from, statement.to, statement.transactions.length, now);
            results.push({
                source: `${REVOLUT_CREDIT_ALIAS} ${statement.to.slice(0, 7)}`,
                text: `statement imported: ${statement.transactions.length} rows (${statement.added} new)`,
                error: false,
            });
        } catch (error) {
            results.push({
                source: `gmail ${id}`,
                text: `Revolut statement not imported: ${error instanceof Error ? error.message : String(error)}`,
                error: true,
            });
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    }
    return results;
}

/**
 * Whether last month's statement is missing: it comes on the 1st, so from the 3rd on, an account whose newest
 * statement ends before the last day of the previous month is behind.
 */
export function missingStatement(latestEnd: string | undefined, now: Date): string | undefined {
    if (now.getUTCDate() < 3) {
        return undefined;
    }
    const lastMonthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).toISOString().slice(0, 10);
    if (latestEnd && latestEnd >= lastMonthEnd) {
        return undefined;
    }
    return `no credit card statement for the month ending ${lastMonthEnd} (newest: ${latestEnd ?? 'none'}); check Revolut's mail`;
}
