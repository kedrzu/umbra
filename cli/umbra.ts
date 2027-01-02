#!/usr/bin/env bun
import { defineLedgerCommands } from '@nzyme/assistant/ledger/defineLedgerCommands.js';
import { LedgerDatabasePath } from '@nzyme/assistant/ledger/LedgerDatabase.js';
import { defineGmailDeferralHandler } from '@nzyme/assistant/ledger/sources/gmail/defineGmailDeferralHandler.js';
import { execute } from '@nzyme/cli-core/execute.js';
import { defineCalendarCommands } from '@nzyme/gcal-cli/defineCalendarCommands.js';
import { defineGmailCommands } from '@nzyme/gmail-cli/defineGmailCommands.js';
import { createContainer } from '@nzyme/ioc/Container.js';
import { defineSecretsCommands } from '@nzyme/secrets/commands/defineSecretsCommands.js';
import { loadSecretsConfig } from '@nzyme/secrets/loadSecretsConfig.js';
import { defineSpotifyCommands } from '@nzyme/spotify-cli/defineSpotifyCommands.js';
import { defineTicketmasterCommands } from '@nzyme/ticketmaster-cli/defineTicketmasterCommands.js';
import { defineTodoistCommands } from '@nzyme/todoist-cli/defineTodoistCommands.js';
import { defineWhatsAppCommands } from '@nzyme/whatsapp-cli/defineWhatsAppCommands.js';

import { defineBankCommands } from './bank/defineBankCommands.js';
import { defineDeezerCommands } from './deezer/defineDeezerCommands.js';
import { defineInvestCommands } from './invest/defineInvestCommands.js';
import { defineMarketCommands } from './market/defineMarketCommands.js';
import { SPOTIFY_TOKEN, TICKETMASTER_API_KEY } from './secrets.js';
import { UMBRA_CALENDAR_OPTIONS } from './UmbraCalendar.js';
import { PERSONAL_GMAIL, UMBRA_GMAIL_AUTH, UmbraGmail } from './UmbraGmail.js';
import { UmbraKeychain } from './UmbraKeychain.js';
import { UMBRA_LEDGER, UMBRA_LEDGER_SOURCES } from './UmbraLedger.js';
import { UmbraSecrets } from './UmbraSecrets.js';
import { UmbraSpotifyClientId } from './UmbraSpotify.js';
import { UMBRA_TODOIST_COMMENT_FOOTER, UMBRA_TODOIST_OPTIONS } from './UmbraTodoist.js';

const container = createContainer();
// The keychain's keys resolve through the container; a variable set in the shell (or .env) wins.
await loadSecretsConfig(container, [container.resolve(UmbraKeychain)]);
container.set(LedgerDatabasePath, container.resolve(UMBRA_LEDGER));

await execute({
    name: 'umbra',
    container,
    commands: [
        ...defineSecretsCommands({ provider: UmbraSecrets }),
        ...defineGmailCommands({
            auth: UMBRA_GMAIL_AUTH,
            // No status, priority or to-do labels (docs/design/assistant D5): the ledger keeps what was handled,
            // Todoist what is to do, and a label only names a kind of mail.
            // Filters add and remove labels or move mail to the Trash (D14); the agent creates one once the person
            // accepts its proposal.
            filters: true,
            reply: { locale: 'pl', timeZone: 'Europe/Warsaw' },
        }),
        // Events of the personal calendars; create, change and delete without asking, every write journaled (D18).
        ...defineCalendarCommands(UMBRA_CALENDAR_OPTIONS),
        ...defineSpotifyCommands({
            provider: UmbraSecrets,
            token: SPOTIFY_TOKEN,
            clientId: UmbraSpotifyClientId,
            // Ends the description of every playlist the assistant creates: tracks may be taken out of those
            // without asking, out of the person's own only on request (D25).
            playlistMark: 'Playlista od asystenta',
        }),
        // Similar artists and mixes, which Spotify no longer gives; no account and no key (D26).
        ...defineDeezerCommands(),
        // Every locale, Polish first: the API's default `en-us` drops events published only in Polish.
        ...defineTicketmasterCommands({ apiKey: TICKETMASTER_API_KEY, locale: 'pl-pl,en-us,*' }),
        // Full autonomy over tasks (D4): the package has no command that deletes anything.
        ...defineTodoistCommands({ ...UMBRA_TODOIST_OPTIONS, commentFooter: UMBRA_TODOIST_COMMENT_FOOTER }),
        // Read-only: the desktop app's database; nothing here sends a message.
        ...defineWhatsAppCommands(),
        // What reached the person and what the assistant made of it (docs/design/assistant D3).
        // Mail put off until a day keeps its actions in the ledger; the label `Auto` shows there is a plan (D23).
        ...defineLedgerCommands({
            sources: UMBRA_LEDGER_SOURCES,
            deferralHandlers: [defineGmailDeferralHandler({ gmail: UmbraGmail, account: PERSONAL_GMAIL })],
        }),
        // Private bank accounts through Enable Banking (PSD2), read-only: nothing here can move money (D17).
        ...defineBankCommands(),
        // Second-hand offers from classifieds, read-only: nothing here contacts a seller.
        ...defineMarketCommands(),
        // The XTB portfolio from its mailed statements, and market prices; nothing here can trade.
        ...defineInvestCommands(),
    ],
});
