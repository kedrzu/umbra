import { homedir } from 'node:os';
import { join } from 'node:path';

import type { LedgerSource } from '@nzyme/assistant/ledger/LedgerSource.js';
import { defineGmailLedgerSource } from '@nzyme/assistant/ledger/sources/gmail/defineGmailLedgerSource.js';
import { defineWhatsAppLedgerSource } from '@nzyme/assistant/ledger/sources/whatsapp/defineWhatsAppLedgerSource.js';
import { defineEnvVariable } from '@nzyme/ioc/defineEnvVariable.js';

import { TodoistLedgerSource } from './ledger/TodoistLedgerSource.js';
import { PERSONAL_GMAIL, UmbraGmail } from './UmbraGmail.js';

/**
 * The ledger file (docs/design/assistant D3): what reached the person and what the assistant made of it. State, not
 * configuration, and private, so it lives outside the (public) repo, on the Mac's encrypted disk.
 */
export const UMBRA_LEDGER = defineEnvVariable('UMBRA_LEDGER', {
    default: () => join(homedir(), '.umbra', 'ledger.sqlite'),
});

/** The sources `ledger sync` reads, in this order: the long first Gmail import last. */
export const UMBRA_LEDGER_SOURCES: readonly LedgerSource[] = [
    TodoistLedgerSource,
    // Every chat (D9): mostly private talk, read for commitments and what to remember.
    defineWhatsAppLedgerSource({ chats: 'all' }),
    // The personal account only (D8). Mail the old routine processed (AI/Done) comes in as handled.
    defineGmailLedgerSource({
        gmail: UmbraGmail,
        account: PERSONAL_GMAIL,
        handledLabel: 'AI/Done',
        // Mail the person said the agent need not read: their Gmail filters label it (D14).
        skip: message => message.labels.includes('AI/Skip'),
        link: threadId => `https://mail.google.com/mail/?authuser=${PERSONAL_GMAIL}#all/${threadId}`,
    }),
];
