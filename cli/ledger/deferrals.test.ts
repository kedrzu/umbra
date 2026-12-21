import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { defineLedgerCommands } from '@nzyme/assistant/ledger/defineLedgerCommands.js';
import { LedgerClock } from '@nzyme/assistant/ledger/LedgerClock.js';
import { LedgerDatabasePath } from '@nzyme/assistant/ledger/LedgerDatabase.js';
import { LedgerDeferrals } from '@nzyme/assistant/ledger/LedgerDeferrals.js';
import { LedgerItems } from '@nzyme/assistant/ledger/LedgerItems.js';
import { runCommands } from '@nzyme/cli-core/__fixtures__/runCommands.js';
import type { GmailClient } from '@nzyme/gmail-cli/defineGmailClient.js';
import { createContainer } from '@nzyme/ioc/Container.js';

import { UmbraGmail } from '../UmbraGmail.js';

import { decideExpiry, GmailDeferralHandler } from './GmailDeferralHandler.js';
import { openGmailMailbox } from './openGmailMailbox.js';

const ARRIVED = new Date('2026-12-01T10:00:00Z');
const NOW = new Date('2026-12-21T08:00:00Z');
const HOUR = 3_600_000;

let dir: string;
beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'umbra-defer-'));
});
afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

interface FakeMessage {
    internalDate: string;
    labelIds: string[];
}

/** Gmail with these threads, each one message that arrived at ARRIVED under the labels given. */
function fakeGmail(threads: Record<string, string[] | Error>) {
    const labels = [
        { id: 'BIN', name: 'Auto/Kosz' },
        { id: 'OUT', name: 'Auto/Archiwizacja' },
    ];
    const messages = new Map<string, FakeMessage[]>();
    for (const [id, labelIds] of Object.entries(threads)) {
        if (!(labelIds instanceof Error)) {
            messages.set(id, [{ internalDate: String(ARRIVED.getTime()), labelIds }]);
        }
    }
    const modified: string[] = [];
    const client = {
        call: {},
        gmail: {
            users: {
                labels: { list: () => Promise.resolve({ data: { labels } }) },
                threads: {
                    get: ({ id }: { id: string }) => {
                        const failure = threads[id];
                        return failure instanceof Error
                            ? Promise.reject(failure)
                            : Promise.resolve({ data: { messages: messages.get(id) } });
                    },
                    modify: ({
                        id,
                        requestBody,
                    }: {
                        id: string;
                        requestBody: { addLabelIds: string[]; removeLabelIds: string[] };
                    }) => {
                        modified.push(id);
                        for (const message of messages.get(id) ?? []) {
                            message.labelIds = [
                                ...message.labelIds.filter(label => !requestBody.removeLabelIds.includes(label)),
                                ...requestBody.addLabelIds,
                            ];
                        }
                        return Promise.resolve({});
                    },
                },
            },
        },
    } as unknown as GmailClient;
    return { client, messages, modified };
}

/** A temp ledger with one processed item per place; a place given again is a mail an hour later in its thread. */
function openLedger(places: string[], source = 'gmail') {
    let signIn: () => Promise<GmailClient>;
    const container = createContainer({
        // `UmbraGmail` lives in each command's own container, so the fake goes there.
        createChild: scope => {
            const child = createContainer({ parent: container, scope });
            child.set(UmbraGmail, { authorize: () => signIn() });
            return child;
        },
    });
    container.set(LedgerDatabasePath, join(dir, 'ledger.sqlite'));
    container.set(LedgerClock, () => NOW);
    const items = container.resolve(LedgerItems);
    const ids = places.map(
        (place, index) =>
            items.record({
                source,
                sourceId: `m${index}`,
                place,
                placeName: place,
                title: `Mail ${index}`,
                happenedAt: new Date(ARRIVED.getTime() + (places.indexOf(place) === index ? 0 : HOUR)),
                syncedAt: ARRIVED,
            }).item.id,
    );
    items.markProcessed(ids, { outcome: 'archived', outcomeLink: null, told: true, at: ARRIVED });
    const deferrals = container.resolve(LedgerDeferrals);

    /** Runs `ledger …` as umbra does, with `client` as its Gmail. */
    async function run(client: GmailClient | null, ...args: string[]) {
        signIn = () => (client ? Promise.resolve(client) : Promise.reject(new Error('must not sign in')));
        const { exitCode, stdout } = await runCommands({
            commands: defineLedgerCommands({ sources: [], deferralHandler: GmailDeferralHandler }),
            args: ['ledger', ...args],
            container,
        });
        const lines = stdout.split('\n').filter(Boolean);
        return { code: exitCode, results: lines.map(line => line.split('\t')[1]) };
    }

    return { items, deferrals, ids: ids.map(String), run };
}

