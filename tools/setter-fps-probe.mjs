import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import serverModule from '../scripts/dev-server.cjs';
const old = mkdtempSync(join(tmpdir(), 'takraw-fps-'));
const base = 'd9363097580665c4445484f83f3f43839c1bee23';
const servers = [];
let browser;
async function serve(directory) {
    const s = serverModule.createServer(directory);
    servers.push(s);
    await new Promise(resolve => s.listen(0, '127.0.0.1', resolve));
    return 'http://127.0.0.1:' + s.address().port;
}
async function live(url, label, device, seed) {
    const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 1, isMobile: device.mobile, hasTouch: device.mobile, serviceWorkers: 'block' });
    await context.route('https://bloom-metrics.byh-playground.workers.dev/**', route=>route.fulfill({status:204,headers:{'access-control-allow-origin':'*'}}));
    const page=await context.newPage(), errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',m=>{if(m.type()==='error' && /\[BLOOM TAKRAW\]|i18n:/.test(m.text()))errors.push(m.text());});
    try{
        await page.goto(url+'/?lang=ko&watch='+seed,{waitUntil:'domcontentloaded',timeout:25000});
        await page.waitForFunction(()=>window.__takraw?.ready && window.__takraw.diagnostics().mode==='watch',null,{timeout:30000});
        await page.waitForTimeout(1800);
        const result=await page.evaluate(async({seed,ms})=>{
            const r=window.__takraw,game=r.game,phy=game.physics,view=r.view;
            const gl=view.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
            const gpu=ext?gl.getParameter(ext.UNMASKED_RENDERER):gl.getParameter(gl.RENDERER);
            const intervals=[],tickMs=[],physicsMs=[];
            let renders=0,ticks=0,fine=0,steps=0,last=null;
            const render=view.render.bind(view),step=game.step.bind(game),pstep=phy.step.bind(phy);
            view.render=(...args)=>{const out=render(...args);const now=performance.now();if(last!==null)intervals.push(now-last);last=now;renders++;return out;};
            phy.step=(...args)=>{const t=performance.now();const out=pstep(...args);physicsMs.push(performance.now()-t);steps++;return out;};
            game.step=(...args)=>{const start=performance.now(),n=steps;const out=step(...args);tickMs.push(performance.now()-start);ticks++;if(steps-n>2)fine++;return out;};
            r.watch(seed);
            renders=ticks=fine=steps=0;intervals.length=tickMs.length=physicsMs.length=0;last=null;
            const start=performance.now();
            await new Promise(resolve=>setTimeout(resolve,ms));
            const elapsed=performance.now()-start;
            view.render=render;game.step=step;phy.step=pstep;
            const stats=values=>{const s=[...values].sort((a,b)=>a-b);return {avg:s.length?s.reduce((a,b)=>a+b,0)/s.length:0,p50:s[Math.floor(s.length*.5)]??0,p95:s[Math.min(s.length-1,Math.floor(s.length*.95))]??0,p99:s[Math.min(s.length-1,Math.floor(s.length*.99))]??0,max:s.at(-1)??0};};
            const d=r.diagnostics();
            return {version:d.version,gpu,quality:view.quality,viewport:[innerWidth,innerHeight],canvas:[view.renderer.domElement.width,view.renderer.domElement.height],elapsed,renders,fps:renders*1000/elapsed,ticks,tps:ticks*1000/elapsed,fine,steps,frameMs:stats(intervals),tickMs:stats(tickMs),physicsStepMs:stats(physicsMs),physicsMsPerTick:physicsMs.reduce((a,b)=>a+b,0)/Math.max(1,ticks),failed:d.failed,diagnosticErrors:d.errors,phase:d.phase};
        },{seed,ms:10000});
        console.log('FPS_RESULT '+JSON.stringify({label,device:device.name,seed,...result,errors}));
        if(result.failed||errors.length||!result.renders||!result.ticks)throw new Error('live execution failed: '+JSON.stringify({label,result,errors}));
    }finally{await context.close();}
}
async function sim(url,label,dir) {
    const context=await browser.newContext({serviceWorkers:'block'});
    const page=await context.newPage();
    try {
        const imports=readFileSync(join(dir,'index.html'),'utf8').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1];
        await page.route(url+'/probe',route=>route.fulfill({contentType:'text/html',body:'<script type="importmap">'+imports+'</script>'}));
        await page.goto(url+'/probe');
        const result=await page.evaluate(async()=>{
            const {default:RAPIER}=await import('rapier');
            const deterministic=await import('@bloom-gamekit/deterministic');
            const {TAKRAW_CONFIG:config}=await import('/src/config/game.js');
            const {TakrawGame}=await import('/src/simulation/game.js');
            await RAPIER.init();
            const time=deterministic.tickTime({tickRate:config.simulation.tickRate});
            const frame=tick=>({tick,tickRate:time.tickRate,inputs:[]});
            const g=new TakrawGame({RAPIER,config,deterministic,time});
            g.reset('watch',undefined,7);for(let i=0;i<80;i++)g.step(frame(i));
            const results=[];
            for(const seed of [2132,1252]){
                g.reset('watch',undefined,seed);
                const t0=performance.now();
                const times=[];
                let maxUp=0,maxHeight=0,normalJumps=0;
                for(let i=0;i<400;i++){
                    const t=performance.now();g.step(frame(i));times.push(performance.now()-t);
                    for(const p of g.physics.players) {
                        if(p.jump.active)normalJumps++;
                        if(p.role==='setter'&&!p.jump.active){maxUp=Math.max(maxUp,g.physics._bodyVelocity(p).y);maxHeight=Math.max(maxHeight,p.root.translation().y);}
                    }
                }
                const elapsed=performance.now()-t0, sorted=[...times].sort((a,b)=>a-b);
                const m=g.metrics;
                results.push({seed,elapsed,avgMs:times.reduce((a,b)=>a+b,0)/times.length,p95:sorted[Math.floor(sorted.length*.95)],logicSteps:m.logicSteps,physicsSteps:m.physicsSteps,fineTicks:m.fineTicks,maxUp,maxHeight,normalJumps,touches:m.contacts});
            }
            g.reset('watch',undefined,2132);
            for(let i=0;i<60;i++)g.step(frame(i));
            const saved=g.save();
            const other=new TakrawGame({RAPIER,config,deterministic,time});
            other.load(saved);
            const codec=deterministic.createValueCodec();
            function hash(game){return deterministic.hashBytes(codec.encode(game.save()));}
            let equal=hash(g)===hash(other),mismatch=null;
            for(let i=60;i<110;i++){g.step(frame(i));other.step(frame(i));if(hash(g)!==hash(other)){equal=false;mismatch=i;break;}}
            const replay={equal,mismatch};
            g.dispose();other.dispose();
            return {version:config.version,results,replay};
        });
        console.log('SIM_RESULT '+JSON.stringify({label,...result}));
        if(!result.replay.equal)throw new Error('snapshot replay mismatch '+JSON.stringify(result.replay));
    }finally{await context.close();}
}
try {
    execFileSync('git',['worktree','add','--detach',old,base],{stdio:'inherit'});
    const before=await serve(old),after=await serve(serverModule.root);
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
    console.log('BROWSER '+browser.version());
    const desktop={name:'desktop',viewport:{width:1280,height:720},mobile:false},mobile={name:'mobile-landscape',viewport:{width:844,height:390},mobile:true};
    await live(before,'before',desktop,2132);
    await live(after,'after',desktop,2132);
    await live(after,'after',mobile,1252);
    await live(before,'before',mobile,1252);
    await sim(before,'before',old);
    await sim(after,'after',serverModule.root);
} finally {
    await browser?.close();
    for(const s of servers)await new Promise(resolve=>s.close(resolve));
    execFileSync('git',['worktree','remove','--force',old],{stdio:'inherit'});
    rmSync(old,{recursive:true,force:true});
}
