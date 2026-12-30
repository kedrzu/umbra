import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';

import { fetchMarketPage, fetchRates } from '../market/syncMarket.js';
import { PERSONAL_GMAIL, UmbraGmail } from '../UmbraGmail.js';
import { importXtbStatements } from './importXtbStatements.js';
import { UmbraInvestStore } from './InvestStore.js';
import type { Quote } from './quotes.js';
import { belowHigh, changeSince, fetchQuote, toPln } from './quotes.js';
import { UmbraXtbPdf } from './XtbPdf.js';

abstract class InvestCommand extends Command {
    get store() {
        return this.container.resolve(UmbraInvestStore);
    }

    write(fields: (string | number)[]) {
        this.context.stdout.write(formatTsvLine(fields));
    }
}

const percent = (value: number | null) => (value === null ? '-' : `${value.toFixed(1)}%`);

function daysAgo(days: number): string {
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

class InvestSyncCommand extends InvestCommand {
    static override paths = [['invest', 'sync']];
    static override usage = Command.Usage({
        category: 'Invest',
        description: 'Read the XTB statements that came by mail: holdings each quarter, orders after each trading day',
        details: `
            One line per statement read; \`NOT READ\` (exit code 1) when one fails, \`GAP\` when a quarter's holdings do
            not follow from the previous ones and the orders, so a confirmation is missing.
        `,
    });

    override async run() {
        const client = await this.container.resolve(UmbraGmail).authorize(PERSONAL_GMAIL);
        const results = await importXtbStatements(client, this.store, this.container.resolve(UmbraXtbPdf));
        for (const { text, error } of results) {
            this.context.stdout.write(`${error ? 'NOT READ ' : ''}${text}\n`);
        }
        for (const gap of this.store.findGaps()) {
            this.context.stdout.write(`GAP ${gap}\n`);
        }
        this.context.stdout.write(`${results.length} new statements\n`);
        return results.some(result => result.error) ? 1 : 0;
    }
}

class InvestPortfolioCommand extends InvestCommand {
    static override paths = [['invest', 'portfolio']];
    static override usage = Command.Usage({
        category: 'Invest',
        description: 'What the accounts hold now, at current prices, in PLN',
        details: `
            Units come from the last quarterly statement and the orders confirmed since; cash is only as fresh as the
            last statement (its day is printed), so later deposits and transfers are missing. Then every instrument
            across accounts, by ISIN. Columns: account, symbol, units, price, value in PLN, share.
        `,
    });

    override async run() {
        const accounts = this.store.listAccounts();
        if (!accounts.length) {
            throw new UsageError('No statements yet: run `invest sync`');
        }
        const symbols = [...new Set(accounts.flatMap(account => [...account.units.keys()]))];
        const [rates, ...quotes] = await Promise.all([
            fetchRates(fetchMarketPage),
            ...symbols.map(symbol => fetchQuote(fetchMarketPage, symbol)),
        ]);
        const bySymbol = new Map(quotes.map(quote => [quote.symbol, quote]));
        const pln = (amount: number, currency: string) => {
            const rate = currency === 'PLN' ? 1 : rates[currency];
            if (!rate) {
                throw new Error(`No exchange rate for ${currency}`);
            }
            return amount * rate;
        };

        const rows = accounts.flatMap(account => [
            ...[...account.units].map(([symbol, units]) => {
                const quote = bySymbol.get(symbol)!;
                const instrument = this.store.findInstrument(symbol);
                return {
                    account: account.label,
                    symbol,
                    units: units.toFixed(4),
                    price: `${quote.price.toFixed(2)} ${quote.currency}`,
                    value: pln(units * quote.price, quote.currency),
                    key: instrument?.isin ?? symbol,
                    name: quote.name,
                };
            }),
            {
                account: account.label,
                symbol: `cash (${account.cashDate})`,
                units: '',
                price: `${account.cash.toFixed(2)} ${account.currency}`,
                value: pln(account.cash, account.currency),
                key: 'cash',
                name: 'cash',
            },
        ]);
        const total = rows.reduce((sum, row) => sum + row.value, 0);
        const share = (value: number) => percent((value / total) * 100);
        for (const row of rows) {
            this.write([row.account, row.symbol, row.units, row.price, Math.round(row.value), share(row.value)]);
        }
        this.context.stdout.write(`\ntotal\t${Math.round(total)} PLN\n`);
        const groups = Object.values(Object.groupBy(rows, row => row.key)).map(group => ({
            name: group![0]!.name,
            value: group!.reduce((sum, row) => sum + row.value, 0),
        }));
        for (const { name, value } of groups.sort((a, b) => b.value - a.value)) {
            this.write([name, Math.round(value), share(value)]);
        }
    }
}

class InvestQuoteCommand extends InvestCommand {
    static override paths = [['invest', 'quote']];
    static override usage = Command.Usage({
        category: 'Invest',
        description: 'Prices and returns, one line per instrument',
        details: `
            Symbols as in XTB (CSPX.UK, CDR.PL, AAPL.US) or Yahoo Finance (CDR.WA). Returns include dividends. Columns:
            symbol, name, price, then in the instrument's currency: 1 day, 1 month, 1 year, below the 5-year high;
            then in PLN: 1 year, 5 years in total.
        `,
        examples: [['Two ETFs and a share', 'invest quote VWCE.DE CSPX.UK CDR.PL']],
    });

    symbols = Option.Rest({ required: 1, name: 'symbol' });

    override async run() {
        const results = await Promise.allSettled(this.symbols.map(symbol => fetchQuote(fetchMarketPage, symbol)));
        const quotes = results.flatMap(result => (result.status === 'fulfilled' ? [result.value] : []));
        const currencies = [...new Set(quotes.map(quote => quote.currency))].filter(currency => currency !== 'PLN');
        const rates = new Map(
            await Promise.all(
                currencies.map(
                    async currency =>
                        [currency, (await fetchQuote(fetchMarketPage, `${currency}PLN=X`)).history] as const,
                ),
            ),
        );
        for (const [index, result] of results.entries()) {
            if (result.status === 'rejected') {
                this.write([this.symbols[index]!, `NOT FOUND: ${(result.reason as Error).message}`]);
                continue;
            }
            this.write(this.describe(result.value, rates));
        }
        return results.some(result => result.status === 'rejected') ? 1 : 0;
    }

    private describe(quote: Quote, rates: Map<string, Quote['history']>) {
        const { history } = quote;
        const pln = quote.currency === 'PLN' ? history : toPln(history, rates.get(quote.currency)!);
        // Five years back, with a week's margin: Yahoo's range starts on the first session after that day.
        const fiveYears = pln[0] && pln[0].date <= daysAgo(5 * 365 - 7) ? changeSince(pln, pln[0].date) : null;
        return [
            quote.symbol,
            quote.name,
            `${quote.price.toFixed(2)} ${quote.currency}`,
            percent(changeSince(history, history.at(-2)?.date ?? '')),
            percent(changeSince(history, daysAgo(30))),
            percent(changeSince(history, daysAgo(365))),
            percent(belowHigh(history)),
            percent(changeSince(pln, daysAgo(365))),
            percent(fiveYears),
        ];
    }
}

class InvestOrdersCommand extends InvestCommand {
    static override paths = [['invest', 'orders']];
    static override usage = Command.Usage({
        category: 'Invest',
        description: 'Confirmed orders, oldest first; units below zero were sold',
        details: 'Columns: date, account, symbol, units, price, conversion and commission in the account currency.',
    });

    override async run() {
        for (const row of this.store.listOrders()) {
            const price = `${row.price} ${row.currency}`;
            this.write([row.date, row.account, row.symbol, row.units, price, row.cost.toFixed(2)]);
        }
    }
}

class InvestLabelCommand extends InvestCommand {
    static override paths = [['invest', 'label']];
    static override usage = Command.Usage({
        category: 'Invest',
        description: 'Name an account, so the portfolio shows what it is',
        examples: [['A retirement account', 'invest label 12345678 IKE']],
    });

    account = Option.String({ name: 'account' });
    label = Option.String({ name: 'label' });

    override async run() {
        if (!this.store.setLabel(this.account, this.label)) {
            throw new UsageError(`No statement of account ${this.account}`);
        }
    }
}

/** `invest …`: the XTB portfolio from mailed statements and market prices, read-only: nothing here can trade. */
export function defineInvestCommands(): CommandClass[] {
    return [InvestSyncCommand, InvestPortfolioCommand, InvestQuoteCommand, InvestOrdersCommand, InvestLabelCommand];
}
