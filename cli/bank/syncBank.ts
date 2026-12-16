import type { AccountRow, BankStore } from './BankStore.js';
import { STATEMENT_SESSION_PREFIX } from './BankStore.js';
import type { Balance, EnableBankingClient, Transaction, TransactionsPage } from './EnableBanking.js';

/** Days re-read before the newest booked transaction: banks book card payments days late. */
const OVERLAP_DAYS = 10;
/** A consent ending this soon is reported, so the person renews it before the feed stops. */
export const CONSENT_WARNING_DAYS = 14;
/** A guard against a bank that keeps returning a continuation key. */
const MAX_PAGES = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface BankSyncLine {
    alias: string;
    text: string;
    error: boolean;
}

/**
 * Reads balances and transactions of every account with a live consent: from a few days before the newest booked
 * transaction, or, the first time, as far back as the bank gives. One account failing does not stop the others.
 * Background access is limited by PSD2 to 4 reads a day per account without the person present.
 */
export async function syncBank(
    client: EnableBankingClient,
    store: BankStore,
    now: Date,
    options: { from?: string; only?: string } = {},
): Promise<BankSyncLine[]> {
    const lines: BankSyncLine[] = [];
    const accounts = store
        .listAccounts()
        // An account fed by imported statements has nothing to read from the API.
        .filter(account => !account.session_id.startsWith(STATEMENT_SESSION_PREFIX))
        .filter(account => !options.only || account.id === options.only);

    for (const account of accounts) {
        const daysLeft = consentDaysLeft(account, now);
        if (daysLeft <= 0) {
            lines.push({
                alias: account.alias,
                text: `consent expired ${account.valid_until.slice(0, 10)}: renew with \`bank connect "${account.aspsp_name}"\``,
                error: true,
            });
            continue;
        }

        try {
            const balances = await client.get<{ balances: Balance[] }>(`/accounts/${account.uid}/balances`);
            store.setBalance(account.id, balances.balances);

            const from = options.from ?? store.nextSyncFrom(account.id, OVERLAP_DAYS);
            const transactions = await fetchTransactions(client, account.uid, from);
            const stored = store.storeTransactions(account.id, transactions, now);
            store.setSynced(account.id, now, null);

            const warning =
                daysLeft <= CONSENT_WARNING_DAYS
                    ? `; consent ends in ${Math.ceil(daysLeft)} days, renew with \`bank connect "${account.aspsp_name}"\``
                    : '';
            lines.push({
                alias: account.alias,
                text:
                    `${stored.added} new, ${stored.updated} seen again, ${stored.pending} pending ` +
                    `(from ${from ?? 'the earliest the bank gives'})${warning}`,
                error: false,
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            store.setSynced(account.id, now, message);
            lines.push({ alias: account.alias, text: message, error: true });
        }
    }

    const internal = store.markInternalTransfers();
    if (internal > 0) {
        lines.push({ alias: '*', text: `${internal} transfers between own accounts marked internal`, error: false });
    }
    return lines;
}

export function consentDaysLeft(account: AccountRow, now: Date): number {
    return (new Date(account.valid_until).getTime() - now.getTime()) / DAY_MS;
}

async function fetchTransactions(client: EnableBankingClient, uid: string, from: string | undefined) {
    const all: Transaction[] = [];
    let continuationKey: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
        const result = await client.get<TransactionsPage>(`/accounts/${uid}/transactions`, {
            date_from: from,
            // The first read goes as far back as the bank allows; later ones only from `from`.
            strategy: from ? undefined : 'longest',
            continuation_key: continuationKey,
        });
        all.push(...result.transactions);
        if (!result.continuation_key) {
            return all;
        }
        continuationKey = result.continuation_key;
    }
    throw new Error(`more than ${MAX_PAGES} pages of transactions: stopped`);
}
