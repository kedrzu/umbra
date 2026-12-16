import { defineTodoistClient } from '@nzyme/todoist-cli/defineTodoistClient.js';

import { TODOIST_API_TOKEN } from './secrets.js';

/**
 * Sent with every request the assistant makes. Todoist logs it as the `client` of each change, which is how
 * the ledger tells the assistant's changes from the person's: both act with the person's token.
 */
export const UMBRA_TODOIST_USER_AGENT = 'umbra-assistant (+https://github.com/kedrzu/umbra)';

/**
 * Clients whose changes are the assistant's, not the person's: umbra itself, and before it the old
 * `scripts/todoist.py` (Python's urllib) and the package's smoke tests. The person works in the apps.
 */
export const ASSISTANT_TODOIST_CLIENTS = ['umbra-assistant', 'Python-urllib', '@nzyme/todoist-cli', 'curl/'];

/** Ends every comment the assistant writes, so a later run tells its comments from the person's. */
export const UMBRA_TODOIST_COMMENT_FOOTER = '🤖 asystent (umbra)';

export const UMBRA_TODOIST_OPTIONS = {
    apiToken: TODOIST_API_TOKEN,
    userAgent: UMBRA_TODOIST_USER_AGENT,
};

/** Todoist as the person, for what reads it outside the `todoist` commands: the ledger's source. */
export const UmbraTodoist = defineTodoistClient(UMBRA_TODOIST_OPTIONS);
