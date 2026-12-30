import type { FetchPage } from '../market/syncMarket.js';

/**
 * Prices from Yahoo Finance's chart endpoint: no key, but unofficial, so it may stop answering one day. It covers ETFs,
 * shares, the Warsaw exchange, gold and currencies; it has no history of the WIG index (use an ETF on it).
 */
export interface Quote {
    symbol: string;
    name: string;
    currency: string;
    price: number;
    /** Adjusted for dividends and splits, oldest first. */
    history: { date: string; close: number }[];
}

/** Exchange suffixes of XTB's symbols → Yahoo's; the ones not listed are the same (`.DE`). */
const SUFFIXES: Record<string, string> = {
    US: '',
    UK: '.L',
    PL: '.WA',
    FR: '.PA',
    NL: '.AS',
    IT: '.MI',
    ES: '.MC',
    CH: '.SW',
    PT: '.LS',
    BE: '.BR',
};

export function toYahooSymbol(symbol: string): string {
    const [, ticker, exchange] = /^(.+)\.([A-Z]{2})$/.exec(symbol) ?? [];
    const suffix = exchange && SUFFIXES[exchange];
    return ticker && suffix !== undefined ? ticker + suffix : symbol;
}

interface Chart {
    chart: {
        result:
            | {
                  meta: { currency: string; regularMarketPrice: number; longName?: string; shortName?: string };
                  timestamp?: number[];
                  indicators: { quote: { close?: (number | null)[] }[]; adjclose?: { adjclose: (number | null)[] }[] };
              }[]
            | null;
        error: { description: string } | null;
    };
}

export async function fetchQuote(fetchPage: FetchPage, symbol: string): Promise<Quote> {
    const yahoo = encodeURIComponent(toYahooSymbol(symbol));
    const { status, body } = await fetchPage(
        `https://query1.finance.yahoo.com/v8/finance/chart/${yahoo}?range=5y&interval=1d`,
    );
    const chart = status === 200 || status === 404 ? (JSON.parse(body) as Chart).chart : undefined;
    const result = chart?.result?.[0];
    if (!result) {
        throw new Error(`${symbol}: ${chart?.error?.description ?? `HTTP ${status}`}`);
    }
    const { meta, indicators, timestamp = [] } = result;
    const closes = indicators.adjclose?.[0]?.adjclose ?? indicators.quote[0]?.close ?? [];
    // London quotes many shares in pence.
    const unit = meta.currency === 'GBp' ? 0.01 : 1;
    return {
        symbol,
        name: meta.longName ?? meta.shortName ?? '',
        currency: meta.currency === 'GBp' ? 'GBP' : meta.currency,
        price: meta.regularMarketPrice * unit,
        history: timestamp.flatMap((at, index) => {
            const close = closes[index];
            return close ? [{ date: new Date(at * 1000).toISOString().slice(0, 10), close: close * unit }] : [];
        }),
    };
}

/** The change in percent since the last close on or before `date`; null when the history is shorter. */
export function changeSince(history: Quote['history'], date: string): number | null {
    const last = history.at(-1);
    const before = history.findLast(row => row.date <= date);
    return last && before ? (last.close / before.close - 1) * 100 : null;
}

/** How far the last close is below the highest one, in percent. */
export function belowHigh(history: Quote['history']): number {
    const last = history.at(-1)?.close ?? 0;
    return (last / Math.max(...history.map(row => row.close)) - 1) * 100;
}

/** The history in zloty, each day at that day's rate (or the last one before it). */
export function toPln(history: Quote['history'], rates: Quote['history']): Quote['history'] {
    let index = -1;
    return history.flatMap(({ date, close }) => {
        while (rates[index + 1] && rates[index + 1]!.date <= date) {
            index++;
        }
        const rate = rates[index];
        return rate ? [{ date, close: close * rate.close }] : [];
    });
}
