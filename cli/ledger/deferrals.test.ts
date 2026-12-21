import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { LedgerDatabasePath } from '@nzyme/assistant/ledger/LedgerDatabase.js';
import { LedgerItems } from '@nzyme/assistant/ledger/LedgerItems.js';
import type { GmailClient } from '@nzyme/gmail-cli/defineGmailClient.js';
import { createContainer } from '@nzyme/ioc/Container.js';

import type { Deferral } from './DeferralStore.js';
import { DeferralStore, parseLocalDay } from './DeferralStore.js';
import type { AutoAction, DeferredThread } from './expireDeferrals.js';
import { decideExpiry, expireDeferrals } from './expireDeferrals.js';
import { openGmailMailbox } from './openGmailMailbox.js';

const ARRIVED = new Date('2026-12-01T10:00:00Z');
const DUE = new Date('2026-12-08T00:00:00Z');
const NOW = new Date('2026-12-21T08:00:00Z');

let dir: string;
beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'umbra-defer-'));
});
afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

/** A ledger in a temp file with one processed item per thread, each deferred until DUE. */
function seed(threads: string[], source = 'gmail') {
    const container = createContainer();
    container.set(LedgerDatabasePath, join(dir, 'ledger.sqlite'));
    const items = container.resolve(LedgerItems);
    const store = container.resolve(DeferralStore);
    const ids = threads.map(
        place =>
            items.record({
                source,
                sourceId: `m-${place}`,
                place,
                placeName: place,
                title: `Mail ${place}`,
                happenedAt: ARRIVED,
                syncedAt: ARRIVED,
            }).item.id,
    );
    items.markProcessed(ids, { outcome: 'archived', outcomeLink: null, told: true, at: ARRIVED });
    for (const itemId of ids) {
        store.defer({ itemId, until: DUE, note: null, at: ARRIVED });
    }
    return { items, store, ids };
}

function thread(labels: string[], newestAt = ARRIVED.getTime()): DeferredThread {
    return { labels, newestAt };
}

function fakeMailbox(threads: Record<string, DeferredThread | Error>) {
    const applied: [string, AutoAction][] = [];
    return {
        applied,
        open: () =>
            Promise.resolve({
                read: (id: string) => {
                    const found = threads[id] ?? null;
                    return found instanceof Error ? Promise.reject(found) : Promise.resolve(found);
                },
                apply: (id: string, action: AutoAction) => {
                    applied.push([id, action]);
                    return Promise.resolve();
                },
            }),
    };
}

const DEFERRAL: Deferral = {
    id: 1,
    itemId: 1,
    until: DUE.getTime(),
    note: null,
    source: 'gmail',
    place: 't',
    title: 'Mail',
    happenedAt: ARRIVED.getTime(),
};

test('only an unchanged thread under exactly one Auto label skips the agent', () => {
    const decide = (found: DeferredThread | null) => decideExpiry(DEFERRAL, found).result;
    expect(decide(thread(['INBOX', 'Auto/Kosz']))).toBe('trash');
    expect(decide(thread(['INBOX', 'Auto/Archiwizacja']))).toBe('archive');
    expect(decide(thread(['INBOX', 'Security']))).toBe('review');
    expect(decide(thread(['Auto/Kosz', 'Auto/Archiwizacja']))).toBe('review');
    expect(decide(thread(['Auto/Kosz', 'STARRED']))).toBe('review');
    expect(decide(thread(['Auto/Kosz'], ARRIVED.getTime() + 1))).toBe('review');
    expect(decide(thread(['Auto/Kosz', 'TRASH']))).toBe('gone');
    expect(decide(null)).toBe('gone');
    expect(decideExpiry({ ...DEFERRAL, source: 'whatsapp' }, null).result).toBe('review');
});

test('expired mail is moved, and what has no label comes back to the queue as new', async () => {
    const { items, store, ids } = seed(['bin', 'archive', 'read']);
    items.link({ ids: [ids[2]!], matter: 'Sprawy/Test.md', at: ARRIVED });
    const mailbox = fakeMailbox({
        bin: thread(['Auto/Kosz']),
        archive: thread(['Auto/Archiwizacja']),
        read: thread(['INBOX']),
    });

    const failed = await expireDeferrals({
        expired: store.listExpired(NOW),
        openMailbox: mailbox.open,
        finish: (deferral, result) => store.finish(deferral, result, NOW),
        report: () => {},
    });

    expect(failed).toBe(0);
    expect(mailbox.applied).toEqual([
        ['bin', 'trash'],
        ['archive', 'archive'],
    ]);
    expect(items.list({ state: 'new', limit: 10 }).items.map(item => item.id)).toEqual([ids[2]!]);
    expect(items.get(ids[2]!)?.matters).toEqual(['Sprawy/Test.md']);
    expect(store.listOpen()).toEqual([]);
});

test('a dry run changes neither the mail nor the ledger', async () => {
    const { items, store } = seed(['bin', 'read']);
    const mailbox = fakeMailbox({ bin: thread(['Auto/Kosz']), read: thread([]) });
    const reported: string[] = [];

    await expireDeferrals({
        expired: store.listExpired(NOW),
        openMailbox: mailbox.open,
        report: (_, decision) => reported.push('error' in decision ? 'error' : decision.result),
    });

    expect(reported).toEqual(['trash', 'review']);
    expect(mailbox.applied).toEqual([]);
    expect(store.listOpen()).toHaveLength(2);
    expect(items.list({ state: 'new', limit: 10 }).total).toBe(0);
});

test('one that fails stays deferred and the rest go on', async () => {
    const { store, ids } = seed(['broken', 'bin']);
    const mailbox = fakeMailbox({ broken: new Error('quota'), bin: thread(['Auto/Kosz']) });

    const failed = await expireDeferrals({
        expired: store.listExpired(NOW),
        openMailbox: mailbox.open,
        finish: (deferral, result) => store.finish(deferral, result, NOW),
        report: () => {},
    });

    expect(failed).toBe(1);
    expect(mailbox.applied).toEqual([['bin', 'trash']]);
    expect(store.listOpen().map(row => row.itemId)).toEqual([ids[0]!]);
});

test('an item that is not a mail comes back without opening the mailbox', async () => {
    const { items, store, ids } = seed(['chat'], 'whatsapp');
    await expireDeferrals({
        expired: store.listExpired(NOW),
        openMailbox: () => Promise.reject(new Error('must not sign in')),
        finish: (deferral, result) => store.finish(deferral, result, NOW),
        report: () => {},
    });
    expect(items.list({ state: 'new', limit: 10 }).items.map(item => item.id)).toEqual(ids);
});

test('nothing expires before its day, and deferring again replaces the date', () => {
    const { store, ids } = seed(['t']);
    expect(store.listExpired(new Date(DUE.getTime() - 1))).toEqual([]);
    const later = new Date('2027-01-10T00:00:00Z');
    store.defer({ itemId: ids[0]!, until: later, note: 'czy odpisali', at: NOW });
    expect(store.listExpired(NOW)).toEqual([]);
    expect(store.listOpen()).toMatchObject([{ until: later.getTime(), note: 'czy odpisali' }]);
});

test('a day is the local one, and a date that does not exist is refused', () => {
    expect(parseLocalDay('2027-04-14')).toEqual(new Date(2027, 3, 14));
    expect(parseLocalDay('2027-02-30')).toBeNull();
    expect(parseLocalDay('jutro')).toBeNull();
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
