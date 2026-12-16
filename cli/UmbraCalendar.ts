import { homedir } from 'node:os';
import { join } from 'node:path';

import type { CalendarCommandsOptions } from '@nzyme/gcal-cli/CalendarCommandsOptions.js';
import { defineCalendarFileJournal } from '@nzyme/gcal-cli/defineCalendarFileJournal.js';

import { CALENDAR_TOKENS } from './secrets.js';
import { PERSONAL_GMAIL } from './UmbraGmail.js';
import { UmbraGoogleClients } from './UmbraGoogleClients.js';
import { UmbraKeychain } from './UmbraKeychain.js';

/**
 * Every event the assistant created, changed or deleted, with the event before and after (docs/design/assistant
 * D18): how a later agent finds what to restore. Private state next to the ledger, outside the (public) repo.
 */
export const UMBRA_CALENDAR_JOURNAL = join(homedir(), '.umbra', 'calendar-journal.jsonl');

/**
 * `bun umbra calendar`: the personal account (with the shared and reminder calendars) and the work one, read only to
 * know when the person is busy (D10). Changing and deleting is the assistant's own call (D18), journaled.
 */
export const UMBRA_CALENDAR_OPTIONS: CalendarCommandsOptions = {
    auth: {
        store: UmbraKeychain,
        tokens: CALENDAR_TOKENS,
        client: UmbraGoogleClients,
        accounts: [PERSONAL_GMAIL, 'kedrzu@healed.care'],
    },
    journal: defineCalendarFileJournal({ path: UMBRA_CALENDAR_JOURNAL }),
};
