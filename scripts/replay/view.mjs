const sides = ['#5d41e8', '#be4b35'];
const roles = ['리', '세', '공'];
export function draw(canvas, court, seconds) {
    const ctx = canvas.getContext('2d');
    let segment;
    for (segment of court.segments) {
        const duration = segment.tick / segment.tickRate;
        if (seconds < duration || segment === court.segments.at(-1)) break;
        seconds -= duration;
    }
    const start = Math.min(segment.tick, Math.floor(seconds * segment.tickRate)) * 28;
    const f = segment.frames.subarray(start, start + 28);
    const { halfWidth, halfLength } = court;
    const unit = 38,
        cx = 360,
        cy = 199;
    const w = halfLength * unit,
        h = halfWidth * unit;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.fillStyle = '#f6f6ff';
    ctx.fillRect(0, 0, 720, 370);
    ctx.lineWidth = 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 21px system-ui';
    ctx.fillStyle = '#212957';
    ctx.fillText(f[21] + '   :   ' + f[22], cx, 29);
    for (let i = 0; i < 2; i++) {
        const sign = i ? 1 : -1;
        ctx.fillStyle = sides[i];
        ctx.fillText((i ? 'B' : 'A') + '팀', cx + sign * 87, 29);
        ctx.fillStyle = i ? '#ffdfd3' : '#ddd9ff';
        ctx.fillRect(cx, cy - h, sign * w, h * 2);
        ctx.strokeStyle = '#fff';
        ctx.beginPath();
        ctx.arc(cx + sign * (w - 2.45 * unit), cy, 0.3 * unit, 0, Math.PI * 2);
        ctx.stroke();
        for (const edge of [-1, 1]) {
            ctx.beginPath();
            ctx.arc(cx, cy + edge * h, 0.9 * unit, 0, Math.PI * 2);
            ctx.stroke();
        }
    }
    ctx.strokeStyle = '#8389ac';
    ctx.strokeRect(cx - w, cy - h, w * 2, h * 2);
    ctx.strokeStyle = '#32395a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy - h - 6);
    ctx.lineTo(cx, cy + h + 6);
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
        const team = i < 3 ? 0 : 1;
        const x = cx + unit * f[i * 3],
            z = cy + unit * f[i * 3 + 2];
        if (i === f[23 + team]) {
            ctx.beginPath();
            ctx.arc(x, z, 21, 0, 2 * Math.PI);
            ctx.strokeStyle = sides[team];
            ctx.lineWidth = 2;
            ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(x, z, 17, 0, 2 * Math.PI);
        ctx.fillStyle = sides[team];
        ctx.fill();
        ctx.fillStyle = 'white';
        ctx.font = 'bold 17px system-ui';
        ctx.fillText(roles[i % 3], x, z);
    }
    const x = cx + f[18] * unit,
        z = cy + f[20] * unit;
    ctx.beginPath();
    ctx.arc(x, z, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#24234566';
    ctx.fill();
    const y = z - Math.min(45, Math.max(0, f[19]) * 6);
    ctx.beginPath();
    ctx.moveTo(x, z);
    ctx.lineTo(x, y);
    ctx.strokeStyle = '#585778';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#ffdf54';
    ctx.fill();
    ctx.strokeStyle = '#5b3e19';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#353955';
    ctx.fillText('공 높이 ' + f[19].toFixed(1) + ' m', cx, 350);
}
export function describe(event, record) {
    const takraw = /^0\.(31|32)\./.test(record.build);
    const { data, action, player } = event;
    const prefix = 'P' + player + ' · ';
    if (takraw) {
        if (action) {
            const command = { 1: '점프', 2: '발차기', 4: '재시작', 6: '발차기 해제' }[data[0]];
            if (command)
                return (
                    prefix +
                    command +
                    (data[0] === 6 && data.length >= 3
                        ? ' · ' + (data[1] + 256 * data[2]) + 'ms'
                        : '')
                );
        } else if (data.length === 5) {
            const [x, y, buttons, ax, ay] = new Int8Array(data);
            return (
                prefix +
                '이동 (' +
                x +
                ', ' +
                y +
                ') · 조준 (' +
                ax +
                ', ' +
                ay +
                ')' +
                (buttons & 1 ? ' · 점프' : '') +
                (buttons & 2 ? ' · 발차기' : '')
            );
        }
    }
    return (
        prefix +
        (action ? '명령 ' : '입력 ') +
        Array.from(data.subarray(0, 12), (n) => n.toString(16).padStart(2, '0')).join(' ') +
        (data.length > 12 ? ' …' : '')
    );
}
