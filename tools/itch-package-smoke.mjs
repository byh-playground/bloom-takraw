import { chromium } from 'playwright';
import serverModule from '../scripts/dev-server.cjs';
const game = serverModule.createServer('dist/itch');
await new Promise((resolve) => game.listen(0, '127.0.0.1', resolve));
const gameUrl = 'http://127.0.0.1:' + game.address().port + '/';
const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    const errors = [], cdn = [], failed = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('requestfailed', (req) => failed.push(req.url()));
    await page.route('https://cdn.jsdelivr.net/**', (route) => {
        cdn.push(route.request().url());
        return route.abort();
    });
    await page.route('https://bloom-metrics.byh-playground.workers.dev/**', (route) =>
        route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }),
    );
    await page.route('http://localhost:8812/', (route) =>
        route.fulfill({
            contentType: 'text/html',
            body: '<html><body style="margin:0"><iframe style="width:960px;height:540px;border:0" src="' + gameUrl + '?lang=ko" allow="fullscreen"></iframe></body></html>',
        }),
    );
    await page.goto('http://localhost:8812/');
    const frame = page.frameLocator('iframe');
    await frame.locator('#quick-training').waitFor({ state: 'visible', timeout: 30000 });
    const child = page.frames().find((f) => f.url().startsWith(gameUrl));
    await child.waitForFunction(() => window.__takraw?.ready === true, null, { timeout: 30000 });
    await frame.locator('#quick-training').click();
    await child.waitForFunction(() => {
        const d = window.__takraw.diagnostics();
        return d.mode === 'training' && d.tick > 3 && !d.failed;
    }, null, { timeout: 10000 });
    const result = await child.evaluate(async () => ({
        version: window.__takraw.diagnostics().version,
        ready: window.__takraw.ready,
        mode: window.__takraw.diagnostics().mode,
        tick: window.__takraw.diagnostics().tick,
        embedded: window.self !== window.top,
        workers: (await navigator.serviceWorker.getRegistrations()).length,
    }));
    console.log('ITCH_SMOKE ' + JSON.stringify({ ...result, cdn, failed, errors }));
    if (result.version !== '0.31.19' || !result.ready || !result.embedded || result.workers || cdn.length || errors.length || failed.length)
        throw Error('itch iframe smoke failed');
} finally {
    await browser.close();
    await new Promise((resolve) => game.close(resolve));
}
