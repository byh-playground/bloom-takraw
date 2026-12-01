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
        const cases=[];
        for(const seed of [2132,1252,1,365]) cases.push({mode:'watch',seed,limit:({2132:90,1252:165,1:510,365:550})[seed],variant:'exact-fine',at:({2132:68,1252:150,1:494,365:534})[seed]});
        for(const variant of ['predict','predict-margin','fine-all']) for(const [mode,seed,limit] of [['watch',2132,600],['watch',1252,700],['watch',365,700],['watch',1,600],['training',7,360]]) cases.push({mode,seed,limit,variant,at:0});
        for(const item of cases) {
            const {mode,seed,limit,variant,at}=item;
            const game=new TakrawGame({RAPIER,config,deterministic,time});
            game.reset(mode,undefined,seed);
            const phy=game.physics;
            const step=phy.step.bind(phy),fine=phy.fineStepNeeded.bind(phy);
            let tick=0,extra=0,touches=0,sets=0,jumps=0,lastAttempt=0;
            const max={up:0,height:0,part:0,jumpHeight:0,footBelow:0};
            let previousJumps=new Set(), worst=null;
            function risk(p, foot) {
                const body=foot.body,h=foot.halfExtents,q=body.rotation(),pos=body.translation(),v=body.linvel(),w=body.angvel();
                const ext=Math.abs(phy._rotate(q,phy._v(1,0,0)).y)*h.x+Math.abs(phy._rotate(q,phy._v(0,1,0)).y)*h.y+Math.abs(phy._rotate(q,phy._v(0,0,1)).y)*h.z;
                const gap=pos.y-ext;
                const horizon=phy.settings.tickSeconds;
                const speed=Math.max(0,-v.y+Math.hypot(w.x,w.z)*Math.hypot(h.x,h.y,h.z));
                const gait=phy.settings.drive.gait;
                const clearance=Math.max(0,gait.footHeight-h.y);
                const accel=variant==='predict-margin'?gait.footForce/foot.mass:0;
                const travel=speed*horizon+0.5*(phy.settings.gravity+accel)*horizon*horizon;
                let contact=false;
                const collider=phy.world.getCollider(foot.colliderHandle),floor=phy.world.getCollider(phy.floorHandle);
                phy.world.contactPair(collider,floor,m=>{if(m.numSolverContacts()>0)contact=true;});
                return {gap:round(gap),travel:round(travel),contact,needs:!contact && gap<=travel+clearance};
            }
            phy.fineStepNeeded=(inputs)=>{
                if(fine(inputs))return true;
                if(variant==='exact-fine'){if(tick===at){extra++;return true;}return false;}
                if(variant==='fine-all'){extra++;return true;}
                for(const p of phy.players)for(const foot of [p.byName.footL,p.byName.footR])if(risk(p,foot).needs){extra++;return true;}
                return false;
            };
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
            console.log(JSON.stringify({type:'case',...item,ticks:tick,extra,fineTicks:game.metrics.fineTicks,max:Object.fromEntries(Object.entries(max).map(([k,v])=>[k,round(v)])),worst,touches,sets,jumps,score:game.state.score,rally:game.state.rally}));
            game.dispose();
            if(performance.now()-started>110000)break;
        }
    });
} finally {
    await browser.close();
    await new Promise((resolve)=>server.close(resolve));
}
