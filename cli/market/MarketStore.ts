import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';
import { defineService } from '@nzyme/ioc/Service.js';

import type { Listing } from './sources.js';

/**
 * Second-hand offers seen so far, with their prices over time and the assistant's verdict on each. What the person
 * looks for is private, so the searches live here too, outside the (public) repo.
 */
export const UMBRA_MARKET = defineEnvVariable('UMBRA_MARKET', {
    default: () => join(homedir(), '.umbra', 'market.sqlite'),
});

/**
 * `new` waits for a verdict; `tracked` is worth following; `dismissed` is not; `out-of-range` costs more or less than
 * the search allows and becomes `new` once its price fits.
 */
export const OFFER_STATUSES = ['new', 'tracked', 'dismissed', 'out-of-range'] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS searches (
    id INTEGER PRIMARY KEY,
    source TEXT NOT NULL,
    query TEXT NOT NULL,
    topic TEXT NOT NULL,
    min_pln REAL,
    max_pln REAL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    synced_at TEXT,
    found INTEGER,
    error TEXT,
    UNIQUE (source, query)
);
CREATE TABLE IF NOT EXISTS offers (
    id INTEGER PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    search_id INTEGER NOT NULL REFERENCES searches(id),
    topic TEXT NOT NULL,
    site TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    price REAL,
    currency TEXT NOT NULL,
    price_pln REAL,
    location TEXT NOT NULL,
    description TEXT NOT NULL,
    posted TEXT NOT NULL,
    status TEXT NOT NULL,
    note TEXT,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    gone_at TEXT
);
CREATE INDEX IF NOT EXISTS offers_status ON offers (status);
CREATE TABLE IF NOT EXISTS prices (
    offer_id INTEGER NOT NULL REFERENCES offers(id),
    price REAL,
    currency TEXT NOT NULL,
    at TEXT NOT NULL
);
`;

export interface SearchRow {
    id: number;
    source: string;
    query: string;
    topic: string;
    min_pln: number | null;
    max_pln: number | null;
    enabled: number;
    synced_at: string | null;
    found: number | null;
    error: string | null;
}

export interface OfferRow {
    id: number;
    key: string;
    search_id: number;
    topic: string;
    site: string;
    title: string;
    url: string;
    price: number | null;
    currency: string;
    price_pln: number | null;
    location: string;
    description: string;
    posted: string;
    status: OfferStatus;
    note: string | null;
    first_seen_at: string;
    last_seen_at: string;
    gone_at: string | null;
}

export interface PriceRow {
    offer_id: number;
    price: number | null;
    currency: string;
    at: string;
}

export interface NewSearch {
    source: string;
    query: string;
    topic: string;
    min: number | null;
    max: number | null;
}

export type Rates = Record<string, number>;

export type MarketStore = ReturnType<typeof openMarketStore>;

export function openMarketStore(path: string) {
    if (path !== ':memory:') {
        mkdirSync(dirname(path), { recursive: true });
    }
    const db = new Database(path);
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
    db.exec(SCHEMA);

    const findByKey = db.query<OfferRow, [string]>('SELECT * FROM offers WHERE key = ?');
    const addPrice = db.query('INSERT INTO prices (offer_id, price, currency, at) VALUES (?, ?, ?, ?)');

    return {
        db,

        /** Adds a search, or changes the topic and price range of the one with this source and query. */
        saveSearch(search: NewSearch, now: Date) {
            db.query(
                `INSERT INTO searches (source, query, topic, min_pln, max_pln, created_at) VALUES (?, ?, ?, ?, ?, ?)
                 ON CONFLICT (source, query) DO UPDATE SET
                    topic = excluded.topic, min_pln = excluded.min_pln, max_pln = excluded.max_pln, enabled = 1`,
            ).run(search.source, search.query, search.topic, search.min, search.max, now.toISOString());
        },

        disableSearch(id: number): boolean {
            return db.query('UPDATE searches SET enabled = 0 WHERE id = ?').run(id).changes > 0;
        },

        listSearches(): SearchRow[] {
            return db.query<SearchRow, []>('SELECT * FROM searches ORDER BY topic, source, query').all();
        },

        /** Stores one search's results. `baseline` dismisses unseen offers: they were looked at another way. */
        storeListings(search: SearchRow, listings: Listing[], rates: Rates, now: Date, baseline = false): number {
            const at = now.toISOString();
            let added = 0;
            db.transaction(() => {
                for (const listing of listings) {
                    const rate = listing.currency === 'PLN' ? 1 : rates[listing.currency];
                    const pln = listing.price !== null && rate ? Math.round(listing.price * rate) : null;
                    const fits =
                        pln === null || (pln >= (search.min_pln ?? 0) && pln <= (search.max_pln ?? Infinity));
                    const known = findByKey.get(listing.key);
                    if (!known) {
                        const status: OfferStatus = !fits ? 'out-of-range' : baseline ? 'dismissed' : 'new';
                        const { lastInsertRowid } = db
                            .query(
                                `INSERT INTO offers (key, search_id, topic, site, title, url, price, currency, price_pln,
                                    location, description, posted, status, first_seen_at, last_seen_at)
                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                            )
                            .run(
                                listing.key,
                                search.id,
                                search.topic,
                                listing.site,
                                listing.title,
                                listing.url,
                                listing.price,
                                listing.currency,
                                pln,
                                listing.location,
                                listing.description,
                                listing.posted,
                                status,
                                at,
                                at,
                            );
                        addPrice.run(lastInsertRowid, listing.price, listing.currency, at);
                        added += status === 'new' ? 1 : 0;
                        continue;
                    }
                    if (known.price !== listing.price || known.currency !== listing.currency) {
                        addPrice.run(known.id, listing.price, listing.currency, at);
                    }
                    const status = known.status === 'out-of-range' && fits ? 'new' : known.status;
                    added += status !== known.status ? 1 : 0;
                    // HiFi Shark shows no description, so its row must not blank the one from the site itself.
                    db.query(
                        `UPDATE offers SET title = ?, url = CASE WHEN ? = '' AND description != '' THEN url ELSE ? END,
                            location = CASE WHEN ? = '' THEN location ELSE ? END,
                            price = ?, currency = ?, price_pln = ?, description = COALESCE(NULLIF(?, ''), description),
                            status = ?, last_seen_at = ?, gone_at = NULL WHERE id = ?`,
                    ).run(
                        listing.title,
                        listing.description,
                        listing.url,
                        listing.description,
                        listing.location,
                        listing.price,
                        listing.currency,
                        pln,
                        listing.description,
                        status,
                        at,
                        known.id,
                    );
                }
                db.query('UPDATE searches SET synced_at = ?, found = ?, error = NULL WHERE id = ?').run(
                    at,
                    listings.length,
                    search.id,
                );
            })();
            return added;
        },

        /** Marks gone the offers of a source that its searches, all read since `since`, no longer show. */
        expireMissing(source: string, since: Date): number {
            return db
                .query(
                    `UPDATE offers SET gone_at = ?1 WHERE gone_at IS NULL AND last_seen_at < ?1 AND key LIKE ?2 || ':%'
                        AND search_id IN (SELECT id FROM searches WHERE source = ?2 AND synced_at >= ?1)`,
                )
                .run(since.toISOString(), source).changes;
        },

        failSearch(id: number, error: string) {
            db.query('UPDATE searches SET error = ? WHERE id = ?').run(error, id);
        },

        listOffers(filter: { status?: OfferStatus; topic?: string; gone?: boolean }): OfferRow[] {
            return db
                .query<OfferRow, [string | null, string | null, number]>(
                    `SELECT * FROM offers WHERE (?1 IS NULL OR status = ?1) AND (?2 IS NULL OR topic = ?2)
                        AND (?3 = 1 OR gone_at IS NULL) ORDER BY topic, price_pln IS NULL, price_pln, id`,
                )
                .all(filter.status ?? null, filter.topic ?? null, filter.gone ? 1 : 0);
        },

        findOffer(id: number): OfferRow | null {
            return db.query<OfferRow, [number]>('SELECT * FROM offers WHERE id = ?').get(id);
        },

        listPrices(offerId: number): PriceRow[] {
            return db.query<PriceRow, [number]>('SELECT * FROM prices WHERE offer_id = ? ORDER BY at').all(offerId);
        },

        markOffer(id: number, status: OfferStatus, note: string | null): boolean {
            const { changes } = db
                .query('UPDATE offers SET status = ?, note = COALESCE(?, note) WHERE id = ?')
                .run(status, note, id);
            return changes > 0;
        },

        setGone(id: number, goneAt: Date | null) {
            db.query('UPDATE offers SET gone_at = ? WHERE id = ?').run(goneAt?.toISOString() ?? null, id);
        },
    };
}

export const UmbraMarketStore = defineService({
    name: 'UmbraMarketStore',
    deps: { path: UMBRA_MARKET },
    setup: ({ path }) => openMarketStore(path),
});
