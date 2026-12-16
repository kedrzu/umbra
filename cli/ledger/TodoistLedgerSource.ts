import { LedgerItems } from '@nzyme/assistant/ledger/LedgerItems.js';
import { defineLedgerSource } from '@nzyme/assistant/ledger/LedgerSource.js';
import type { NewLedgerItem } from '@nzyme/assistant/ledger/ledgerSchema.js';
import { firstLine } from '@nzyme/assistant/ledger/utils/firstLine.js';
import { shortenTitle } from '@nzyme/assistant/ledger/utils/shortenTitle.js';
import { defineEndpoint } from '@nzyme/fetch-utils/defineEndpoint.js';
import type { TodoistActivityEvent, TodoistPage, TodoistPageParams } from '@nzyme/todoist-cli/TodoistTypes.js';
import { fetchAllTodoistPages } from '@nzyme/todoist-cli/utils/fetchAllTodoistPages.js';
import { readTodoistPage } from '@nzyme/todoist-cli/utils/readTodoistPage.js';

import { ASSISTANT_TODOIST_CLIENTS, UmbraTodoist } from '../UmbraTodoist.js';

const SOURCE = 'todoist';
const DAY_MS = 24 * 60 * 60 * 1000;
/** The free plan keeps about a week of activity; an older range is refused. */
const RETENTION_MS = 7 * DAY_MS;
/** How far back the first sync reads: safely inside the retention. */
const FIRST_SYNC_MS = 6 * DAY_MS;

/**
 * An activity entry with the fields the source needs and `@nzyme/todoist-cli`'s type leaves out: the entry's
 * own id and the task a comment belongs to (checked against the live API on 2026-12-14).
 */
interface ActivityEntry extends TodoistActivityEvent {
    id: string;
    parent_item_id: string | null;
}

interface ActivityParams extends TodoistPageParams {
    dateFrom: string;
}

/** `GET /api/v1/activities` from a time on, comments with their content. */
const ActivityFrom = defineEndpoint<ActivityParams, TodoistPage<ActivityEntry>>({
    request: params => ({
        url: '/api/v1/activities',
        query: { date_from: params.dateFrom, annotate_notes: true, cursor: params.cursor, limit: params.limit },
    }),
    response: response => readTodoistPage<ActivityEntry>(response, 'results'),
});

/** What each event says, as the person reads it in the ledger's title. */
const EVENT_LABELS: Record<string, string> = {
    'added item': 'nowe zadanie',
    'updated item': 'zmiana zadania',
    'completed item': 'ukończone',
    'uncompleted item': 'otwarte ponownie',
    'deleted item': 'usunięte',
    'added note': 'komentarz',
    'updated note': 'zmiana komentarza',
    'deleted note': 'usunięty komentarz',
};

/**
 * The person's own changes in Todoist, from its activity log: each change one item, placed at its task. What the
 * person closed, reopened, added, moved or commented on is news for the assistant (a closed task closes a matter, a
 * comment may be an instruction). The assistant's own changes are left out: it records those itself (`ledger
 * note`), and Todoist tells them apart only by the request's User-Agent.
 *
 * Goes on from the newest stored change. The free plan keeps a week: a longer pause is reported as a gap.
 */
export const TodoistLedgerSource = defineLedgerSource({
    name: SOURCE,
    // One place per task: too many to list in `status`.
    countedWhole: true,
    deps: { todoist: UmbraTodoist, items: LedgerItems },
    setup: ({ todoist, items }) => ({
        async sync(now) {
            const newest = items.findNewestSourceTime(SOURCE);
            const oldestKept = new Date(now.getTime() - FIRST_SYNC_MS);
            // A pause longer than the retention lost what came in between; the first sync loses nothing it owed.
            const gaps =
                newest && now.getTime() - newest.getTime() > RETENTION_MS
                    ? [`changes from ${newest.toISOString()} to ${oldestKept.toISOString()} are no longer kept (free plan)`]
                    : [];
            const from = newest && newest > oldestKept ? newest : oldestKept;

            const entries = await fetchAllTodoistPages(todoist, ActivityFrom, { dateFrom: from.toISOString() });
            const own = entries.filter(entry => !isAssistants(entry));
            const taskNames = collectTaskNames(entries);
            const added = items.insert(own.map(entry => toItem(entry, taskNames, now)));

            return {
                lines: [`${added} new items of ${own.length} changes by the person (${entries.length} in the log)`],
                gaps,
            };
        },
    }),
});

function isAssistants(entry: ActivityEntry): boolean {
    const client = entry.extra_data?.client ?? '';
    return ASSISTANT_TODOIST_CLIENTS.some(prefix => client.startsWith(prefix));
}

function taskIdOf(entry: ActivityEntry): string {
    return entry.object_type === 'note' ? (entry.parent_item_id ?? entry.object_id) : entry.object_id;
}

/** The newest content seen for each task in the log, to name the place of a comment's item. */
function collectTaskNames(entries: ActivityEntry[]): Map<string, string> {
    const names = new Map<string, string>();
    for (const entry of entries) {
        const content = entry.extra_data?.content;
        if (entry.object_type === 'item' && content && !names.has(entry.object_id)) {
            names.set(entry.object_id, content);
        }
    }
    return names;
}

function toItem(entry: ActivityEntry, taskNames: Map<string, string>, now: Date): NewLedgerItem {
    const taskId = taskIdOf(entry);
    const label = EVENT_LABELS[`${entry.event_type} ${entry.object_type}`] ?? `${entry.event_type} ${entry.object_type}`;
    const content = firstLine(entry.extra_data?.content ?? '');
    return {
        source: SOURCE,
        sourceId: entry.id,
        place: taskId,
        placeName: shortenTitle(taskNames.get(taskId) ?? `zadanie ${taskId}`),
        author: 'me',
        title: shortenTitle(content ? `${label}: ${content}` : label),
        link: `https://app.todoist.com/app/task/${taskId}`,
        happenedAt: new Date(entry.event_date),
        syncedAt: now,
    };
}
