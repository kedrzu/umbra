/** One listing as a site shows it in its results. */
export interface Listing {
    /** Stable across syncs and across the sites that show the same listing: `<site>:<its id>`. */
    key: string;
    site: string;
    title: string;
    url: string;
    price: number | null;
    currency: string;
    location: string;
    description: string;
    /** `YYYY-MM-DD` when the site states it, else empty. */
    posted: string;
}

export interface MarketSource {
    name: string;
    /** What a query is there: words, or the code of a category. */
    queryHint: string;
    url(query: string): string;
    encoding?: string;
    /** Throws when the page is not a results page (a block, a new layout), so that it never reads as "no offers". */
    parse(page: string, query: string): Listing[];
    /** Between two requests to the site (in each lane). */
    delayMs: number;
    /** How many searches are read at once; 1 unless the site is big and slow. */
    lanes?: number;
    /** The site shows every match, and its offers have no page of ours to check: one missing from them is gone. */
    goneWhenMissing?: boolean;
    /** Whether the page of an offer that was taken down looks so, given a 200 answer (404 and 410 always do). */
    isGone?(page: string): boolean;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€' };

function text(html: string): string {
    return html
        .replace(/<script[\s\S]*?<\/script>/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code: string) => {
            if (code[0] !== '#') {
                return ENTITIES[code.toLowerCase()] ?? whole;
            }
            const hex = code[1]?.toLowerCase() === 'x';
            return String.fromCodePoint(parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10));
        })
        .replace(/\s+/g, ' ')
        .trim();
}

/** The first amount in a price as people write it: `15 000 zł`, `2.700 € VB`, `1450,00`. */
export function parsePrice(value: string): number | null {
    const match = /\d[\d\s.,]*/.exec(value);
    if (!match) {
        return null;
    }
    const amount = Number(match[0].replace(/[.,]\d{1,2}\s*$/, '').replace(/\D/g, ''));
    return amount > 0 ? amount : null;
}

/** Whether every word of the query is in the listing: OLX and Kleinanzeigen pad thin results with loose ones. */
export function matchesQuery(query: string, listing: Pick<Listing, 'title' | 'description'>): boolean {
    const fold = (value: string) =>
        value.toLowerCase().replaceAll('ł', 'l').replaceAll('-', ' ').normalize('NFD').replace(/\p{Diacritic}/gu, '');
    const haystack = fold(`${listing.title} ${listing.description}`);
    // A hyphenated word stays together, so `n-70` does not match any `n` and any `70`.
    return query
        .trim()
        .split(/\s+/)
        .every(word => haystack.includes(fold(word)));
}

function slug(query: string) {
    return encodeURIComponent(query.trim().replace(/\s+/g, '-'));
}

const hifi: MarketSource = {
    name: 'hifi.pl',
    queryHint: 'a category code: serwery, cdtrdac, kolumny00, kolumny02, … kolumny25',
    encoding: 'iso-8859-2',
    delayMs: 1000,
    url: query => `https://www.hifi.pl/gielda/audio-lista.php?grupa=${encodeURIComponent(query)}`,
    parse(page) {
        const listings: Listing[] = [];
        for (const [, row] of page.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
            const link = /href="(ogloszenie\/[^"]+?(\d+)\.php)"[^>]*>([\s\S]*?)<\/a>/.exec(row!);
            if (!link) {
                continue;
            }
            const cells = [...row!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(cell => text(cell[1]!));
            const kind = cells[3] ?? '';
            if (/kupi/i.test(kind)) {
                continue;
            }
            listings.push({
                key: `hifi.pl:${link[2]}`,
                site: 'hifi.pl',
                title: text(link[3]!),
                url: `https://www.hifi.pl/${link[1]}`,
                price: parsePrice(cells.at(-2) ?? ''),
                currency: 'PLN',
                location: [cells[1], cells[0]].filter(cell => cell && cell !== '-').join(', '),
                description: kind,
                posted: cells.at(-1) ?? '',
            });
        }
        if (!listings.length) {
            throw new Error('no listings on the page: unknown category or a new layout');
        }
        return listings;
    },
};

interface OlxAd {
    title: string;
    url: string;
    description?: string;
    price?: { displayValue?: string } | null;
    lastRefreshTime?: string;
    location?: { cityName?: string };
}

