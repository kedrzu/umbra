import { defineService } from '@nzyme/ioc/Service.js';

/**
 * The Client ID of the person's Spotify app (developer.spotify.com/dashboard). Not a secret: sign-in uses PKCE,
 * and the account's token (SPOTIFY_TOKEN) stays in the keychain.
 */
export const UmbraSpotifyClientId = defineService({
    name: 'UmbraSpotifyClientId',
    setup: () => '3cb4893ff60648f0879a41cf72404876',
});
