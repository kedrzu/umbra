import type { GmailClient } from '@nzyme/gmail-cli/defineGmailClient.js';
import { ensureLabel } from '@nzyme/gmail-cli/ensureLabel.js';
import { findLabel } from '@nzyme/gmail-cli/utils/findLabel.js';

/** The labels that say what happens to a deferred thread without the agent (docs/design/assistant D22). */
export const AUTO_LABELS = { trash: 'Auto/Kosz', archive: 'Auto/Archiwizacja' } as const;

export type AutoAction = keyof typeof AUTO_LABELS;

export const AUTO_ACTIONS = Object.keys(AUTO_LABELS) as AutoAction[];

/** A thread as it is now. */
export interface DeferredThread {
    labels: readonly string[];
    /** When its newest message, drafts aside, arrived or was sent. */
    newestAt: number;
}

export interface GmailMailbox {
    /** The thread, or `null` when Gmail no longer has it. */
    read(threadId: string): Promise<DeferredThread | null>;
    /** Moves the thread to the Trash or out of the inbox, and takes its `Auto/…` labels off. */
    apply(threadId: string, action: AutoAction): Promise<void>;
    /** Puts the thread under the action's `Auto/…` label, or with `null` under none of them. */
    setAction(threadId: string, action: AutoAction | null): Promise<void>;
}

/** The mailbox of deferred threads over the Gmail API. */
export async function openGmailMailbox(client: GmailClient): Promise<GmailMailbox> {
    const { gmail, call } = client;
    const labels = (await gmail.users.labels.list({ userId: 'me' }, call)).data.labels ?? [];

    /** The ids of the `Auto/…` labels that exist, but for the one left out. */
    function autoLabelIds(except?: AutoAction): string[] {
        return AUTO_ACTIONS.flatMap(action => {
            const id = action === except ? undefined : findLabel(labels, AUTO_LABELS[action])?.id;
            return id ? [id] : [];
        });
    }

    async function modify(threadId: string, addLabelIds: string[], removeLabelIds: string[]): Promise<void> {
        if (addLabelIds.length + removeLabelIds.length > 0) {
            await gmail.users.threads.modify({ userId: 'me', id: threadId, requestBody: { addLabelIds, removeLabelIds } }, call);
        }
    }

    return {
        async read(threadId): Promise<DeferredThread | null> {
            try {
                const { data } = await gmail.users.threads.get({ userId: 'me', id: threadId, format: 'minimal' }, call);
                const messages = (data.messages ?? []).filter(message => !message.labelIds?.includes('DRAFT'));
                const names = messages.flatMap(message => message.labelIds ?? []).map(
                    id => labels.find(label => label.id === id)?.name ?? id,
                );
                return {
                    labels: [...new Set(names)],
                    newestAt: Math.max(0, ...messages.map(message => Number(message.internalDate))),
                };
            } catch (error) {
                if (isNotFound(error)) {
                    return null;
                }
                throw error;
            }
        },
        async apply(threadId, action) {
            await (action === 'trash'
                ? modify(threadId, ['TRASH'], autoLabelIds())
                : modify(threadId, [], ['INBOX', ...autoLabelIds()]));
        },
        async setAction(threadId, action) {
            const label = action && (await ensureLabel({ client, labels, name: AUTO_LABELS[action] }));
            if (label?.created) {
                // The next thread finds it instead of creating it again, which Gmail refuses.
                labels.push({ id: label.id, name: label.name });
            }
            await modify(threadId, label ? [label.id] : [], autoLabelIds(action ?? undefined));
        },
    };
}

function isNotFound(error: unknown): boolean {
    const { status, code } = error as { status?: unknown; code?: unknown };
    return Number(status ?? code) === 404;
}