const olx: MarketSource = {
    name: 'olx',
    queryHint: 'words, searched in Sprzęt audio',
    delayMs: 1000,
    lanes: 3,
    url: query => `https://www.olx.pl/elektronika/sprzet-audio/q-${slug(query)}/`,
    parse(page, query) {
        const state = /__PRERENDERED_STATE__\s*=\s*("(?:[^"\\]|\\.)*")/.exec(page);
        if (!state) {
            throw new Error('no results data on the page: a block or a new layout');
        }
        const data = JSON.parse(JSON.parse(state[1]!) as string) as { listing: { listing: { ads: OlxAd[] } } };
        return data.listing.listing.ads
            .map(ad => ({
                key: `olx:${/-(ID\w+)\.html/.exec(ad.url)?.[1] ?? ad.url}`,
                site: 'olx',
                title: ad.title,
                url: ad.url.split(/[?#]/)[0]!,
                price: parsePrice(ad.price?.displayValue ?? ''),
                currency: ad.price?.displayValue?.includes('€') ? 'EUR' : 'PLN',
                location: ad.location?.cityName ?? '',
                description: text(ad.description ?? ''),
                posted: (ad.lastRefreshTime ?? '').slice(0, 10),
            }))
            .filter(listing => matchesQuery(query, listing));
    },
};

const kleinanzeigen: MarketSource = {
    name: 'kleinanzeigen',
    queryHint: 'words in German, searched in Audio & Hifi',
    delayMs: 2000,
    // A removed ad redirects to the results of its town.
    isGone: page => !page.includes('viewad-price'),
    url: query => `https://www.kleinanzeigen.de/s-audio-hifi/${slug(query)}/k0c172`,
    parse(page, query) {
        const listings: Listing[] = [];
        for (const article of page.split(/(?=<article )/).slice(1)) {
            const link = /data-href="([^"]*?\/(\d+)-[^"]*)"/.exec(article);
            if (!link) {
                continue;
            }
            const json = /ld\+json">([\s\S]*?)<\/script>/.exec(article);
            const image = (json ? JSON.parse(json[1]!) : {}) as { title?: string; description?: string };
            const shown = text(article);
            const place = /\b(\d{5} .{1,60}?) (?:Heute|Gestern|(\d{2})\.(\d{2})\.(\d{4}))/.exec(shown);
            const listing: Listing = {
                key: `kleinanzeigen:${link[2]}`,
                site: 'kleinanzeigen',
                title: text(image.title ?? link[1]!.split('/')[2]!.replaceAll('-', ' ')),
                url: `https://www.kleinanzeigen.de${link[1]}`,
                price: parsePrice(/[\d.]+\s*€/.exec(shown)?.[0] ?? ''),
                currency: 'EUR',
                // An ad the seller pays to keep on top shows no date.
                location: place?.[1] ?? /\b\d{5} \S+/.exec(shown)?.[0] ?? '',
                description: text(image.description ?? ''),
                posted: place?.[4] ? `${place[4]}-${place[3]}-${place[2]}` : '',
            };
            if (matchesQuery(query, listing)) {
                listings.push(listing);
            }
        }
        if (!listings.length && !page.includes('srchrslt')) {
            throw new Error('not a results page: a block or a new layout');
        }
        return listings;
    },
};

interface SharkHit {
    _id: string;
    description: string;
    url: string;
    image_url?: string;
    display_date?: number;
    price?: { currency_iso?: string; value?: number };
    location?: { region_iso?: string; country_iso?: string };
}

/** HiFi Shark's numbers of the sites that umbra also reads directly. */
const SHARK_KLEINANZEIGEN = '239';
const SHARK_OLX = '102';

const hifishark: MarketSource = {
    name: 'hifishark',
    // robots.txt keeps /search from assistants but leaves the model catalogue open to them, so a query is a model.
    queryHint: 'a model page, e.g. klipsch-cornwall-iii from hifishark.com/model/…; covers sites all over Europe',
    delayMs: 5000,
    goneWhenMissing: true,
    url: query => `https://www.hifishark.com/model/${slug(query.toLowerCase())}`,
    parse(page) {
        const results = /var searchResults = (\{.*\});/.exec(page);
        if (!results) {
            throw new Error('no results data on the page: a block or a new layout');
        }
        const { hits } = JSON.parse(results[1]!) as { hits: SharkHit[] };
        return hits
            .filter(hit => hit.location?.region_iso === 'EU')
            .map(hit => {
                const [siteId, id] = [hit._id.slice(0, hit._id.indexOf('_')), hit._id.slice(hit._id.indexOf('_') + 1)];
                const imageHost = /\/s\/([^/:]+)/.exec(hit.image_url ?? '')?.[1];
                const listing: Listing = {
                    key: `hifishark:${hit._id}`,
                    site: imageHost ? `hifishark (${imageHost})` : 'hifishark',
                    title: text(hit.description),
                    url: `https://www.hifishark.com${hit.url}`,
                    price: hit.price?.value || null,
                    currency: hit.price?.currency_iso ?? 'EUR',
                    location: hit.location?.country_iso ?? '',
                    description: '',
                    posted: hit.display_date ? new Date(hit.display_date * 1000).toISOString().slice(0, 10) : '',
                };
                if (siteId === SHARK_KLEINANZEIGEN) {
                    listing.key = `kleinanzeigen:${id.split('-')[0]}`;
                    listing.site = 'kleinanzeigen';
                    listing.url = `https://www.kleinanzeigen.de/s-anzeige/${id}`;
                } else if (siteId === SHARK_OLX) {
                    const olxId = /ID\w+$/.exec(id)?.[0];
                    listing.key = `olx:${olxId ?? id}`;
                    listing.site = 'olx';
                    listing.url = `https://www.olx.pl/d/oferta/${id}.html`;
                }
                return listing;
            });
    },
};

/**
 * The sites read on a schedule. Audiostereo.pl is left out on purpose: its robots.txt turns away assistants acting
 * for a person (`Claude-User`), and Allegro blocks every client but a browser.
 */
export const MARKET_SOURCES: readonly MarketSource[] = [hifi, olx, kleinanzeigen, hifishark];
