import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ExportRow } from './BankStore.js';
import { categoryLabel } from './categories.js';

const GENERATED =
    '> [!info] Plik generuje asystent z bazy transakcji (`bun umbra bank export`). Nie edytuj: zmiana zniknie przy ' +
    'następnym eksporcie. Poprawki kategorii zgłoś w rozmowie.';

/**
 * Money moved, not spent: to and from investments and the person's company. Listed per category, but left out of the
 * spending totals and shown on their own, so a transfer to the broker does not read as a month of spending.
 */
const CAPITAL = new Set(['investments', 'business']);

const MONTH_NAMES = [
    'styczeń',
    'luty',
    'marzec',
    'kwiecień',
    'maj',
    'czerwiec',
    'lipiec',
    'sierpień',
    'wrzesień',
    'październik',
    'listopad',
    'grudzień',
];

/**
 * Writes the person's money into the vault folder: `Wydatki.csv` (every booked transaction but own transfers, one
 * list), `Wydatki/<YYYY-MM>.md` (a month: totals per category, then its transactions) and `Finanse.md` (months and
 * categories at a glance). A file is rewritten only when its content changed. Returns the files written.
 */
export function exportFinance(rows: ExportRow[], dir: string, now: Date): string[] {
    mkdirSync(join(dir, 'Wydatki'), { recursive: true });
    const written: string[] = [];
    const write = (path: string, content: string) => {
        const file = join(dir, path);
        if (!existsSync(file) || readFileSync(file, 'utf8') !== content) {
            writeFileSync(file, content);
            written.push(path);
        }
    };

    write('Wydatki.csv', toCsv(rows));

    const months = groupBy(rows, row => row.date.slice(0, 7));
    for (const [month, monthRows] of months) {
        write(`Wydatki/${month}.md`, monthNote(month, monthRows, now));
    }
    write('Finanse.md', overview(months, now));
    return written;
}

function toCsv(rows: ExportRow[]): string {
    const header = ['data', 'kwota', 'waluta', 'kategoria', 'kategoria_id', 'kontrahent', 'opis', 'notatka', 'konto', 'id'];
    const lines = rows.map(row =>
        [
            row.date,
            row.amount.toFixed(2),
            row.currency,
            categoryLabel(row.category),
            row.category ?? '',
            row.counterparty ?? '',
            row.description ?? '',
            row.note ?? '',
            row.alias,
            String(row.id),
        ]
            .map(csvField)
            .join(','),
    );
    return [header.join(','), ...lines].join('\n') + '\n';
}