test('only an unchanged thread under exactly one Auto label skips the agent', () => {
    const decide = (labels: string[], newestAt = ARRIVED.getTime()) => decideExpiry({ labels, newestAt }, ARRIVED).result;
    expect(decide(['INBOX', 'Auto/Kosz'])).toBe('trash');
    expect(decide(['INBOX', 'Auto/Archiwizacja'])).toBe('archive');
    expect(decide(['INBOX', 'Security'])).toBe('review');
    expect(decide(['Auto/Kosz', 'Auto/Archiwizacja'])).toBe('review');
    expect(decide(['Auto/Kosz', 'STARRED'])).toBe('review');
    expect(decide(['Auto/Kosz'], ARRIVED.getTime() + 1)).toBe('review');
    expect(decide(['Auto/Kosz', 'TRASH'])).toBe('gone');
    expect(decideExpiry(null, ARRIVED).result).toBe('gone');
});

test('deferring labels the thread, and on the day the label decides', async () => {
    const gmail = fakeGmail({ bin: ['INBOX'], out: ['INBOX'], kept: ['INBOX'] });
    const { items, deferrals, ids, run } = openLedger(['bin', 'out', 'kept']);
    await run(gmail.client, 'defer', ids[0]!, '--days', '7', '--then', 'trash');
    await run(gmail.client, 'defer', ids[1]!, ids[2]!, '--until', '2026-12-10', '--then', 'archive');
    expect(gmail.messages.get('bin')?.[0]?.labelIds).toEqual(['INBOX', 'BIN']);
    // The person takes the label off in Gmail.
    gmail.messages.get('kept')![0]!.labelIds = ['INBOX'];

    const dryRun = await run(gmail.client, 'expire', '--dry-run');
    expect(dryRun.results).toEqual(['trash', 'archive', 'review']);
    expect(deferrals.listOpen()).toHaveLength(3);
    expect(gmail.modified).toHaveLength(3);

    const { code, results } = await run(gmail.client, 'expire');
    expect(code).toBe(0);
    expect(results).toEqual(['trash', 'archive', 'review']);
    expect(gmail.messages.get('bin')?.[0]?.labelIds).toEqual(['INBOX', 'TRASH']);
    expect(gmail.messages.get('out')?.[0]?.labelIds).toEqual([]);
    expect(gmail.messages.get('kept')?.[0]?.labelIds).toEqual(['INBOX']);
    expect(items.list({ state: 'new', limit: 10 }).items.map(item => String(item.id))).toEqual([ids[2]!]);
});

test('two mails of one thread deferred together are both done, the thread moved once', async () => {
    const gmail = fakeGmail({ talk: ['INBOX'] });
    gmail.messages.get('talk')!.push({ internalDate: String(ARRIVED.getTime() + HOUR), labelIds: ['INBOX'] });
    const { items, deferrals, ids, run } = openLedger(['talk', 'talk']);
    await run(gmail.client, 'defer', ...ids, '--until', '2026-12-10', '--then', 'archive');
    gmail.modified.length = 0;

    expect((await run(gmail.client, 'expire')).results).toEqual(['archive', 'archive']);
    expect(gmail.modified).toEqual(['talk']);
    expect(deferrals.listOpen()).toEqual([]);
    expect(items.list({ state: 'new', limit: 10 }).total).toBe(0);
});

