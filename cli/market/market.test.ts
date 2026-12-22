import { beforeEach, expect, test } from 'bun:test';

import type { MarketStore } from './MarketStore.js';
import { openMarketStore } from './MarketStore.js';
import type { Listing, MarketSource } from './sources.js';
import { MARKET_SOURCES, matchesQuery, parsePrice } from './sources.js';
import type { FetchPage } from './syncMarket.js';
import { checkOffers, listChanges, syncMarket } from './syncMarket.js';

const DAY_1 = new Date('2026-12-01T09:00:00Z');
const DAY_8 = new Date('2026-12-08T09:00:00Z');
const RATES = JSON.stringify([{ rates: [{ code: 'EUR', mid: 4 }] }]);
const sleep = async () => {};

const source = (name: string) => MARKET_SOURCES.find(row => row.name === name)!;

let store: MarketStore;
beforeEach(() => {
    store = openMarketStore(':memory:');
});

function listing(overrides: Partial<Listing>): Listing {
    return {
        key: 'fake:1',
        site: 'fake',
        title: 'Horn',
        url: 'https://fake/1',
        price: 1000,
        currency: 'EUR',
        location: '',
        description: '',
        posted: '',
        ...overrides,
    };
}

/** A site whose results page is the JSON of its listings. */
const fake: MarketSource = {
    name: 'fake',
    queryHint: '',
    delayMs: 0,
    url: query => `https://fake/search/${query}`,
    parse: page => JSON.parse(page) as Listing[],
};

const answer =
    (pages: Record<string, unknown>): FetchPage =>
    async url => {
        if (url.includes('nbp.pl')) {
            return { status: 200, body: RATES };
        }
        return url in pages ? { status: 200, body: JSON.stringify(pages[url]) } : { status: 404, body: '' };
    };

function sync(now: Date, listings: Listing[], site = fake) {
    return syncMarket(store, [site], { now, sleep, fetchPage: answer({ 'https://fake/search/horn': listings }) });
}

function addSearch() {
    store.saveSearch({ source: 'fake', query: 'horn', topic: 'speakers', min: 1000, max: 8000 }, DAY_1);
}

test('parsePrice reads Polish and German amounts', () => {
    expect(parsePrice('15 000 zł')).toBe(15000);
    expect(parsePrice('2.700 € VB')).toBe(2700);
    expect(parsePrice('1450,00 zł')).toBe(1450);
    expect(parsePrice('Zamienię')).toBeNull();
});

test('matchesQuery needs every word, whatever the accents', () => {
    expect(matchesQuery('szerokopasmowe głośniki', { title: 'Glosniki', description: 'SZEROKOPASMOWE' })).toBe(true);
    expect(matchesQuery('electro-voice', { title: 'Electro Voice Sentry', description: '' })).toBe(true);
    expect(matchesQuery('pioneer n-70', { title: 'Pioneer SA-70 w nowym stanie', description: '' })).toBe(false);
    expect(matchesQuery('altec model', { title: 'Altec 604', description: '' })).toBe(false);
});

test('hifi.pl: offers to sell, not to buy', () => {
    const row = (id: number, kind: string) =>
        `<tr><td>Śląskie</td><td>-</td><td>oferta<br>prywatna</td><td>${kind}</td><td><a href="ogloszenie/audio/52/${id}.php"><b>Horn &amp; Co</b></a></td><td>15000 zł</td><td>2026-12-21</td></tr>`;
    const listings = source('hifi.pl').parse(row(1, 'Sprzedam używany') + row(2, 'Kupię używany'), 'kolumny10');
    expect(listings).toHaveLength(1);
    expect(listings[0]).toMatchObject({ key: 'hifi.pl:1', title: 'Horn & Co', price: 15000, location: 'Śląskie' });
});

test('olx: loose results are dropped and the ad id is the key', () => {
    const ad = (title: string, id: string) => ({
        title,
        url: `https://www.olx.pl/d/oferta/x-CID99-${id}.html?reason=1`,
        price: { displayValue: '6 800 zł' },
        location: { cityName: 'Łódź' },
        lastRefreshTime: '2026-12-20T10:00:00+01:00',
    });
    const state = JSON.stringify({ listing: { listing: { ads: [ad('Altec 14', 'ID1a'), ad('Radio', 'ID2b')] } } });
    const page = `window.__PRERENDERED_STATE__= ${JSON.stringify(state)};\n`;
    expect(source('olx').parse(page, 'altec')).toMatchObject([
        { key: 'olx:ID1a', price: 6800, currency: 'PLN', url: 'https://www.olx.pl/d/oferta/x-CID99-ID1a.html' },
    ]);
});