function csvField(value: string): string {
    return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function monthNote(month: string, rows: ExportRow[], now: Date): string {
    const totals = totalsByCategory(rows);
    const lines = [
        '---',
        'typ: wydatki',
        `miesiac: ${month}`,
        `wygenerowano: ${now.toISOString().slice(0, 10)}`,
        '---',
        '',
        `# Wydatki · ${monthTitle(month)}`,
        '',
        GENERATED,
        '',
        '## Podsumowanie',
        '',
        '| Kategoria | Wydane | Wpływy | Liczba |',
        '|---|--:|--:|--:|',
        ...totals.map(
            total =>
                `| ${total.label} | ${money(total.spent, total.currency)} | ${money(total.received, total.currency)} | ${total.count} |`,
        ),
        ...sumLines(rows.filter(row => !CAPITAL.has(row.category ?? ''))).map(
            sum => `| **Razem (bez inwestycji i firmy)** | **${money(sum.spent, sum.currency)}** | **${money(sum.received, sum.currency)}** | |`,
        ),
        '',
        '## Transakcje',
        '',
        '| Data | Kwota | Kategoria | Kontrahent | Opis | Konto |',
        '|---|--:|---|---|---|---|',
        ...rows.map(
            row =>
                `| ${row.date} | ${money(row.amount, row.currency)} | ${categoryLabel(row.category)} | ${cell(row.counterparty)} | ${cell(row.note ?? row.description)} | ${row.alias} |`,
        ),
        '',
    ];
    return lines.join('\n');
}

function overview(months: Map<string, ExportRow[]>, now: Date): string {
    const ordered = [...months.keys()].sort().reverse();
    const lastYear = ordered.slice(0, 12).flatMap(month => months.get(month) ?? []);
    const lines = [
        '---',
        'typ: finanse',
        `wygenerowano: ${now.toISOString().slice(0, 10)}`,
        '---',
        '',
        '# Finanse',
        '',
        GENERATED,
        '',
        'Wszystkie transakcje z kont prywatnych (ING, Revolut, karta kredytowa Revoluta) bez przesunięć między ' +
            'własnymi kontami. Pełna lista: [[Finanse/Wydatki.csv|Wydatki.csv]].',
        '',
        ...cardCoverage(months),
        '## Miesiące',
        '',
        'Wydane i wpływy bez inwestycji i przelewów z i do firmy; te są w ostatniej kolumnie (na plus: wróciło na konta).',
        '',
        '| Miesiąc | Wydane | Wpływy | Inwestycje i firma | Najwięcej poszło na |',
        '|---|--:|--:|--:|---|',
        ...ordered.map(month => {
            const all = months.get(month) ?? [];
            const rows = all.filter(row => !CAPITAL.has(row.category ?? ''));
            const pln = sumLines(rows).find(sum => sum.currency === 'PLN') ?? { spent: 0, received: 0, currency: 'PLN' };
            const capital = all
                .filter(row => CAPITAL.has(row.category ?? '') && row.currency === 'PLN')
                .reduce((sum, row) => sum + row.amount, 0);
            const top = totalsByCategory(rows)
                .filter(total => total.currency === 'PLN' && total.spent > 0)
                .sort((a, b) => b.spent - a.spent)
                .slice(0, 3)
                .map(total => `${total.label} ${money(total.spent, 'PLN')}`)
                .join(', ');
            return `| [[Finanse/Wydatki/${month}\\|${monthTitle(month)}]] | ${money(pln.spent, 'PLN')} | ${money(pln.received, 'PLN')} | ${money(capital, 'PLN')} | ${top} |`;
        }),
        '',
        `## Kategorie (ostatnie ${Math.min(12, ordered.length)} mies.)`,
        '',
        '| Kategoria | Wydane | Wpływy | Liczba |',
        '|---|--:|--:|--:|',
        ...totalsByCategory(lastYear)
            .sort((a, b) => b.spent - a.spent)
            .map(
                total =>
                    `| ${total.label} | ${money(total.spent, total.currency)} | ${money(total.received, total.currency)} | ${total.count} |`,
            ),
        '',
    ];
    return lines.join('\n');
}

/** Since when the credit card's purchases are known: before its first imported statement, only its repayments are. */
function cardCoverage(months: Map<string, ExportRow[]>): string[] {
    const first = [...months.values()]
        .flat()
        .filter(row => row.alias === 'revolut-credit')
        .map(row => row.date)
        .sort()[0];
    if (!first) {
        return [];
    }
    return [
        `> [!warning] Zakupy kartą kredytową Revoluta są tu od wyciągu za ${monthTitle(first.slice(0, 7))} (pierwszego wczytanego). ` +
            'Wcześniej widać tylko spłaty karty, więc tamte miesiące pokazują mniej wydatków, niż było.',
        '',
    ];
}

interface Total {
    label: string;
    currency: string;
    spent: number;
    received: number;
    count: number;
}

function totalsByCategory(rows: ExportRow[]): Total[] {
    const totals = new Map<string, Total>();
    for (const row of rows) {
        const label = categoryLabel(row.category);
        const key = `${label}|${row.currency}`;
        const total = totals.get(key) ?? { label, currency: row.currency, spent: 0, received: 0, count: 0 };
        if (row.amount < 0) {
            total.spent -= row.amount;
        } else {
            total.received += row.amount;
        }
        total.count++;
        totals.set(key, total);
    }
    return [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency) || b.spent - a.spent);
}

function sumLines(rows: ExportRow[]) {
    const sums = new Map<string, { currency: string; spent: number; received: number }>();
    for (const row of rows) {
        const sum = sums.get(row.currency) ?? { currency: row.currency, spent: 0, received: 0 };
        if (row.amount < 0) {
            sum.spent -= row.amount;
        } else {
            sum.received += row.amount;
        }
        sums.set(row.currency, sum);
    }
    return [...sums.values()].sort((a, b) => (a.currency === 'PLN' ? -1 : b.currency === 'PLN' ? 1 : 0));
}

function money(value: number, currency: string): string {
    if (value === 0) {
        return '';
    }
    const formatted = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
    return `${formatted.replace(/ /g, ' ')} ${currency === 'PLN' ? 'zł' : currency}`;
}

function cell(value: string | null): string {
    return (value ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function monthTitle(month: string): string {
    const [year, number] = month.split('-');
    return `${MONTH_NAMES[Number(number) - 1] ?? number} ${year}`;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const group = groups.get(key(item)) ?? [];
        group.push(item);
        groups.set(key(item), group);
    }
    return groups;
}
