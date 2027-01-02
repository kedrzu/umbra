import { defineService } from '@nzyme/ioc/Service.js';

const DEEZER_URL = 'https://api.deezer.com';
/** How long one request may take before it is abandoned. */
const TIMEOUT_MS = 20_000;

export interface DeezerArtist {
    id: number;
    name: string;
    /** How many Deezer listeners follow the artist; absent outside searches and artist lists. */
    nb_fan?: number;
}

export interface DeezerTrack {
    title: string;
    artist: DeezerArtist;
    album: { title: string };
    /** Seconds. */
    duration: number;
}

interface DeezerList<T> {
    data?: T[];
    /** Deezer reports a failure in a body sent with HTTP 200. */
    error?: { type: string; message: string; code: number };
}

/** Where Deezer is reached; a test sets its own. */
export const DeezerUrl = defineService({ name: 'DeezerUrl', setup: () => DEEZER_URL });

/** Deezer's public catalogue, read without an account or a key. */
export const DeezerClient = defineService({
    name: 'DeezerClient',
    deps: { url: DeezerUrl },
    setup: ({ url }) => {
        return { findArtist, similarArtists, topTracks, radio };

        /** The artist a name means, or `undefined` when Deezer knows none. */
        async function findArtist(name: string): Promise<DeezerArtist | undefined> {
            return pickArtist(name, await list<DeezerArtist>('/search/artist', { q: name, limit: 25 }));
        }

        function similarArtists(artist: DeezerArtist, limit: number) {
            return list<DeezerArtist>(`/artist/${artist.id}/related`, { limit });
        }

        function topTracks(artist: DeezerArtist, limit: number) {
            return list<DeezerTrack>(`/artist/${artist.id}/top`, { limit });
        }

        /** Tracks of the artist mixed with similar ones, different on every call. */
        function radio(artist: DeezerArtist, limit: number) {
            return list<DeezerTrack>(`/artist/${artist.id}/radio`, { limit });
        }

        async function list<T>(path: string, query: Record<string, string | number>): Promise<T[]> {
            const search = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]));
            const response = await fetch(`${url}${path}?${search}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
            if (!response.ok) {
                throw new Error(`Deezer answered HTTP ${response.status} for ${path}`);
            }
            const body = (await response.json()) as DeezerList<T>;
            if (body.error) {
                throw new Error(`Deezer refused ${path}: ${body.error.message} (${body.error.code})`);
            }
            return body.data ?? [];
        }
    },
});

/**
 * The best hit for a name: of the artists called exactly that (case and accents aside) the most followed, since
 * Deezer also lists namesakes and misspelt duplicates; otherwise its first hit.
 */
export function pickArtist(name: string, hits: DeezerArtist[]): DeezerArtist | undefined {
    const wanted = normalizeName(name);
    const [best] = hits
        .filter(hit => normalizeName(hit.name) === wanted)
        .sort((a, b) => (b.nb_fan ?? 0) - (a.nb_fan ?? 0));
    return best ?? hits[0];
}

/** Lower case, no accents: `ł` has no decomposed form, so it is replaced by hand. */
export function normalizeName(name: string): string {
    return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('ł', 'l').trim();
}
