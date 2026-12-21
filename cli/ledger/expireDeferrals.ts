import type { Deferral, DeferralResult } from './DeferralStore.js';

/** The labels that say what happens to a deferred thread without the agent (docs/design/assistant D22). */
export const AUTO_LABELS = { trash: 'Auto/Kosz', archive: 'Auto/Archiwizacja' } as const;

export type AutoAction = keyof typeof AUTO_LABELS;

/** A thread as it is now; `null` instead of it when Gmail no longer has the thread. */
export interface DeferredThread {
    labels: readonly string[];
    /** When its newest message, drafts aside, arrived or was sent. */
    newestAt: number;
}

/** The mailbox the deferred threads are in. */
export interface DeferredMailbox {
    read(threadId: string): Promise<DeferredThread | null>;
    /** Moves the thread to the Trash or out of the inbox, and takes its `Auto/…` labels off. */
    apply(threadId: string, action: AutoAction): Promise<void>;
}

export interface ExpiryDecision {
    result: DeferralResult;
    reason: string;
}

/** What becomes of an expired item: only a thread that is as it was and carries one `Auto/…` label skips the agent. */
export function decideExpiry(deferral: Deferral, thread: DeferredThread | null): ExpiryDecision {
    if (deferral.source !== 'gmail') {
        return { result: 'review', reason: 'not a mail' };
    }
    if (!thread || thread.labels.includes('TRASH')) {
        return { result: 'gone', reason: 'already in the Trash or deleted' };
    }
    const actions = (Object.keys(AUTO_LABELS) as AutoAction[]).filter(name => thread.labels.includes(AUTO_LABELS[name]));
    const action = actions[0];
    if (!action) {
        return { result: 'review', reason: 'no Auto label' };
    }
    if (actions.length > 1) {
        return { result: 'review', reason: 'both Auto labels' };
    }
    if (thread.labels.includes('STARRED')) {
        return { result: 'review', reason: 'starred' };
    }
    if (thread.newestAt > deferral.happenedAt) {
        return { result: 'review', reason: 'a newer message in the thread' };
    }
    return { result: action, reason: AUTO_LABELS[action] };
}

export interface ExpireParams {
    expired: readonly Deferral[];
    /** Opened only when a mail has expired, so a run with nothing to do never signs in. */
    openMailbox: () => Promise<DeferredMailbox>;
    /** Called once a deferral has been dealt with; left out for a dry run, which also changes no mail. */
    finish?: (deferral: Deferral, result: DeferralResult) => void;
    report: (deferral: Deferral, decision: ExpiryDecision | { error: string }) => void;
}

/**
 * Deals with what has expired, one at a time. One that fails stays deferred and is tried again at the next run, and
 * the rest go on. Returns how many failed.
 */
export async function expireDeferrals(params: ExpireParams): Promise<number> {
    let mailbox: DeferredMailbox | undefined;
    let failed = 0;
    for (const deferral of params.expired) {
        try {
            const thread =
                deferral.source === 'gmail' ? await (mailbox ??= await params.openMailbox()).read(deferral.place) : null;
            const decision = decideExpiry(deferral, thread);
            if (params.finish) {
                if (mailbox && (decision.result === 'trash' || decision.result === 'archive')) {
                    await mailbox.apply(deferral.place, decision.result);
                }
                params.finish(deferral, decision.result);
            }
            params.report(deferral, decision);
        } catch (error) {
            failed += 1;
            params.report(deferral, { error: error instanceof Error ? error.message : String(error) });
        }
    }
    return failed;
}
