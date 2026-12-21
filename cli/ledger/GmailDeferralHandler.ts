import type { LedgerExpiryDecision } from '@nzyme/assistant/ledger/LedgerDeferralHandler.js';
import { defineLedgerDeferralHandler } from '@nzyme/assistant/ledger/LedgerDeferralHandler.js';
import type { LedgerDeferral } from '@nzyme/assistant/ledger/LedgerDeferrals.js';
import { LedgerDeferrals } from '@nzyme/assistant/ledger/LedgerDeferrals.js';

import { PERSONAL_GMAIL, UmbraGmail } from '../UmbraGmail.js';

import type { AutoAction, DeferredThread, GmailMailbox } from './openGmailMailbox.js';
import { AUTO_ACTIONS, AUTO_LABELS, openGmailMailbox } from './openGmailMailbox.js';

/**
 * What `ledger expire` does with deferred mail without the agent (docs/design/assistant D22). The `Auto/…` label on the
 * thread decides when the day comes, so the person changes their mind by taking it off in Gmail.
 */
export const GmailDeferralHandler = defineLedgerDeferralHandler({
    name: 'GmailDeferralHandler',
    actions: {
        trash: `the mail's thread goes to the Trash, unless its label \`${AUTO_LABELS.trash}\` was taken off`,
        archive: `the mail's thread leaves the inbox, unless its label \`${AUTO_LABELS.archive}\` was taken off`,
    },
    covers: item => item.source === 'gmail',
    deps: { gmail: UmbraGmail, deferrals: LedgerDeferrals },
    setup({ gmail, deferrals }) {
        let opened: Promise<GmailMailbox> | undefined;
        /** What this command already did, by thread: doing it took the label off, and other items may share the thread. */
        const done = new Map<string, AutoAction>();

        return {
            async choose(item, action) {
                await (await mailbox()).setAction(item.place, action);
            },
            async decide(deferral) {
                const action = done.get(deferral.item.place);
                if (action) {
                    return { result: action, reason: 'done with another mail of the thread' };
                }
                return decideExpiry(await (await mailbox()).read(deferral.item.place), readUntil(deferral));
            },
            async perform({ item }, action) {
                if (!done.has(item.place)) {
                    await (await mailbox()).apply(item.place, action);
                    done.set(item.place, action);
                }
            },
        };

        function mailbox(): Promise<GmailMailbox> {
            return (opened ??= gmail.authorize(PERSONAL_GMAIL).then(openGmailMailbox));
        }

        /** The newest mail of the thread that was deferred until the same day or an earlier one. */
        function readUntil({ item, until }: LedgerDeferral): Date {
            const times = deferrals
                .listOpen()
                .filter(other => other.item.source === item.source && other.item.place === item.place && other.until <= until)
                .map(other => other.item.happenedAt.getTime());
            return new Date(Math.max(item.happenedAt.getTime(), ...times));
        }
    },
});

/**
 * What becomes of an expired mail: only a thread with one `Auto/…` label, no star and nothing newer than what was
 * deferred skips the agent.
 */
export function decideExpiry(thread: DeferredThread | null, readUntil: Date): LedgerExpiryDecision<AutoAction> {
    if (!thread || thread.labels.includes('TRASH')) {
        return { result: 'gone', reason: 'already in the Trash or deleted' };
    }
    const [action, ...others] = AUTO_ACTIONS.filter(name => thread.labels.includes(AUTO_LABELS[name]));
    if (!action) {
        return { result: 'review', reason: 'no Auto label' };
    }
    if (others.length > 0) {
        return { result: 'review', reason: 'both Auto labels' };
    }
    if (thread.labels.includes('STARRED')) {
        return { result: 'review', reason: 'starred' };
    }
    if (thread.newestAt > readUntil.getTime()) {
        return { result: 'review', reason: 'a newer message in the thread' };
    }
    return { result: action, reason: AUTO_LABELS[action] };
}
