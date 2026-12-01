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
        const start = performance.now();
        const rounded = (x) => Math.round(x * 1000) / 1000;
        const vec = (v) => [v.x,v.y,v.z].map(rounded);
        const cases = [];
        for (const seed of [2132,1252,1,365]) for (const variant of ['hard','off','soft']) cases.push({mode:'watch',seed,limit:({2132:90,1252:165,1:510,365:550})[seed],variant,at:({2132:68,1252:150,1:494,365:534})[seed]});
        for (const variant of ['hard','off','soft']) for (const [mode,seed,limit] of [['training',7,360],['watch',2132,600],['watch',1252,700],['watch',365,700]]) cases.push({mode,seed,limit,variant,at:0});
        for (const item of cases) {
            const {mode,seed,limit,variant,at} = item;
            const game = new TakrawGame({RAPIER,config,deterministic,time});
            game.reset(mode,undefined,seed);
            const phy = game.physics;
            const step = phy.step.bind(phy);
            const max={up:0, height:0, part:0, horizontal:0, footBelow:0,jumpHeight:0,ballSpeed:0};
            let tick=0, touches=0, sets=0, jumpStarts=0;
            let lastJump=new Set();
            const alter=()=>{
                for(const p of phy.players) for(const part of p.parts) {
                    if(!/^(foot|lowerLeg)/.test(part.name))continue;
                    if(variant==='hard')continue;
                    part.body.enableCcd(false);
                    if(variant==='soft')part.body.setSoftCcdPrediction(0.15);
                }
            };
            phy.step=(dt,inputs)=>{
                const before=phy.players.filter(p=>p.role==='setter').map(p=>({id:p.id,com:vec(phy._bodyVelocity(p)),y:p.root.translation().y,jump:p.jump.active}));
                const res=step(dt,inputs);
                const after=phy.players.filter(p=>p.role==='setter').map(p=>({id:p.id,com:vec(phy._bodyVelocity(p)),y:p.root.translation().y,jump:p.jump.active}));
                for(const p of phy.players){
                    const v=phy._bodyVelocity(p),height=p.root.translation().y;
                    if(p.jump.active){max.jumpHeight=Math.max(max.jumpHeight,height);if(!lastJump.has(p.id))jumpStarts++;}
                    if(p.role==='setter'&&!p.jump.active){
                        max.up=Math.max(max.up,v.y);
                        max.height=Math.max(max.height,height);
                        max.horizontal=Math.max(max.horizontal,Math.hypot(v.x,v.z));
                        max.part=Math.max(max.part,...p.parts.map(q=>phy._length(q.body.linvel())));
                    }
                    for(const part of p.parts)if(part.name.startsWith('foot'))max.footBelow=Math.max(max.footBelow,-part.body.translation().y);
                }
                lastJump=new Set(phy.players.filter(p=>p.jump.active).map(p=>p.id));
                touches+=res.filter(e=>e.type==='touch').length;
                max.ballSpeed=Math.max(max.ballSpeed,phy._length(phy.ball.linvel()));
                if(at>0&&tick===at&&Math.max(...after.map(p=>p.com[1]))>0.1) console.log(JSON.stringify({type:'exact',seed,variant,tick,dt,before,after}));
                return res;
            };
            let lastAttempt=0;
            for(tick=0;tick<limit;tick++){
                if(tick===at)alter();
                const inputs=mode==='training'?[{playerId:'local',input:new Uint8Array(config.input.size),commands:[]}]:[];
                game.step({tick,tickRate:time.tickRate,inputs});
                if(mode==='training'&&game.state.training.setAt!==null&&game.state.training.attempt!==lastAttempt){sets++;lastAttempt=game.state.training.attempt;}
                if(game.state.phase==='finished'||performance.now()-start>115000)break;
            }
            console.log(JSON.stringify({type:'case',...item,ticks:tick,max:Object.fromEntries(Object.entries(max).map(([k,v])=>[k,rounded(v)])),touches,sets,jumpStarts,score:game.state.score,rally:game.state.rally}));
            game.dispose();
            if(performance.now()-start>115000)break;
        }
    });
} finally {
    await browser.close();
    await new Promise((resolve)=>server.close(resolve));
}
