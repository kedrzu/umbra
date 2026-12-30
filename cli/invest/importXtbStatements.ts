import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { GmailClient } from '@nzyme/gmail-cli/defineGmailClient.js';
import { extractAttachments } from '@nzyme/gmail-cli/gmailContent.js';

import type { InvestStore } from './InvestStore.js';
import type { XtbPdfReader } from './XtbPdf.js';
import { parseXtbStatement } from './xtbStatement.js';

/** `in:anywhere`: a filter or a cleanup may have moved a statement to the Trash. */
const STATEMENT_QUERY =
    'in:anywhere {from:quarterlystatements@mail.xtb.com from:dailystatements@mail.xtb.com} has:attachment filename:pdf';

export interface StatementImport {
    text: string;
    error: boolean;
}

/** Imports every quarterly and daily XTB statement not read before; one that fails is tried again next time. */
export async function importXtbStatements(
    { gmail, call }: GmailClient,
    store: InvestStore,
    readPdf: XtbPdfReader,
): Promise<StatementImport[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
        const page = await gmail.users.messages.list({ userId: 'me', q: STATEMENT_QUERY, pageToken }, call);
        ids.push(...(page.data.messages ?? []).map(message => message.id ?? '').filter(Boolean));
        pageToken = page.data.nextPageToken ?? undefined;
    } while (pageToken);

    const results: StatementImport[] = [];
    const dir = mkdtempSync(join(tmpdir(), 'umbra-xtb-'));
    try {
        for (const id of ids.reverse().filter(id => !store.isImported(id))) {
            try {
                const message = await gmail.users.messages.get({ userId: 'me', id, format: 'full' }, call);
                const attachment = extractAttachments(message.data.payload ?? {}).find(part =>
                    /Statement\.pdf$/i.test(part.filename),
                );
                if (!attachment) {
                    throw new Error('no statement attached');
                }
                const body = await gmail.users.messages.attachments.get(
                    { userId: 'me', messageId: id, id: attachment.gmailId },
                    call,
                );
                const file = join(dir, `${id}.pdf`);
                writeFileSync(file, Buffer.from(body.data.data ?? '', 'base64url'));
                const statement = parseXtbStatement(readPdf(file));
                store.storeStatement(id, statement);
                const { kind, account, date, holdings, orders } = statement;
                const rows = kind === 'daily' ? `${orders.length} order rows` : `${holdings.length} holding rows`;
                results.push({ text: `${account} ${date} ${kind}: ${rows}`, error: false });
            } catch (error) {
                results.push({ text: `gmail ${id}: ${error instanceof Error ? error.message : error}`, error: true });
            }
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    return results;
}
