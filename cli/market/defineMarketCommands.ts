import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';

import type { OfferRow, OfferStatus } from './MarketStore.js';
import { OFFER_STATUSES, UmbraMarketStore } from './MarketStore.js';
import { MARKET_SOURCES } from './sources.js';
import { checkOffers, listChanges, syncMarket } from './syncMarket.js';

const SOURCE_LIST = MARKET_SOURCES.map(source => `${source.name} (${source.queryHint})`).join('; ');
const OFFER_COLUMNS = 'id, status, topic, price, price in PLN, site, location, posted, title, link, note';

function parseNumber(value: string | undefined, name: string): number | null {
    if (value === undefined) {
        return null;
    }
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) {
        throw new UsageError(`${name}: not a number`);
    }
    return number;
}

function parseStatus(value: string): OfferStatus {
    const status = OFFER_STATUSES.find(known => known === value);
    if (!status) {
        throw new UsageError(`Unknown status "${value}". Statuses: ${OFFER_STATUSES.join(', ')}`);
    }
    return status;
}

function formatPrice(price: number | null, currency: string) {
    return price === null ? '?' : `${price} ${currency}`;
}

abstract class MarketCommand extends Command {
    get store() {
        return this.container.resolve(UmbraMarketStore);
    }

    write(fields: (string | number)[]) {
        this.context.stdout.write(formatTsvLine(fields));
    }

    writeOffer(offer: OfferRow) {
        this.write([
            offer.id,
            offer.gone_at ? `${offer.status}, gone ${offer.gone_at.slice(0, 10)}` : offer.status,
            offer.topic,
            formatPrice(offer.price, offer.currency),
            offer.price_pln ?? '?',
            offer.site,
            offer.location,
            offer.posted,
            offer.title,
            offer.url,
            offer.note ?? '',
        ]);
    }

    requireOffer(id: string): OfferRow {
        const offer = this.store.findOffer(Number(id));
        if (!offer) {
            throw new UsageError(`No offer ${id}`);
        }
        return offer;
    }
}

class MarketSearchAddCommand extends MarketCommand {
    static override paths = [['market', 'search', 'add']];
    static override usage = Command.Usage({
        category: 'Market',
        description: 'Add searches to a second-hand site, or change the topic and price range of existing ones',
        details: `Sites and what a query is there: ${SOURCE_LIST}. Prices are in PLN; an offer outside is kept aside.`,
        examples: [['Two models on OLX', 'market search add olx "altec model" "jbl 4430" --topic kolumny --max 9000']],
    });

    topic = Option.String('--topic', { required: true, description: 'What the search is for' });
    min = Option.String('--min', { description: 'Lowest price in PLN: keeps parts and accessories out' });
    max = Option.String('--max', { description: 'Highest price in PLN' });
    source = Option.String({ name: 'site' });
    queries = Option.Rest({ required: 1, name: 'query' });

    override async run() {
        if (!MARKET_SOURCES.some(source => source.name === this.source)) {
            throw new UsageError(`Unknown site "${this.source}". Sites: ${SOURCE_LIST}`);
        }
        const [min, max] = [parseNumber(this.min, '--min'), parseNumber(this.max, '--max')];
        for (const query of this.queries) {
            this.store.saveSearch({ source: this.source, query: query.trim(), topic: this.topic, min, max }, new Date());
        }
        this.context.stdout.write(`${this.queries.length} saved\n`);
    }
}

class MarketSearchDisableCommand extends MarketCommand {
    static override paths = [['market', 'search', 'disable']];
    static override usage = Command.Usage({
        category: 'Market',
        description: 'Stop reading a search; its offers stay, and adding it again turns it back on',
    });

    ids = Option.Rest({ required: 1, name: 'id' });

    override async run() {
        for (const id of this.ids) {
            if (!this.store.disableSearch(Number(id))) {
                throw new UsageError(`No search ${id}`);
            }
        }
    }
}

class MarketSearchListCommand extends MarketCommand {
    static override paths = [['market', 'search', 'list']];
    static override usage = Command.Usage({
        category: 'Market',
        description: 'Searches: id, topic, site, query, PLN range, offers found last time, last read, state',
    });

    override async run() {
        for (const row of this.store.listSearches()) {
            this.write([
                row.id,
                row.topic,
                row.source,
                row.query,
                `${row.min_pln ?? 0}-${row.max_pln ?? ''}`,
                row.found ?? '',
                row.synced_at?.slice(0, 10) ?? 'never',
                row.enabled ? (row.error ? `FAILED: ${row.error}` : 'on') : 'off',
            ]);
        }
    }
}

class MarketSyncCommand extends MarketCommand {
    static override paths = [['market', 'sync']];
    static override usage = Command.Usage({
        category: 'Market',
        description: 'Read every search and store the offers, their prices and which are new',
        details: `
            One line per search that brought something new or failed (\`NOT SYNCED\`, exit code 1), then the totals.
            Sites are read side by side, each at its own pace.
        `,
    });

