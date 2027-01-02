import { Option, UsageError } from '@nzyme/cli-core';
import type { CommandClass } from '@nzyme/cli-core/Command.js';
import { Command } from '@nzyme/cli-core/Command.js';
import { formatTsvLine } from '@nzyme/cli-core/utils/formatTsvLine.js';
import { parseCount } from '@nzyme/cli-core/utils/parseCount.js';

import type { DeezerArtist, DeezerTrack } from './DeezerClient.js';
import { DeezerClient, normalizeName } from './DeezerClient.js';

/** The most items Deezer gives in one list. */
const MAX_LIMIT = 100;

abstract class DeezerArtistCommand extends Command {
    artist = Option.String({ name: 'artist' });
    limit = Option.String('--limit', '20', { description: `How many, at most ${MAX_LIMIT}` });

    get deezer() {
        return this.container.resolve(DeezerClient);
    }

    get count() {
        return parseCount({ value: this.limit, option: '--limit', max: MAX_LIMIT });
    }

    async findArtist(): Promise<DeezerArtist> {
        const artist = await this.deezer.findArtist(this.artist);
        if (!artist) {
            throw new UsageError(`Deezer knows no artist "${this.artist}".`);
        }
        // Another spelling may be another artist: say who the list is about.
        if (normalizeName(artist.name) !== normalizeName(this.artist)) {
            this.context.stderr.write(`# ${artist.name}\n`);
        }
        return artist;
    }

    writeTracks(tracks: DeezerTrack[]) {
        for (const { artist, title, album } of tracks) {
            this.context.stdout.write(formatTsvLine([artist.name, title, album.title]));
        }
    }
}

class DeezerSimilarArtistsCommand extends DeezerArtistCommand {
    static override paths = [['deezer', 'similar-artists']];
    static override usage = Command.Usage({
        category: 'Deezer',
        description: 'Artists similar to one, closest first',
        details: 'Prints name and the number of Deezer followers (few = lesser known). Deezer gives at most 20.',
        examples: [['Who is like Portico Quartet', 'umbra deezer similar-artists "Portico Quartet"']],
    });

    override async run() {
        const { count } = this;
        for (const similar of await this.deezer.similarArtists(await this.findArtist(), count)) {
            this.context.stdout.write(formatTsvLine([similar.name, similar.nb_fan ?? '']));
        }
    }
}

class DeezerArtistTopCommand extends DeezerArtistCommand {
    static override paths = [['deezer', 'artist-top']];
    static override usage = Command.Usage({
        category: 'Deezer',
        description: "An artist's most popular tracks",
        details: 'Prints artist, title and album.',
        examples: [['Where to start', 'umbra deezer artist-top "Hania Rani" --limit 5']],
    });

    override async run() {
        const { count } = this;
        this.writeTracks(await this.deezer.topTracks(await this.findArtist(), count));
    }
}

class DeezerRadioCommand extends DeezerArtistCommand {
    static override paths = [['deezer', 'radio']];
    static override usage = Command.Usage({
        category: 'Deezer',
        description: 'A mix of an artist and similar ones',
        details: 'Prints artist, title and album. Every call gives another mix.',
        examples: [['A mix around French 79', 'umbra deezer radio "French 79"']],
    });

    override async run() {
        const { count } = this;
        this.writeTracks(await this.deezer.radio(await this.findArtist(), count));
    }
}

/** Music discovery over Deezer's public catalogue: read-only, no account and no key. */
export function defineDeezerCommands(): CommandClass[] {
    return [DeezerSimilarArtistsCommand, DeezerArtistTopCommand, DeezerRadioCommand];
}
