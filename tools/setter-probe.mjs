import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import serverModule from '../scripts/dev-server.cjs';
const server = serverModule.createServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + server.address().port;
const importmap = readFileSync('index.html', 'utf8').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
    const page = await browser.newPage();
    page.on('console', (m) => console.log('PROBE', m.text()));
    await page.route(url + '/probe', (route) => route.fulfill({contentType: 'text/html', body: '<script type="importmap">' + importmap + '</script>'}));
    await page.goto(url + '/probe');
    await page.evaluate(async () => {
        const { default: RAPIER } = await import('rapier');
        const deterministic = await import('@bloom-gamekit/deterministic');
        const { TAKRAW_CONFIG: config } = await import('/src/config/game.js');
        const { TakrawGame } = await import('/src/simulation/game.js');
        await RAPIER.init();
        const time = deterministic.tickTime({tickRate: config.simulation.tickRate});
        const cases = [['training',7,360],['watch',1252,700],['watch',365,700],['watch',2132,600],['watch',1164,600],['watch',36,600],['watch',1,600],['watch',7,600]];
        const start = performance.now();
        const rounded = (x) => Math.round(x * 1000) / 1000;
        const vec = (v) => [v.x,v.y,v.z].map(rounded);
        for (const [mode, seed, limit] of cases) {
            const game = new TakrawGame({RAPIER,config,deterministic,time});
            game.reset(mode,undefined,seed);
            const phy = game.physics;
            const step = phy.step.bind(phy);
            const history = new Map();
            const records = {};
            let events = [];
            let tick = 0;
            function sample(p, input) {
                return {tick, phase:game.state.phase,rally:game.state.rally,
                    root:vec(p.root.translation()),rv:vec(p.root.linvel()),com:vec(phy._bodyVelocity(p)),
                    jump:p.jump.active,grounded:p.grounded,age:rounded(p.jump.time),support:rounded(p.supportAge),
                    kick:p.kick.mode,receive:p.receive?.mode || null, held:!!input?.jump, press:!!input?.jumpPressed,
                    movement:[rounded(input?.x || 0),rounded(input?.z || 0)], legs:[p.legs.L.scale,p.legs.R.scale].map(rounded),
                    ai:game.ai[p.id].brain.mode,ball:vec(phy.ball.translation())};
            }
            phy.step = (dt, inputs) => {
                const players = phy.players.filter(p=>p.role==='setter');
                const before = players.map(p=>sample(p,inputs[p.id]));
                const res=step(dt,inputs);
                for (let i=0;i<players.length;i++) {
                    const p=players[i], b=before[i], a=sample(p,inputs[p.id]);
                    if(!history.has(p.id)) history.set(p.id,[]);
                    const hist=history.get(p.id);
                    hist.push({before:b,after:a,dt,events:res.map(e=>[e.type,e.playerId,e.part])});
                    if(hist.length>7) hist.shift();
                    const speed=Math.hypot(...a.com), impulse=Math.hypot(...a.com.map((v,j)=>v-b.com[j]));
                    const metrics={height:a.root[1],speed,impulse,up:a.com[1],horizontal:Math.hypot(a.com[0],a.com[2]),partSpeed:Math.max(...p.parts.map(q=>phy._length(q.body.linvel())))};
                    for (const [key,val] of Object.entries(metrics)) {
                        if(!records[key] || val>records[key].value) records[key]={value:rounded(val),id:p.id,tick,detail:hist.slice(-3)};
                    }
                }
                return res;
            };
            for(tick=0;tick<limit;tick++) {
                const inputs=mode==='training'?[{playerId:'local',input:new Uint8Array(config.input.size),commands:[]}]:[];
                game.step({tick,tickRate:time.tickRate,inputs});
                if(game.state.phase==='finished'||performance.now()-start>110000) break;
            }
            console.log(JSON.stringify({mode,seed,ticks:tick,records:Object.fromEntries(Object.entries(records).map(([k,v])=>[k,{value:v.value,id:v.id,tick:v.tick,detail:['height','impulse','up','horizontal','partSpeed'].includes(k)?v.detail:undefined}]))}));
            game.dispose();
            if(performance.now()-start>110000) break;
        }
    });
} finally {
    await browser.close();
    await new Promise((resolve)=>server.close(resolve));
}
