import { LedgerClock } from '@nzyme/assistant/ledger/LedgerClock.js';
import { LedgerItems } from '@nzyme/assistant/ledger/LedgerItems.js';
import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';

import { PERSONAL_GMAIL, UmbraGmail } from '../UmbraGmail.js';

import { addDays, DeferralStore, parseLocalDay } from './DeferralStore.js';
import type { AutoAction } from './expireDeferrals.js';
import { AUTO_LABELS, expireDeferrals } from './expireDeferrals.js';
import { openGmailMailbox } from './openGmailMailbox.js';

const ACTIONS: Record<string, AutoAction | null> = { trash: 'trash', archive: 'archive', review: null };

abstract class DeferralCommand extends Command {
    get store() {
        return this.container.resolve(DeferralStore);
    }

    now(): Date {
        return this.container.resolve(LedgerClock)();
    }

    async openMailbox() {
        return openGmailMailbox(await this.container.resolve(UmbraGmail).authorize(PERSONAL_GMAIL));
    }

    write(fields: (string | number | null)[]) {
        this.context.stdout.write(formatTsvLine(fields.map(field => field ?? '')));
    }

    /** The day `value` names, or a usage error. */
    parseDay(option: string, value: string): Date {
        const day = parseLocalDay(value);
        if (!day) {
            throw new UsageError(`${option} takes a date YYYY-MM-DD, got "${value}".`);
        }
        return day;
    }
}

class LedgerDeferCommand extends DeferralCommand {
    static override paths = [['ledger', 'defer']];
    static override usage = Command.Usage({
        category: 'Ledger',
        description: 'Come back to items later: trash or archive the mail then, or read it again',
        details: `
            From the day \`--until\` names (or \`--days\` after the item arrived), \`ledger expire\` deals with the item.
            \`--then trash\` and \`--then archive\` put the mail's thread under \`${AUTO_LABELS.trash}\` or
            \`${AUTO_LABELS.archive}\`, and expire does it without the agent. \`--then review\` (the default) leaves no
            such label: the item goes back to the queue, as new. The label decides when the time comes, so the person
            changes their mind by taking it off in Gmail.

            Mark the item processed as well (\`ledger mark\`): deferring alone leaves it in the queue. Deferring it again
            replaces the date and the action.
        `,
        examples: [
            ['An alert to bin a week after it came', 'ledger defer 33071 --days 7 --then trash'],
            ['A concert on 13 April', 'ledger defer 27120 --until 2027-04-14 --then archive'],
            ['A question to come back to', 'ledger defer 31002 --until 2027-01-10 --note "czy odpisali"'],
        ],
    });

    ids = Option.Rest({ required: 1 });
    until = Option.String('--until', { description: 'YYYY-MM-DD: dealt with from this day on' });
    days = Option.String('--days', { description: 'Instead of --until: this many days after the item arrived' });
    action = Option.String('--then', 'review', { description: 'trash | archive | review' });
    note = Option.String('--note', { description: 'What to look at when it comes back' });

    override async run() {
        const action = Object.hasOwn(ACTIONS, this.action) ? ACTIONS[this.action] : undefined;
        if (action === undefined) {
            throw new UsageError(`--then is one of trash, archive, review, got "${this.action}".`);
        }
        if ((this.until == null) === (this.days == null)) {
            throw new UsageError('Pass either --until or --days.');
        }
        const until = this.until == null ? null : this.parseDay('--until', this.until);
        const days = Number(this.days ?? 0);
        if (!until && (!Number.isInteger(days) || days < 1)) {
            throw new UsageError(`--days takes a whole number of days, got "${this.days}".`);
        }

        // Everything is checked before anything is written.
        const ledger = this.container.resolve(LedgerItems);
        const items = [...new Set(this.ids)].map(id => {
            const item = /^\d+$/.test(id) ? ledger.get(Number(id))?.item : undefined;
            if (!item) {
                throw new UsageError(`No item ${id} in the ledger.`);
            }
            if (action && item.source !== 'gmail') {
                throw new UsageError(`Item ${id} is not a mail (${item.source}): only --then review.`);
            }
            return item;
        });

        const mailbox = items.some(item => item.source === 'gmail') ? await this.openMailbox() : null;
        for (const item of items) {
            // The label first: a date without the label it was given would only bring the item back to be read.
            if (item.source === 'gmail') {
                await mailbox?.setAction(item.place, action);
            }
            const date = until ?? addDays(item.happenedAt, days);
            this.store.defer({ itemId: item.id, until: date, note: this.note ?? null, at: this.now() });
            this.write([item.id, formatDay(date), this.action, item.title]);
        }
    }
}

class LedgerDeferredCommand extends DeferralCommand {
    static override paths = [['ledger', 'deferred']];
    static override usage = Command.Usage({
        category: 'Ledger',
        description: 'What is deferred, the soonest first',
        details: 'One line per item: id, the day it is dealt with, source, title, note. The action is the label in Gmail.',
        examples: [['Everything deferred', 'ledger deferred']],
    });

    override run() {
        for (const row of this.store.listOpen()) {
            this.write([row.itemId, formatDay(new Date(row.until)), row.source, row.title, row.note]);
        }
    }
}

class LedgerExpireCommand extends DeferralCommand {
    static override paths = [['ledger', 'expire']];
    static override usage = Command.Usage({
        category: 'Ledger',
        description: 'Deal with what was deferred until now, before the queue is read',
        details: `
            A thread under \`${AUTO_LABELS.trash}\` goes to the Trash (30 days to take it back), one under
            \`${AUTO_LABELS.archive}\` out of the inbox. Everything else goes back to the queue: an item with no such
            label or with both, a starred thread, one with a newer message, anything that is not a mail.

            One line per item: id, what was done (\`trash\`, \`archive\`, \`review\`, \`gone\`), why, title, note. An item
            that fails stays deferred for the next run, and the command exits 1.
        `,
        examples: [
            ['Before the agent reads the queue', 'ledger expire'],
            ['What it would do on a day to come, changing nothing', 'ledger expire --dry-run --on 2027-04-14'],
        ],
    });

    dryRun = Option.Boolean('--dry-run', false, { description: 'Print it and change nothing' });
    on = Option.String('--on', { description: 'With --dry-run: as if it were this day' });

    override async run() {
        if (this.on != null && !this.dryRun) {
            throw new UsageError('--on goes only with --dry-run.');
        }
        const now = this.on == null ? this.now() : this.parseDay('--on', this.on);
        const failed = await expireDeferrals({
            expired: this.store.listExpired(now),
            openMailbox: () => this.openMailbox(),
            finish: this.dryRun ? undefined : (deferral, result) => this.store.finish(deferral, result, now),
            report: (deferral, decision) => {
                const [what, why] = 'error' in decision ? ['FAILED', decision.error] : [decision.result, decision.reason];
                this.write([deferral.itemId, what, why, deferral.title, deferral.note]);
            },
        });
        return failed > 0 ? 1 : 0;
    }
}

/** `ledger defer`, `deferred` and `expire`: umbra's own, beside the package's ledger commands (D22). */
export function defineDeferralCommands(): CommandClass[] {
    return [LedgerDeferCommand, LedgerDeferredCommand, LedgerExpireCommand];
}

function formatDay(date: Date): string {
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
