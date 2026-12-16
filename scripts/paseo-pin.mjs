// Przypina workspace w Paseo (i odpina poprzednio przypięty tym skryptem), przez prywatne API CLI Paseo.
// Paseo nie ma komendy `workspace pin`; demon ma za to `workspace.pin.set.request`, a klient
// `setWorkspacePinned`. Funkcję łączącą z demonem bierzemy z chunka CLI, którego używa
// `paseo workspace rename`, wyszukując ją dynamicznie (nazwy chunków zmieniają się z każdą wersją).
// Uruchamiaj przez scripts/paseo-pin.sh. Użycie: paseo-pin.sh <workspaceId> [--key <klucz>] [--unpin]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CHUNKS = '/Applications/Paseo.app/Contents/Resources/app.asar/node_modules/@getpaseo/cli/dist/chunks';

const args = process.argv.slice(2);
const workspaceId = args[0];
const keyIndex = args.indexOf('--key');
const key = keyIndex >= 0 ? args[keyIndex + 1] : 'default';
const unpin = args.includes('--unpin');
if (!workspaceId) {
    console.error('Użycie: paseo-pin.sh <workspaceId> [--key <klucz>] [--unpin]');
    process.exit(2);
}

/** Funkcja `connect({ target })` z chunka, z którego korzysta komenda `workspace rename`. */
async function loadConnect() {
    const files = fs.readdirSync(CHUNKS);
    const workspaceChunk = files.find(f => /^workspace-.*\.js$/.test(f));
    if (!workspaceChunk) throw new Error('nie znalazłem chunka komend workspace w CLI Paseo');
    const source = fs.readFileSync(path.join(CHUNKS, workspaceChunk), 'utf8');
    const call = source.match(/=await (\w+)\(\{target:\w+\.daemonTarget\}\)\.catch/);
    if (!call) throw new Error('nie znalazłem wywołania połączenia z demonem w ' + workspaceChunk);
    const local = call[1];
    for (const imp of source.matchAll(/import\{([^}]*)\}from"\.\/([^"]+)"/g)) {
        const binding = imp[1].split(',').map(b => b.trim().split(/\s+as\s+/)).find(([, as]) => as === local);
        if (binding) {
            const mod = await import(pathToFileURL(path.join(CHUNKS, imp[2])).href);
            if (typeof mod[binding[0]] === 'function') return mod[binding[0]];
        }
    }
    throw new Error('nie znalazłem eksportu funkcji połączenia z demonem');
}

const stateFile = path.join(os.homedir(), '.umbra', 'paseo-pins.json');
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};

process.on('unhandledRejection', error => {
    const message = error instanceof Error ? error.message : (error?.message ?? JSON.stringify(error));
    console.error(`paseo-pin: ${error?.code ? error.code + ': ' : ''}${message}`);
    process.exit(1);
});

const connect = await loadConnect();
// Lokalny demon: instancja w ~/.paseo (domyślna, jak bez --host / --home).
const client = await connect({ target: { kind: 'instance', home: path.join(os.homedir(), '.paseo') } });
try {
    if (unpin) {
        await client.setWorkspacePinned(workspaceId, false);
        if (state[key] === workspaceId) delete state[key];
        fs.mkdirSync(path.dirname(stateFile), { recursive: true });
        fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + '\n');
        console.log(`odpięty ${workspaceId}`);
        process.exit(0);
    }
    const previous = state[key];
    if (previous && previous !== workspaceId) {
        try {
            await client.setWorkspacePinned(previous, false);
            console.log(`odpięty ${previous}`);
        } catch (error) {
            console.log(`nie odpiąłem ${previous}: ${error.message}`);
        }
    }
    const { pinnedAt } = await client.setWorkspacePinned(workspaceId, true);
    state[key] = workspaceId;
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + '\n');
    console.log(`przypięty ${workspaceId} (${pinnedAt})`);
} finally {
    await client.close?.();
    process.exit(0);
}
