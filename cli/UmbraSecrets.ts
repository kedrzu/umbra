import { defineService } from '@nzyme/ioc/Service.js';
import { secretsProvider } from '@nzyme/secrets/commands/secretsProvider.js';
import { getSecretDefinitions } from '@nzyme/secrets/getSecretDefinitions.js';

import * as secrets from './secrets.js';
import { UmbraKeychain } from './UmbraKeychain.js';

/** umbra's secrets, all in the keychain (UmbraKeychain), for the `secrets` commands. */
export const UmbraSecrets = defineService({
    name: 'UmbraSecrets',
    deps: { store: UmbraKeychain },
    setup: ({ store }) => secretsProvider({ secrets: getSecretDefinitions(secrets), store }),
});