    baseline = Option.Boolean('--baseline', false, {
        description: 'Store unseen offers as dismissed: they were already looked at another way',
    });
    site = Option.Array('--site', { description: 'Only this site (repeatable)' });

    override async run() {
        const sources = MARKET_SOURCES.filter(source => !this.site || this.site.includes(source.name));
        if (!sources.length) {
            throw new UsageError(`Unknown site. Sites: ${SOURCE_LIST}`);
        }
        const results = await syncMarket(this.store, sources, { now: new Date(), baseline: this.baseline });
        for (const { search, found, added, error } of results) {
            if (error) {
                this.write(['NOT SYNCED', search.source, search.query, error]);
            } else if (added) {
                this.write([search.source, search.query, `${added} new of ${found}`]);
            }
        }
        const failed = results.filter(result => result.error).length;
        const added = results.reduce((sum, result) => sum + result.added, 0);
        this.context.stdout.write(`${results.length} searches, ${failed} failed, ${added} new offers\n`);
        return failed ? 1 : 0;
    }
}

class MarketListCommand extends MarketCommand {
    static override paths = [['market', 'list']];
    static override usage = Command.Usage({
        category: 'Market',
        description: 'Offers, cheapest first within a topic',
        details: `Columns: ${OFFER_COLUMNS}.`,
        examples: [['What waits for a verdict', 'market list --status new']],
    });

    status = Option.String('--status', { description: OFFER_STATUSES.join(', ') });
    topic = Option.String('--topic');
    gone = Option.Boolean('--gone', false, { description: 'Also the offers that were taken down' });

    override async run() {
        const status = this.status === undefined ? undefined : parseStatus(this.status);
        for (const offer of this.store.listOffers({ status, topic: this.topic, gone: this.gone })) {
            this.writeOffer(offer);
        }
    }
}

class MarketShowCommand extends MarketCommand {
    static override paths = [['market', 'show']];
    static override usage = Command.Usage({
        category: 'Market',
        description: 'Offers with their description and every price they had',
    });

    ids = Option.Rest({ required: 1, name: 'id' });

    override async run() {
        for (const offer of this.ids.map(id => this.requireOffer(id))) {
            this.writeOffer(offer);
            const prices = this.store
                .listPrices(offer.id)
                .map(price => `${price.at.slice(0, 10)}: ${formatPrice(price.price, price.currency)}`);
            this.context.stdout.write(`prices: ${prices.join(' → ')}\n${offer.description || '(no description)'}\n\n`);
        }
    }
}

class MarketMarkCommand extends MarketCommand {
    static override paths = [['market', 'mark']];
    static override usage = Command.Usage({
        category: 'Market',
        description: 'Record the verdict on offers',
        examples: [['Follow one', 'market mark 12 --status tracked --note "95 dB, ask about the crossovers"']],
    });

    status = Option.String('--status', { required: true, description: OFFER_STATUSES.join(', ') });
    note = Option.String('--note', { description: 'Replaces the note' });
    ids = Option.Rest({ required: 1, name: 'id' });

    override async run() {
        const status = parseStatus(this.status);
        const offers = this.ids.map(id => this.requireOffer(id));
        for (const offer of offers) {
            this.store.markOffer(offer.id, status, this.note ?? null);
        }
        this.context.stdout.write(`${offers.length} marked ${status}\n`);
    }
}

class MarketCheckCommand extends MarketCommand {
    static override paths = [['market', 'check']];
    static override usage = Command.Usage({
        category: 'Market',
        description: 'Open the page of each tracked offer and record the ones taken down',
    });

    override async run() {
        for (const result of await checkOffers(this.store, MARKET_SOURCES, { now: new Date() })) {
            this.write([result.offer.id, result.state, result.offer.title, result.detail ?? '']);
        }
    }
}

class MarketChangesCommand extends MarketCommand {
    static override paths = [['market', 'changes']];
    static override usage = Command.Usage({
        category: 'Market',
        description: 'Tracked offers taken down or repriced lately, and dismissed ones at least 15% cheaper',
        details: `Columns: what happened, the earlier price, then ${OFFER_COLUMNS}.`,
    });

    days = Option.String('--days', '8');

    override async run() {
        const days = parseNumber(this.days, '--days')!;
        for (const { offer, kind, before } of listChanges(this.store, new Date(), days)) {
            this.context.stdout.write(`${kind}\t${before ? formatPrice(before.price, before.currency) : ''}\t`);
            this.writeOffer(offer);
        }
    }
}

/** `market …`: second-hand offers from classifieds, read-only: searches, what is new, prices over time, verdicts. */
export function defineMarketCommands(): CommandClass[] {
    return [
        MarketSearchAddCommand,
        MarketSearchDisableCommand,
        MarketSearchListCommand,
        MarketSyncCommand,
        MarketListCommand,
        MarketShowCommand,
        MarketMarkCommand,
        MarketCheckCommand,
        MarketChangesCommand,
    ];
}
