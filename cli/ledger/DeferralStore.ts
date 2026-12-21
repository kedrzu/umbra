import { LedgerDatabase } from '@nzyme/assistant/ledger/LedgerDatabase.js';
import { defineService } from '@nzyme/ioc/Service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Umbra's own table in the ledger file, beside the package's: what comes back later, and what became of it. Times are
 * Unix milliseconds. An item has at most one open deferral (`done_at` null).
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS umbra_deferrals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    until INTEGER NOT NULL,
    note TEXT,
    created_at INTEGER NOT NULL,
    done_at INTEGER,
    result TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS umbra_deferrals_open ON umbra_deferrals (item_id) WHERE done_at IS NULL;
`;

/**
 * What an expired deferral came to: the thread was moved to the Trash or archived, the item went back to the queue
 * (`review`), or the thread was in the Trash or deleted already (`gone`).
 */
export type DeferralResult = 'trash' | 'archive' | 'review' | 'gone';

/** A deferral with what its ledger item says about it. */
export interface Deferral {
    id: number;
    itemId: number;
    until: number;
    note: string | null;
    source: string;
    /** For a mail, its thread id. */
    place: string;
    title: string;
    /** When the message reached the person. */
    happenedAt: number;
}

export interface NewDeferral {
    itemId: number;
    until: Date;
    note: string | null;
    at: Date;
}

const SELECT = `
SELECT d.id, d.item_id AS itemId, d.until, d.note, i.source, i.place, i.title, i.happened_at AS happenedAt
FROM umbra_deferrals d JOIN items i ON i.id = d.item_id
WHERE d.done_at IS NULL`;

/** The ledger's memory of what to come back to (docs/design/assistant D22). */
export const DeferralStore = defineService({
    deps: { db: LedgerDatabase },
    setup({ db }) {
        const sql = db.$client;
        sql.exec(SCHEMA);

        return {
            /** Defers an item, replacing the open deferral it had. */
            defer(deferral: NewDeferral): void {
                sql.transaction(() => {
                    sql.query('DELETE FROM umbra_deferrals WHERE item_id = ? AND done_at IS NULL').run(deferral.itemId);
                    sql.query('INSERT INTO umbra_deferrals (item_id, until, note, created_at) VALUES (?, ?, ?, ?)').run(
                        deferral.itemId,
                        deferral.until.getTime(),
                        deferral.note,
                        deferral.at.getTime(),
                    );
                })();
            },
            /** Everything still deferred, the soonest first. */
            listOpen(): Deferral[] {
                return sql.query<Deferral, []>(`${SELECT} ORDER BY d.until, d.id`).all();
            },
            /** What has expired by the time given, the soonest first. */
            listExpired(at: Date): Deferral[] {
                return sql.query<Deferral, [number]>(`${SELECT} AND d.until <= ? ORDER BY d.until, d.id`).all(at.getTime());
            },
            /** Closes a deferral; `review` puts its item back in the queue, as new, its links to matters kept. */
            finish(deferral: Deferral, result: DeferralResult, at: Date): void {
                sql.transaction(() => {
                    sql.query('UPDATE umbra_deferrals SET done_at = ?, result = ? WHERE id = ?').run(
                        at.getTime(),
                        result,
                        deferral.id,
                    );
                    if (result === 'review') {
                        sql.query(
                            'UPDATE items SET processed_at = NULL, outcome = NULL, outcome_link = NULL, told_at = NULL WHERE id = ?',
                        ).run(deferral.itemId);
                    }
                })();
            },
        };
    },
});

/** The start of the local day `--until YYYY-MM-DD` names, or `null` when it names none. */
export function parseLocalDay(value: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) {
        return null;
    }
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(year, month - 1, day);
    return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

export function addDays(from: Date, days: number): Date {
    return new Date(from.getTime() + days * DAY_MS);
}