test('kleinanzeigen: place, date and price of an ad', () => {
    const article = `<ul><article data-adid="7" data-href="/s-anzeige/klipsch-forte/7-172-1"><script type="application/ld+json">{"title":"Klipsch Forte","description":"Top"}</script><span>61169 Friedberg (Hessen)</span> <span>02.12.2026</span><h2>Klipsch Forte</h2><p>1.800 € VB</p></article>`;
    expect(source('kleinanzeigen').parse(article, 'klipsch forte')).toMatchObject([
        { key: 'kleinanzeigen:7', price: 1800, location: '61169 Friedberg (Hessen)', posted: '2026-12-02' },
    ]);
});

test('hifishark: Europe only, and a Kleinanzeigen listing keeps its own key and address', () => {
    const hit = (_id: string, region_iso: string) => ({
        _id,
        description: 'Horn',
        url: `/goto/${_id}/u`,
        price: { currency_iso: 'EUR', value: 2800 },
        location: { region_iso, country_iso: 'DE' },
    });
    const hits = [hit('239_3593842580-172-1394', 'EU'), hit('152_ab', 'EU'), hit('40_1', 'NA')];
    const page = `var searchResults = ${JSON.stringify({ total: 3, hits })};\n`;
    expect(source('hifishark').parse(page, 'horn').map(row => [row.key, row.url])).toEqual([
        ['kleinanzeigen:3593842580', 'https://www.kleinanzeigen.de/s-anzeige/3593842580-172-1394'],
        ['hifishark:152_ab', 'https://www.hifishark.com/goto/152_ab/u'],
    ]);
});

test('a page that is not results fails the search instead of reading as empty', async () => {
    for (const site of MARKET_SOURCES) {
        expect(() => site.parse('<html>kleinanzeigen.de: Just a moment…</html>', 'horn')).toThrow();
    }
    addSearch();
    const results = await syncMarket(store, [fake], { now: DAY_1, sleep, fetchPage: answer({}) });
    expect(results[0]!.error).toBe('HTTP 404');
    expect(store.listSearches()[0]!.error).toBe('HTTP 404');
});

test('an offer is new once, and a verdict survives the next sync', async () => {
    addSearch();
    expect((await sync(DAY_1, [listing({})]))[0]!.added).toBe(1);
    store.markOffer(1, 'tracked', 'nice');
    expect((await sync(DAY_8, [listing({ price: 900 })]))[0]!.added).toBe(0);
    expect(store.findOffer(1)).toMatchObject({ status: 'tracked', note: 'nice', price: 900, price_pln: 3600 });
    expect(listChanges(store, DAY_8, 6)).toMatchObject([{ kind: 'price', before: { price: 1000 } }]);
});

test('an offer over the limit becomes new when its price fits', async () => {
    addSearch();
    await sync(DAY_1, [listing({ price: 3000 })]);
    expect(store.findOffer(1)!.status).toBe('out-of-range');
    expect((await sync(DAY_8, [listing({ price: 2000 })]))[0]!.added).toBe(1);
    expect(store.findOffer(1)!.status).toBe('new');
});

test('a dismissed offer comes back only with a big price drop', async () => {
    addSearch();
    await sync(DAY_1, [listing({}), listing({ key: 'fake:2' })]);
    store.markOffer(1, 'dismissed', null);
    store.markOffer(2, 'dismissed', null);
    await sync(DAY_8, [listing({ price: 950 }), listing({ key: 'fake:2', price: 800 })]);
    expect(listChanges(store, DAY_8, 6).map(change => change.offer.id)).toEqual([2]);
});

test('missing offers are gone only on a site that shows all of them', async () => {
    addSearch();
    await sync(DAY_1, [listing({})]);
    store.markOffer(1, 'tracked', null);
    await sync(DAY_8, []);
    expect(store.findOffer(1)!.gone_at).toBeNull();
    await sync(DAY_8, [], { ...fake, goneWhenMissing: true });
    expect(store.findOffer(1)!.gone_at).not.toBeNull();
    expect(listChanges(store, DAY_8, 6).map(change => change.kind)).toEqual(['gone']);
});

test('check: a missing page is gone, a server error is not', async () => {
    addSearch();
    await sync(DAY_1, [listing({}), listing({ key: 'fake:2', url: 'https://fake/2' })]);
    store.markOffer(1, 'tracked', null);
    store.markOffer(2, 'tracked', null);
    const fetchPage: FetchPage = async url => ({ status: url.endsWith('/1') ? 404 : 503, body: '' });
    const states = (await checkOffers(store, [fake], { now: DAY_8, sleep, fetchPage })).map(result => result.state);
    expect(states).toEqual(['gone', 'unknown']);
    expect(store.findOffer(2)!.gone_at).toBeNull();
});
