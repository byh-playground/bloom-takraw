// Building/interior model coplanar-face check.
//
// Decoration faces authored exactly on a wall share its depth, so the
// winner flips with camera interpolation and the model flickers. The
// runtime separator in world-pass.js is only a safety net; models must
// pass here so the mistake surfaces at authoring time, not silently.
//
// Usage: node tools/check-coplanar.mjs <model.json> [...]
// A building model has top-level faces; an interior model has objects
// with faces. Exit code 1 lists every overlapping parallel pair whose
// plane gap is under the separation the runtime would need.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const separation = 0.5;

function faceNormal(points) {
    const [a, b, c, d] = points;
    const e = c.map((v, i) => v - a[i]),
        f = d.map((v, i) => v - b[i]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const length = Math.hypot(...n) || 1;
    return n.map((v) => v / length);
}

function overlapArea(a, b, normal) {
    const axis = normal.indexOf(normal.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m)));
    const [u, v] = [0, 1, 2].filter((i) => i !== axis);
    const project = (points) => points.map((p) => [p[u], p[v]]);
    let subject = project(a);
    const clipper = project(b);
    const signed = clipper.reduce(
        (sum, p, i) => sum + p[0] * clipper[(i + 1) % 4][1] - clipper[(i + 1) % 4][0] * p[1],
        0,
    );
    if (signed < 0) clipper.reverse();
    for (let i = 0; i < 4 && subject.length; i++) {
        const p = clipper[i],
            q = clipper[(i + 1) % 4];
        const side = ([x, y]) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
        const input = subject;
        subject = [];
        for (let j = 0; j < input.length; j++) {
            const current = input[j],
                previous = input[j - 1] ?? input[input.length - 1];
            const dc = side(current),
                dp = side(previous);
            if (dc >= 0 !== dp >= 0) {
                const t = dp / (dp - dc);
                subject.push([
                    previous[0] + t * (current[0] - previous[0]),
                    previous[1] + t * (current[1] - previous[1]),
                ]);
            }
            if (dc >= 0) subject.push(current);
        }
    }
    if (!subject.length) return 0;
    return (
        Math.abs(
            subject.reduce(
                (sum, p, i) =>
                    sum +
                    p[0] * subject[(i + 1) % subject.length][1] -
                    subject[(i + 1) % subject.length][0] * p[1],
                0,
            ),
        ) / 2
    );
}

// objects: [{ label, centre: [x, y, z], faces: [{ points }] }]
// Returns [{ a, b, gap, area }] with a/b as "label face N" strings.
export function findCoplanar(objects) {
    const placed = new Map();
    const pairs = [];
    for (const object of objects) {
        object.faces.forEach((face, index) => {
            const normal = faceNormal(face.points);
            const middle = [0, 1, 2].map((i) => face.points.reduce((sum, p) => sum + p[i], 0) / 4);
            const outward =
                normal.reduce((sum, v, i) => sum + v * (middle[i] - object.centre[i]), 0) < 0
                    ? normal.map((v) => -v)
                    : normal;
            const canonical =
                outward.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m)) < 0
                    ? outward.map((v) => -v)
                    : outward;
            const key = canonical.map((v) => v.toFixed(2)).join(',');
            const offset = canonical.reduce((sum, v, i) => sum + v * middle[i], 0);
            for (const earlier of placed.get(key) ?? []) {
                if (Math.abs(offset - earlier.offset) >= separation) continue;
                const area = overlapArea(face.points, earlier.points, outward);
                if (area <= 0.5) continue;
                const gap = Math.abs(
                    outward.reduce((sum, v, i) => sum + v * (middle[i] - earlier.middle[i]), 0),
                );
                pairs.push({
                    a: earlier.label,
                    b: `${object.label} face ${index}`,
                    gap: Number(gap.toFixed(3)),
                    area: Number(area.toFixed(1)),
                });
            }
            if (!placed.has(key)) placed.set(key, []);
            placed.get(key).push({
                label: `${object.label} face ${index}`,
                points: face.points,
                middle,
                offset,
            });
        });
    }
    return pairs;
}

export function modelObjects(name, data) {
    if (Array.isArray(data.faces)) {
        const height = Math.max(...data.faces.flatMap((f) => f.points.map((p) => p[2])));
        return [
            {
                label: name,
                centre: [data.width / 2, data.depth / 2, height / 2],
                faces: data.faces,
            },
        ];
    }
    if (Array.isArray(data.objects)) {
        return data.objects.map((object, i) => ({
            label: `${name} object ${i}`,
            centre: [object.x ?? 0, object.y ?? 0, (object.height ?? 0) / 2],
            faces: object.faces ?? [],
        }));
    }
    throw Error(`${name}: neither building faces nor interior objects`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const files = process.argv.slice(2).length
        ? process.argv.slice(2)
        : ['community/building.json', 'community/interior.json'];
    let failed = 0;
    for (const file of files) {
        const data = JSON.parse(readFileSync(file, 'utf8'));
        const pairs = findCoplanar(modelObjects(file, data));
        for (const pair of pairs) {
            failed++;
            console.error(
                `coplanar overlap: ${pair.a} <-> ${pair.b} gap ${pair.gap} area ${pair.area}`,
            );
        }
        if (!pairs.length) console.log(`coplanar ok: ${file}`);
    }
    if (failed) {
        console.error(
            `${failed} coplanar overlapping pair(s): separate decoration faces from walls ` +
                `by at least ${separation} world units`,
        );
        process.exit(1);
    }
}
