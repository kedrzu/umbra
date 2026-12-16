import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'bun:test';

import { LedgerDatabasePath } from '@nzyme/assistant/ledger/LedgerDatabase.js';
import { LedgerItems } from '@nzyme/assistant/ledger/LedgerItems.js';
import { CommandScope } from '@nzyme/cli-core/Command.js';
import { defineFetchClient } from '@nzyme/fetch-utils/defineFetchClient.js';
import { createContainer } from '@nzyme/ioc/Container.js';

import { UmbraTodoist } from '../UmbraTodoist.js';
import { TodoistLedgerSource } from './TodoistLedgerSource.js';

const NOW = new Date('2026-12-14T12:00:00Z');

let dir: string;
beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'umbra-ledger-'));
});
afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

function entry(id: string, overrides: Record<string, unknown>) {
    return {
        id,
        event_date: '2026-12-13T10:00:00Z',
        event_type: 'completed',
        object_type: 'item',
        object_id: 'task-1',
        parent_item_id: null,
        parent_project_id: 'p',
        initiator_id: 'me',
        extra_data: { content: 'Zapłacić za prąd', client: 'Chrome 158 (macOS, Todoist v12415)' },
        ...overrides,
    };
}

/** A ledger in a temp file and a fake Todoist answering one page; returns the source's report and the requests. */
async function syncWith(results: unknown[], seed?: (items: ReturnType<typeof resolveItems>) => void) {
    const requests: Record<string, unknown>[] = [];
    const container = createContainer();
    container.set(LedgerDatabasePath, join(dir, 'ledger.sqlite'));
    container.set(
        UmbraTodoist,
        defineFetchClient(async (endpoint, params) => {
            requests.push(endpoint.request(params).query ?? {});
            return endpoint.response(new Response(JSON.stringify({ results, next_cursor: null })));
        }),
    );
    seed?.(resolveItems(container));
    const report = await container.createChild(CommandScope).resolve(TodoistLedgerSource).sync(NOW);
    return { report, requests, items: resolveItems(container) };
}

function resolveItems(container: ReturnType<typeof createContainer>) {
    return container.resolve(LedgerItems);
}

test("stores the person's changes and leaves out the assistant's", async () => {
    const { report, items } = await syncWith([
        entry('e1', {}),
        entry('e2', { extra_data: { content: 'Zadanie agenta', client: 'umbra-assistant (+https://github.com/kedrzu/umbra)' } }),
        entry('e3', { extra_data: { content: 'Stary skrypt', client: 'Python-urllib/3.15' } }),
    ]);

    expect(report.lines).toEqual(['1 new items of 1 changes by the person (3 in the log)']);
    const { items: stored } = items.list({ source: 'todoist', limit: 10 });
    expect(stored.map(item => [item.sourceId, item.place, item.title])).toEqual([
        ['e1', 'task-1', 'ukończone: Zapłacić za prąd'],
    ]);
});

test("places a comment at its task, named from the task's own entry", async () => {
    const { items } = await syncWith([
        entry('c1', {
            event_type: 'added',
            object_type: 'note',
            object_id: 'note-9',
            parent_item_id: 'task-1',
            event_date: '2026-12-13T11:00:00Z',
            extra_data: { content: 'Nie twórz już zadań z tych maili', client: 'Todoist for iOS' },
        }),
        entry('e1', {}),
    ]);

    const { items: stored } = items.list({ source: 'todoist', limit: 10 });
    const comment = stored.find(item => item.sourceId === 'c1');
    expect(comment?.place).toBe('task-1');
    expect(comment?.placeName).toBe('Zapłacić za prąd');
    expect(comment?.title).toBe('komentarz: Nie twórz już zadań z tych maili');
    expect(comment?.link).toBe('https://app.todoist.com/app/task/task-1');
});

test('the first sync reads the last six days, and goes on from the newest stored change', async () => {
    const first = await syncWith([]);
    expect(first.requests[0]?.date_from).toBe('2026-12-08T12:00:00.000Z');

    const next = await syncWith([], items => {
        items.insert([
            {
                source: 'todoist',
                sourceId: 'old',
                place: 'task-1',
                placeName: 'x',
                author: 'me',
                title: 'x',
                link: null,
                happenedAt: new Date('2026-12-12T09:00:00Z'),
                syncedAt: NOW,
            },
        ]);
    });
    expect(next.requests[0]?.date_from).toBe('2026-12-12T09:00:00.000Z');
    expect(next.report.gaps).toEqual([]);
});

test('a pause longer than the retention is reported as a gap', async () => {
    const { report, requests } = await syncWith([], items => {
        items.insert([
            {
                source: 'todoist',
                sourceId: 'old',
                place: 'task-1',
                placeName: 'x',
                author: 'me',
                title: 'x',
                link: null,
                happenedAt: new Date('2026-11-30T09:00:00Z'),
                syncedAt: NOW,
            },
        ]);
    });
    expect(requests[0]?.date_from).toBe('2026-12-08T12:00:00.000Z');
    expect(report.gaps).toEqual([
        'changes from 2026-11-30T09:00:00.000Z to 2026-12-08T12:00:00.000Z are no longer kept (free plan)',
    ]);
});