test('one that fails stays deferred and the rest go on', async () => {
    const gmail = fakeGmail({ broken: new Error('quota'), bin: ['INBOX'] });
    const { deferrals, ids, run } = openLedger(['broken', 'bin']);
    await run(gmail.client, 'defer', ...ids, '--days', '7', '--then', 'trash');

    const { code, results } = await run(gmail.client, 'expire');
    expect(code).toBe(1);
    expect(results).toEqual(['FAILED', 'trash']);
    expect(deferrals.listOpen().map(row => String(row.item.id))).toEqual([ids[0]!]);
});

test('an item that is not a mail comes back without signing in to Gmail, and cannot be trashed', async () => {
    const { items, ids, run } = openLedger(['chat'], 'whatsapp');
    expect((await run(null, 'defer', ids[0]!, '--days', '7', '--then', 'trash')).code).toBe(1);
    await run(null, 'defer', ids[0]!, '--days', '7');
    expect((await run(null, 'expire')).results).toEqual(['review']);
    expect(items.list({ state: 'new', limit: 10 }).items.map(item => String(item.id))).toEqual(ids);
});

test('the Gmail mailbox ignores drafts, reads label names and writes only the labels it owns', async () => {
    const modified: unknown[] = [];
    const client = {
        call: {},
        gmail: {
            users: {
                labels: {
                    list: () =>
                        Promise.resolve({
                            data: {
                                labels: [
                                    { id: 'L1', name: 'Auto/Kosz' },
                                    { id: 'L2', name: 'Auto/Archiwizacja' },
                                ],
                            },
                        }),
                },
                threads: {
                    get: ({ id }: { id: string }) =>
                        id === 'missing'
                            ? Promise.reject(Object.assign(new Error('gone'), { status: 404 }))
                            : Promise.resolve({
                                  data: {
                                      messages: [
                                          { internalDate: '100', labelIds: ['L1', 'INBOX'] },
                                          { internalDate: '900', labelIds: ['DRAFT'] },
                                      ],
                                  },
                              }),
                    modify: ({ id, requestBody }: { id: string; requestBody: unknown }) => {
                        modified.push([id, requestBody]);
                        return Promise.resolve({});
                    },
                },
            },
        },
    } as unknown as GmailClient;

    const mailbox = await openGmailMailbox(client);
    expect(await mailbox.read('t')).toEqual({ labels: ['Auto/Kosz', 'INBOX'], newestAt: 100 });
    expect(await mailbox.read('missing')).toBeNull();
    await mailbox.apply('t', 'trash');
    await mailbox.apply('t', 'archive');
    await mailbox.setAction('t', 'archive');
    expect(modified).toEqual([
        ['t', { addLabelIds: ['TRASH'], removeLabelIds: ['L1', 'L2'] }],
        ['t', { addLabelIds: [], removeLabelIds: ['INBOX', 'L1', 'L2'] }],
        ['t', { addLabelIds: ['L2'], removeLabelIds: ['L1'] }],
    ]);
});

test('a missing Auto label is created once for all the threads of a command', async () => {
    const created: string[] = [];
    const added: unknown[] = [];
    const client = {
        call: {},
        gmail: {
            users: {
                labels: {
                    list: () => Promise.resolve({ data: { labels: [] } }),
                    create: ({ requestBody }: { requestBody: { name: string } }) => {
                        created.push(requestBody.name);
                        return Promise.resolve({ data: { id: 'NEW', name: requestBody.name } });
                    },
                },
                threads: {
                    modify: ({ requestBody }: { requestBody: { addLabelIds: string[] } }) => {
                        added.push(requestBody.addLabelIds);
                        return Promise.resolve({});
                    },
                },
            },
        },
    } as unknown as GmailClient;

    const mailbox = await openGmailMailbox(client);
    await mailbox.setAction('a', 'trash');
    await mailbox.setAction('b', 'trash');
    expect(created).toEqual(['Auto/Kosz']);
    expect(added).toEqual([['NEW'], ['NEW']]);
});
