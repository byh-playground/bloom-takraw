// 옆 폴더의 bloom-community에서 npm ci 후 이 게임 루트에서 node scripts/build-community.mjs 실행.
import { createHallArt } from '../../bloom-community/tools/hall-art.mjs';

const { tile, trim, solid, bake, mesh, stand, publish } = createHallArt();
const ink = 0x142949,
    gold = 0xffad39,
    sun = 0xffec9c,
    ivory = 0xfffae3,
    navy = 0x244777,
    sea = 0x1d9ba5,
    foam = 0x65e8d8,
    orange = 0xf06636;
solid('post', navy);
solid('aqua', foam);
solid('white', ivory);
trim('trim', ink, sun, 0xffd354, gold, 0xc56738, ink);
trim('wood', 0x582c32, 0xffc56c, 0xcf733d, 0x8c4832, 0x603143);
tile('side', 36, 44, (x, y) => {
    const u = x % 12;
    if (y < 4 || y > 36) return [ink, sea, foam, sea][y % 4];
    if (u < 3) return [ink, ivory, 0x85c1bf][u];
    return (x + y) % 26 < 4 ? foam : y < 21 ? 0x54b8cb : 0x23759a;
});
tile('gate', 52, 52, (x, y) => {
    const r = Math.hypot(x - 25.5, Math.min(0, y - 26));
    if (r > 25) return null;
    if (r > 23) return ink;
    if (r > 19) return (x + y) % 7 < 4 ? sun : ivory;
    if (r > 16) return sea;
    if (r > 14) return ink;
    if (y > 45) return y % 3 ? 0x8c463a : gold;
    if (y < 22 && Math.abs(x - 26) + Math.abs(y - 16) < 6) return sun;
    return y < 26 ? ink : y < 36 ? navy : sea;
});
tile(
    'roof',
    48,
    18,
    (x, y) => [ink, foam, 0x3acabb, 0x22b3ab, sea, 0x086786][(x + Math.floor(y / 9) * 3) % 6],
);
tile('net', 88, 28, (x, y) =>
    y < 3 || y >= 26 ? ivory : x % 6 === 1 || y % 6 === 2 ? 0xd3efef : null,
);
tile('ball', 52, 52, (x, y) => {
    const a = x - 25.5,
        b = y - 25.5,
        r = Math.hypot(a, b);
    if (r > 25) return null;
    if (r > 23) return ink;
    const theta = Math.atan2(b, a);
    const angle = ((theta + Math.PI * 2.5) % ((Math.PI * 2) / 5)) - Math.PI / 5;
    const hole = Math.hypot(r * Math.cos(angle) - 15, r * Math.sin(angle));
    if (r < 6 || hole < 4) return r < 4 || hole < 2 ? ink : 0x8d3d23;
    const weave = (r + Math.cos(theta * 5 + r * 0.16) * 3 + (theta * 8) / Math.PI + 70) % 5;
    if (weave < 0.85) return 0xb75928;
    if (a + b > 17) return 0xe58126;
    return weave < 2 ? ivory : a + b < 0 ? sun : gold;
});
for (const [i, c] of [foam, orange].entries()) {
    tile('flag' + i, 22, 14, (x, y) =>
        x > 14 + Math.abs(y - 7)
            ? null
            : x === 0 || y === 0 || y === 13
              ? sun
              : Math.abs(x - 9) + Math.abs(y - 7) < 4
                ? ivory
                : c,
    );
    trim('cloth' + i, ink, ivory, c, c, c, c, ink);
}
bake();
function net(m, x, y, z, length) {
    m.front(x, y, z, length, 28, 'net', 0.18);
    for (const end of [x, x + length]) {
        m.box(end - 2, y - 2, z - 4, 4, 4, 36, 'post');
        m.box(end - 3, y - 3, z + 30, 6, 6, 5, 'trim');
    }
}
const arena = mesh();
arena.box(2, 4, 0, 142, 50, 46, 'side', 'post');
arena.box(0, 3, 0, 146, 52, 7, 'trim', 'wood');
for (let i = 0; i < 2; i++) {
    const x = i ? 116 : 5;
    arena.front(x, 55, 10, 26, 32, 'cloth' + i);
    arena.front(x + 5, 55.4, 18, 16, 16, 'ball', 0.24);
    for (const k of [x, x + 26]) arena.box(k - 2, 51, 0, 4, 5, 49, 'white');
    arena.front(i ? 139 : 7, 36, 77, i ? -24 : 24, 16, 'flag' + i);
    arena.box(i ? 138 : 6, 34, 48, 2, 2, 47, 'trim');
}
arena.front(47, 55, 0, 52, 52, 'gate', 0.14);
arena.box(53, 55, 0, 40, 4, 3, 'wood');
arena.box(0, 2, 44, 146, 54, 6, 'trim', 'post');
const edge = (i, y) => [
    73 + 73 * Math.cos((i * Math.PI) / 10),
    y,
    48 + 24 * Math.sin((i * Math.PI) / 10),
];
for (let i = 0; i < 10; i++) {
    const a = edge(i, 56),
        b = edge(i + 1, 56);
    arena.quad([edge(i + 1, 0), edge(i, 0), a, b], 'roof');
    arena.quad([b, a, [a[0], 56, 45], [b[0], 56, 45]], 'side');
    arena.quad([[b[0], 56.1, b[2] + 2], [a[0], 56.1, a[2] + 2], a, b], 'white');
}
net(arena, 29, 28, 68, 88);
arena.front(47, 43, 69, 52, 52, 'ball', 0.26);
for (const [i, x] of [237, 723].entries()) {
    for (let j = 0; j < 3; j++) {
        const y = 178 + j * 113;
        stand(x, y, 62, 108, 46, (m) => {
            m.box(x - 31, y - 54, 0, 62, 108, 19, 'post', 'wood');
            for (let row = 0; row < 4; row++)
                m.box(x - 30, y - 49 + row * 26, 19, 60, 17, 8, 'trim', 'cloth' + i);
            m.box(x - 30, y + 47, 0, 60, 5, 26, 'cloth' + i);
            if (j === 0) {
                m.box(x - 2, y + 31, 25, 4, 4, 57, 'post');
                m.front(x, y + 34, 62, i ? -34 : 34, 20, 'flag' + i);
            }
        });
    }
    stand(x, 393, 22, 22, 68, (m) => {
        m.box(x - 9, 386, 0, 18, 14, 59, 'post');
        m.box(x - 11, 384, 53, 22, 18, 8, 'trim');
        m.front(x - 19, 397, 56, 38, 38, 'ball', 0.33);
    });
}
stand(480, 77, 406, 48, 78, (m) => {
    m.box(277, 58, 0, 406, 46, 23, 'wood', 'post');
    net(m, 286, 87, 24, 388);
    for (let i = 0; i < 14; i++) m.front(286 + i * 28, 105, 1, 26, 18, 'flag' + Number(i >= 7));
    m.front(456, 98, 24, 48, 48, 'ball', 0.28);
});
function drawGround(x, y, n) {
    const a = Math.abs(x),
        b = Math.abs(y),
        edge = Math.max(a - 98, b - 82);
    if (edge > 8) return edge > 40 ? 0x122139 : (x + y + 500) % 26 < 13 ? 0x146780 : 0x176f86;
    if (edge > 0) return edge === 1 || edge === 8 ? ink : edge === 3 ? ivory : gold;
    if (edge === 0 || edge === -1 || b < 1) return ivory;
    if (b < 10 && a < 25 && Math.abs(a + b - 22) < 1) return sun;
    if (Math.abs(Math.hypot(a, b - 53) - 11) < 1 || Math.abs(Math.hypot(a - 98, b) - 24) < 1)
        return ivory;
    if (a > 85) return x < 0 ? sea : orange;
    if (y > 55 && a < 22) return a < 19 ? sea : ivory;
    const py = y + 100,
        px = x + 300 + 27 * Math.floor(py / 6);
    if (!((py + 1) % 6) || !(px % 53)) return 0xc9743f;
    if (py % 6 === 0) return 0xffd58c;
    if (n < 10) return 0xe68e57;
    return [0xf0b76c, 0xec9e55, 0xf6b368, 0xf3a963][(Math.floor(py / 6) + Math.floor(px / 53)) % 4];
}
const pads = [
    ['showcase', 355, 180, '#e2a7ff', 6],
    ['ai', 480, 180, '#70e3a0', 1],
    ['training', 605, 180, '#9defff', 4],
    ['campaign', 382, 300, '#ffbe62', 0],
    ['online', 578, 300, '#ff875f', 2],
    ['ready', 480, 267, '#72ffc0'],
    ['exit', 480, 430, '#ffdb94', 3],
];
await publish({ width: 146, depth: 56, building: arena, drawGround, pads });
