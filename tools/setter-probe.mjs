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
        const cases = [['watch',2132,85],['watch',1252,161],['watch',1,506],['watch',365,546]];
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
            const targetTick = {2132:68,1252:150,1:494,365:534}[seed];
            const targetId = seed===2132?1:4;
            const p = phy.players[targetId];
            const world = phy.world;
            const worldStep = world.step.bind(world);
            let sub = 0;
            function inspectContacts() {
                const contacts = [];
                for (const part of p.parts) {
                    const collider = world.getCollider(part.colliderHandle);
                    world.contactPairsWith(collider, (other) => {
                        const meta = phy.colliderMeta.get(other.handle);
                        world.contactPair(collider, other, (m, flipped) => {
                            let impulse = 0;
                            let maxDepth = 0;
                            for (let i=0;i<m.numContacts();i++) {
                                impulse += Math.abs(m.contactImpulse(i));
                                maxDepth = Math.min(maxDepth,m.contactDist(i));
                            }
                            if (impulse>0.1 || maxDepth< -0.03) contacts.push({part:part.name,other:meta,impulse:rounded(impulse),depth:rounded(maxDepth),normal:vec(m.normal()),flipped});
                        });
                    });
                }
                return contacts.sort((a,b)=>b.impulse-a.impulse).slice(0,12);
            }
            world.step = (...args) => {
                const at = tick === targetTick;
                const before = at ? {com:vec(phy._bodyVelocity(p)),root:vec(p.root.linvel()),parts:p.parts.map(q=>[q.name,vec(q.body.translation()),vec(q.body.linvel())]),contacts:inspectContacts()} : null;
                const res = worldStep(...args);
                if (at) console.log(JSON.stringify({stage:'world',seed,tick,sub,before,after:{com:vec(phy._bodyVelocity(p)),root:vec(p.root.linvel()),parts:p.parts.map(q=>[q.name,vec(q.body.translation()),vec(q.body.linvel())]),contacts:inspectContacts()},players:phy.players.map(q=>({id:q.id,root:vec(q.root.translation()),vel:vec(phy._bodyVelocity(q)),jump:q.jump.active,kick:q.kick.mode})),ball:vec(phy.ball.translation())}));
                return res;
            };
            phy.step = (dt, inputs) => {
                if (tick!==targetTick) return step(dt,inputs);
                sub++;
                const before=sample(p,inputs[p.id]);
                const res=step(dt,inputs);
                console.log(JSON.stringify({stage:'whole-step',seed,tick,sub,dt,before,after:sample(p,inputs[p.id])}));
                return res;
            };
            for(tick=0;tick<limit;tick++) {
                const inputs=mode==='training'?[{playerId:'local',input:new Uint8Array(config.input.size),commands:[]}]:[];
                game.step({tick,tickRate:time.tickRate,inputs});
                if(game.state.phase==='finished'||performance.now()-start>110000) break;
            }
            console.log(JSON.stringify({mode,seed,ticks:tick}));
            game.dispose();
            if(performance.now()-start>110000) break;
        }
    });
} finally {
    await browser.close();
    await new Promise((resolve)=>server.close(resolve));
}
