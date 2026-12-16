import { defineGmailClient } from '@nzyme/gmail-cli/defineGmailClient.js';
import { gmailService } from '@nzyme/gmail-cli/gmailService.js';
import type { GoogleAuthOptions } from '@nzyme/google-auth/GoogleAuthOptions.js';
import { defineGoogleAuth } from '@nzyme/google-auth/defineGoogleAuth.js';

import { GMAIL_TOKENS } from './secrets.js';
import { UmbraGoogleClients } from './UmbraGoogleClients.js';
import { UmbraKeychain } from './UmbraKeychain.js';

/** The personal account: the only one the assistant's ledger reads (sigma.clinic is OpenSpace's). */
export const PERSONAL_GMAIL = 'kedrzu@gmail.com';

/** The Gmail sign-in, kept in the keychain: what `bun umbra gmail` and the ledger's Gmail source both use. */
export const UMBRA_GMAIL_AUTH: GoogleAuthOptions = {
    store: UmbraKeychain,
    tokens: GMAIL_TOKENS,
    client: UmbraGoogleClients,
    accounts: [PERSONAL_GMAIL],
};

/** Gmail as the person, signed in with `bun umbra gmail auth`: what the ledger reads mail through. */
export const UmbraGmail = defineGmailClient({
    prefix: 'gmail',
    service: gmailService,
    auth: defineGoogleAuth(UMBRA_GMAIL_AUTH),
});
