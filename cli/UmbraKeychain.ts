import { defineService } from '@nzyme/ioc/Service.js';
import type { SecretStore } from '@nzyme/secrets/SecretStore.js';
import { keychainStore } from '@nzyme/secrets/keychainStore.js';

/** umbra's store: the OS keychain of the current user, scope `umbra`. Every sign-in and key lives here. */
export const UmbraKeychain = defineService({
    name: 'UmbraKeychain',
    setup: (): SecretStore => keychainStore({ scope: 'umbra' }),
});
