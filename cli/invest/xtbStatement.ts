/**
 * Statements XTB mails as PDFs (Polish), as `pdftotext -layout` prints them. XTB closed its API, so they are the only
 * feed: the quarterly statement lists everything an account holds, the daily one the orders filled that day.
 *
 * Every table's heading carries its number of rows, and the parser must read exactly as many, so a changed layout
 * fails instead of losing a position. A position is split in two tables, whole units (OMI) and fractional rights
 * ("Prawa ułamkowe"), which are added up by the reader.
 */
export interface XtbStatement {
    kind: 'quarterly' | 'daily';
    account: string;
    /** The day whose end the balance is from, YYYY-MM-DD. */
    date: string;
    currency: string;
    cash: number;
    value: number;
    holdings: XtbHolding[];
    orders: XtbOrder[];
}

export interface XtbHolding {
    symbol: string;
    name: string;
    isin: string;
    units: number;
}

export interface XtbOrder {
    number: string;
    fractional: boolean;
    symbol: string;
    date: string;
    /** Signed: plus is bought, minus is sold. */
    units: number;
    price: number;
    currency: string;
    /** Conversion and commission in the account's currency, as a positive number. */
    cost: number;
}

const NUMBER = String.raw`-?\d[\d \u00a0]*,\d+`;
const SUMMARY = new RegExp(String.raw`\s(\d{6,9})\s{2,}([A-Z]{3})\s{2,}(${NUMBER})\s{2,}(${NUMBER})\s`);
const HEADING = /^\s*([^\d\s].*?)\s*\((\d+)\)\s*$/;
const HOLDING = new RegExp(
    String.raw`^\s*\d+\s{2,}(\S+)\s{2,}(\S.*?)\s{2,}([A-Z]{2}[A-Z0-9]{9}\d)\s{2,}.*\s{2,}[\d \u00a0]+\.\d+ [A-Z]{3}\s{2,}(${NUMBER})\s*$`,
);
const ORDER = new RegExp(
    String.raw`^\s*\d+\s{2,}(\d+)\s{2,}(\S+)\s{2,}.*?\s(${NUMBER})\s+(\d\d\.\d\d\.\d{4})\s+\S+\s+(${NUMBER})\s{2,}${NUMBER}\s{2,}.*?\s([A-Z]{3})\s.*?(${NUMBER})\s*$`,
);

export function parseXtbStatement(text: string): XtbStatement {
    const quarterly = /Kwartalne zestawienie[\s\S]*?Okres od \S+ do (\d\d\.\d\d\.\d{4})/.exec(text);
    const daily = /Potwierdzenie zleceń wykonanych w dniu (\d\d\.\d\d\.\d{4})/.exec(text);
    const summary = SUMMARY.exec(text);
    const day = quarterly?.[1] ?? daily?.[1];
    if (!day || !summary) {
        throw new Error('Not a quarterly or daily XTB statement, or its layout changed');
    }

    const statement: XtbStatement = {
        kind: quarterly ? 'quarterly' : 'daily',
        account: summary[1]!,
        date: isoDate(day),
        currency: summary[2]!,
        cash: parseNumber(summary[3]!),
        value: parseNumber(summary[4]!),
        holdings: [],
        orders: [],
    };

    let heading = '';
    let expected = 0;
    for (const line of text.split(/[\n\f]/)) {
        const title = HEADING.exec(line);
        if (title) {
            heading = title[1]!;
            expected += Number(title[2]);
            continue;
        }
        const holding = HOLDING.exec(line);
        if (holding && quarterly) {
            const [, symbol = '', name = '', isin = '', units = ''] = holding;
            statement.holdings.push({ symbol, name, isin, units: parseNumber(units) });
            continue;
        }
        const order = ORDER.exec(line);
        if (order && daily) {
            const [, number = '', symbol = '', units = '', date = '', price = '', currency = '', cost = ''] = order;
            const side = /sprzedaży/.test(heading) ? -1 : /kupna/.test(heading) ? 1 : 0;
            if (!side) {
                throw new Error(`Neither bought nor sold: "${heading}"`);
            }
            statement.orders.push({
                number,
                fractional: /ułamkowych/i.test(heading),
                symbol,
                date: isoDate(date),
                units: side * parseNumber(units),
                price: parseNumber(price),
                currency,
                cost: Math.abs(parseNumber(cost)),
            });
        }
    }

    const read = statement.holdings.length + statement.orders.length;
    if (read !== expected || (daily && !read)) {
        throw new Error(`Read ${read} rows, the statement announces ${expected}: its layout changed`);
    }
    return statement;
}

function parseNumber(text: string): number {
    return Number(text.replace(/[ \u00a0]/g, '').replace(',', '.'));
}

function isoDate(date: string): string {
    return date.split('.').reverse().join('-');
}
