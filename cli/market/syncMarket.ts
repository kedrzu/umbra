import type { MarketStore, OfferRow, PriceRow, Rates, SearchRow } from './MarketStore.js';
import type { MarketSource } from './sources.js';

/** Says what it is: a personal, low-volume reader, not a browser. */
const USER_AGENT = 'umbra-market/1.0 (personal weekly search)';
const TIMEOUT_MS = 20_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A dismissed offer this much cheaper than before is worth a second look. */
const PRICE_DROP = 0.15;

export interface MarketPage {
    status: number;
    body: string;
}

export type FetchPage = (url: string, encoding?: string) => Promise<MarketPage>;

export const fetchMarketPage: FetchPage = async (url, encoding = 'utf-8') => {
    const response = await fetch(url, {
        headers: { 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = new TextDecoder(encoding).decode(await response.arrayBuffer());
    return { status: response.status, body };
};

/** Zloty for one unit of each currency, by the National Bank of Poland's last table. */
export async function fetchRates(fetchPage: FetchPage): Promise<Rates> {
    const { status, body } = await fetchPage('https://api.nbp.pl/api/exchangerates/tables/A?format=json');
    if (status !== 200) {
        throw new Error(`exchange rates (NBP): HTTP ${status}`);
    }
    const [table] = JSON.parse(body) as { rates: { code: string; mid: number }[] }[];
    return Object.fromEntries(table!.rates.map(rate => [rate.code, rate.mid]));
}

export interface SearchResult {
    search: SearchRow;
    found: number;
    added: number;
    error?: string;
}

interface SyncOptions {
    now: Date;
    baseline?: boolean;
    fetchPage?: FetchPage;
    sleep?: (ms: number) => Promise<unknown>;
}

/** Reads every enabled search: sites side by side, the searches of one site in turn at its pace. */
export async function syncMarket(
    store: MarketStore,
    sources: readonly MarketSource[],
    { now, baseline, fetchPage = fetchMarketPage, sleep = Bun.sleep }: SyncOptions,
): Promise<SearchResult[]> {
    const rates = await fetchRates(fetchPage);
    const searches = store.listSearches().filter(search => search.enabled);
    const readLane = async (source: MarketSource, rows: SearchRow[]) => {
        const lane: SearchResult[] = [];
        for (const search of rows) {
            if (lane.length) {
                await sleep(source.delayMs);
            }
            try {
                const { status, body } = await fetchPage(source.url(search.query), source.encoding);
                if (status !== 200) {
                    throw new Error(`HTTP ${status}`);
                }
                const listings = source.parse(body, search.query);
                const added = store.storeListings(search, listings, rates, now, baseline);
                lane.push({ search, found: listings.length, added });
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                store.failSearch(search.id, message);
                lane.push({ search, found: 0, added: 0, error: message });
            }
        }
        return lane;
    };
    const results = await Promise.all(
        sources.map(async source => {
            const rows = searches.filter(row => row.source === source.name);
            const count = source.lanes ?? 1;
            const lanes = Array.from({ length: count }, (_, lane) => rows.filter((_row, index) => index % count === lane));
            const read = (await Promise.all(lanes.map(lane => readLane(source, lane)))).flat();
            if (source.goneWhenMissing) {
                store.expireMissing(source.name, now);
            }
            return read;
        }),
    );
    return results.flat();
}

export interface CheckResult {
    offer: OfferRow;
    state: 'live' | 'gone' | 'unknown';
    detail?: string;
}

/** Opens the page of each tracked offer to see whether it is still up. */
export async function checkOffers(
    store: MarketStore,
    sources: readonly MarketSource[],
    { now, fetchPage = fetchMarketPage, sleep = Bun.sleep }: SyncOptions,
): Promise<CheckResult[]> {
    const offers = store.listOffers({ status: 'tracked' });
    const results = await Promise.all(
        sources.map(async source => {
            const lane: CheckResult[] = [];
            // The sync settles these: they have no page that we may read.
            if (source.goneWhenMissing) {
                return lane;
            }
            for (const offer of offers.filter(row => row.key.startsWith(`${source.name}:`))) {
                if (lane.length) {
                    await sleep(source.delayMs);
                }
                try {
                    const { status, body } = await fetchPage(offer.url, source.encoding);
                    const gone = status === 404 || status === 410 || (status === 200 && !!source.isGone?.(body));
                    if (gone) {
                        store.setGone(offer.id, now);
                    }
                    lane.push(
                        gone || status === 200
                            ? { offer, state: gone ? 'gone' : 'live' }
                            : { offer, state: 'unknown', detail: `HTTP ${status}` },
                    );
                } catch (error) {
                    lane.push({ offer, state: 'unknown', detail: error instanceof Error ? error.message : String(error) });
                }
            }
            return lane;
        }),
    );
    return results.flat();
}

export interface OfferChange {
    offer: OfferRow;
    kind: 'gone' | 'price';
    before?: PriceRow;
}

/** What happened to known offers in the last days: tracked ones gone or repriced, dismissed ones much cheaper. */
export function listChanges(store: MarketStore, now: Date, days: number): OfferChange[] {
    const since = new Date(now.getTime() - days * DAY_MS).toISOString();
    const changes: OfferChange[] = [];
    for (const offer of store.listOffers({ gone: true })) {
        const tracked = offer.status === 'tracked';
        if (tracked && offer.gone_at && offer.gone_at >= since) {
            changes.push({ offer, kind: 'gone' });
        }
        if (offer.gone_at || (!tracked && offer.status !== 'dismissed')) {
            continue;
        }
        const prices = store.listPrices(offer.id);
        const last = prices.at(-1);
        const before = prices.filter(price => price.at < since).at(-1) ?? prices[0];
        if (!last || !before || last.at < since || (last.price === before.price && last.currency === before.currency)) {
            continue;
        }
        const drop =
            last.currency === before.currency && last.price && before.price ? 1 - last.price / before.price : 0;
        if (tracked || drop >= PRICE_DROP) {
            changes.push({ offer, kind: 'price', before });
        }
    }
    return changes;
}
