// hd.json <-> entry actions consistency. The entry declaration is the
// single source; the catalog must repeat it behind the SDK showcase panel,
// and every room pad / start action must name a declared action.
// Usage: node scripts/check-community-actions.mjs [game-root]
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { actions } from '../src/community/actions.js';

const root = resolve(process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url)));
const catalog = JSON.parse(readFileSync(join(root, 'community/hd.json'), 'utf8'));
const offered = [{ id: 'showcase', surface: 'panel' }, ...actions];
const shape = ({ id, surface, party }) => ({ id, surface, party: party === true });
const declared = (catalog.actions ?? []).map(shape);
const expected = offered.map(shape);
if (JSON.stringify(declared) !== JSON.stringify(expected)) {
    throw Error(
        'community/hd.json actions drift from the entry declaration: ' +
            JSON.stringify(declared) +
            ' != ' +
            JSON.stringify(expected),
    );
}
const ids = new Set(expected.map((action) => action.id));
for (const room of catalog.rooms ?? []) {
    for (const id of room.actions ?? []) {
        if (id !== 'ready' && !ids.has(id))
            throw Error(`hd.json room action is not declared: ${id}`);
    }
    if (room.startAction !== undefined) {
        const start = expected.find((action) => action.id === room.startAction);
        if (!start?.party)
            throw Error(`hd.json startAction is not a party action: ${room.startAction}`);
    }
}
console.log('community actions agree: hd.json == entry declaration');
