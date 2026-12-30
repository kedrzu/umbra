import { defineSecret } from '@nzyme/secrets/defineSecret.js';

// Every secret lives in the macOS keychain (UmbraSecrets), so none needs `meta.store` routing.

export const GOOGLE_CLIENT_ID = defineSecret('GOOGLE_CLIENT_ID', {
    description: 'Google OAuth client id (Desktop app), from the client JSON',
});

export const GOOGLE_CLIENT_SECRET = defineSecret('GOOGLE_CLIENT_SECRET', {
    description: 'Google OAuth client secret, from the client JSON',
});

export const GMAIL_TOKENS = defineSecret('GMAIL_TOKENS', {
    description: 'Gmail refresh tokens by account, written by `umbra gmail auth`',
});

export const SPOTIFY_CLIENT_ID = defineSecret('SPOTIFY_CLIENT_ID', {
    description: 'Spotify app Client ID (developer.spotify.com/dashboard), PKCE needs no secret',
});

export const SPOTIFY_TOKEN = defineSecret('SPOTIFY_TOKEN', {
    description: 'Spotify refresh token, written by `umbra spotify auth`',
});

export const LASTFM_API_KEY = defineSecret('LASTFM_API_KEY', {
    description: 'Last.fm API key, from https://www.last.fm/api/accounts',
});

export const TODOIST_API_TOKEN = defineSecret('TODOIST_API_TOKEN', {
    description: 'Todoist API token, from Settings → Integrations → Developer (acts as you)',
});

export const ENABLE_BANKING_KEY = defineSecret('ENABLE_BANKING_KEY', {
    description: 'Enable Banking application private key (the app id is in cli/bank/EnableBanking.ts), the whole PEM: `secrets set ENABLE_BANKING_KEY < <id>.pem`',
});

export const TICKETMASTER_API_KEY = defineSecret('TICKETMASTER_API_KEY', {
    description: 'Ticketmaster Discovery API key (developer.ticketmaster.com → My Apps → Consumer Key)',
});

export const CALENDAR_TOKENS = defineSecret('CALENDAR_TOKENS', {
    description: 'Google Calendar refresh tokens by account, written by `umbra calendar auth`',
});

export const XTB_PDF_PASSWORD = defineSecret('XTB_PDF_PASSWORD', {
    description: 'Password of the PDFs XTB mails: XTB app → Profil → Bezpieczeństwo → Hasło do dokumentów',
});
