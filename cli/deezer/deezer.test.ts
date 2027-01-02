import { expect, test } from 'bun:test';

import { normalizeName, pickArtist } from './DeezerClient.js';

test('the most followed of the exact names wins, accents and case aside', () => {
    const hits = [
        { id: 1, name: 'Dawid Podsiadlo', nb_fan: 3 },
        { id: 2, name: 'Dawid Podsiadło', nb_fan: 90_000 },
        { id: 3, name: 'Podsiadło Tribute', nb_fan: 999_999 },
    ];

    expect(pickArtist('dawid podsiadlo', hits)?.id).toBe(2);
});

test('with no exact name the first hit is taken, with no hit none', () => {
    expect(pickArtist('Podsiad', [{ id: 7, name: 'Dawid Podsiadło' }])?.id).toBe(7);
    expect(pickArtist('Nobody', [])).toBeUndefined();
});

test('names compare without accents', () => {
    expect(normalizeName(' Ólafur Arnalds')).toBe('olafur arnalds');
});
