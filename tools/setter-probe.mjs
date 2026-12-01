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
        const started = performance.now();
        const round = (x) => Math.round(x * 1000) / 1000;
        const vec = (v) => [v.x,v.y,v.z].map(round);
        const cases=[['watch',2132,600],['watch',1252,700],['watch',365,700],['watch',1,600],['training',7,360]].map(([mode,seed,limit])=>({mode,seed,limit,variant:'production',at:0}));
        for(const item of cases) {
            const {mode,seed,limit,variant,at}=item;
            const game=new TakrawGame({RAPIER,config,deterministic,time});
            game.reset(mode,undefined,seed);
            const phy=game.physics;
            const step=phy.step.bind(phy);
            let tick=0,touches=0,sets=0,jumps=0,lastAttempt=0;
            const max={up:0,height:0,part:0,jumpHeight:0,footBelow:0};
            let previousJumps=new Set(), worst=null;
            phy.step=(dt,inputs)=>{
                const before=phy.players.filter(p=>p.role==='setter').map(p=>({id:p.id,com:vec(phy._bodyVelocity(p)),y:p.root.translation().y,jump:p.jump.active}));
                const out=step(dt,inputs);
                const after=phy.players.filter(p=>p.role==='setter').map(p=>({id:p.id,com:vec(phy._bodyVelocity(p)),y:p.root.translation().y,jump:p.jump.active}));
                for(const p of phy.players){
                    const v=phy._bodyVelocity(p),h=p.root.translation().y;
                    if(p.jump.active){max.jumpHeight=Math.max(max.jumpHeight,h);if(!previousJumps.has(p.id))jumps++;}
                    if(p.role==='setter'&&!p.jump.active){if(v.y>max.up){max.up=v.y;worst={tick,id:p.id,dt,vel:vec(v),height:h,grounded:p.grounded};}max.height=Math.max(max.height,h);max.part=Math.max(max.part,...p.parts.map(q=>phy._length(q.body.linvel())));}
                    for(const f of [p.byName.footL,p.byName.footR])max.footBelow=Math.max(max.footBelow,-f.body.translation().y);
                }
                previousJumps=new Set(phy.players.filter(p=>p.jump.active).map(p=>p.id));
                touches+=out.filter(e=>e.type==='touch').length;
                if(at>0&&tick===at)console.log(JSON.stringify({type:'exact',seed,variant,tick,dt,before,after}));
                return out;
            };
            for(tick=0;tick<limit;tick++){
                game.step({tick,tickRate:time.tickRate,inputs:mode==='training'?[{playerId:'local',input:new Uint8Array(config.input.size),commands:[]}]:[]});
                if(mode==='training'&&game.state.training.setAt!==null&&game.state.training.attempt!==lastAttempt){sets++;lastAttempt=game.state.training.attempt;}
                if(game.state.phase==='finished'||performance.now()-started>110000)break;
            }
            console.log(JSON.stringify({type:'case',...item,ticks:tick,fineTicks:game.metrics.fineTicks,max:Object.fromEntries(Object.entries(max).map(([k,v])=>[k,round(v)])),worst,touches,sets,jumps,score:game.state.score,rally:game.state.rally}));
            if(tick<limit)throw new Error('case did not finish: '+JSON.stringify(item));
            if(!(max.up<2 && max.height<1.3 && max.footBelow===0))throw new Error('setter flight or floor regression: '+JSON.stringify(item));
            if(mode==='training'&&sets<3)throw new Error('training sets regressed');
            if(mode==='watch'&&!(jumps>0 && max.jumpHeight>2 && touches>0))throw new Error('normal jump/contact regressed');
            if(game.metrics.fineTicks>=limit)throw new Error('all ticks became fine');
            game.dispose();
        }
    });
} finally {
    await browser.close();
    await new Promise((resolve)=>server.close(resolve));
}
