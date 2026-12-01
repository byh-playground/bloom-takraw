import { chromium } from 'playwright';
import { createServer } from 'node:http';
import serverModule from '../scripts/dev-server.cjs';

const game = serverModule.createServer('dist/itch');
await new Promise((resolve) => game.listen(0, '127.0.0.1', resolve));
const gameUrl = 'http://127.0.0.1:' + game.address().port + '/';
const parent = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(
        '<!doctype html><html><body style="margin:0"><iframe style="width:960px;height:540px;border:0" src="' +
            gameUrl +
            '?lang=ko" allow="fullscreen"></iframe></body></html>',
    );
});
await new Promise((resolve) => parent.listen(0, '127.0.0.1', resolve));
const parentUrl = 'http://127.0.0.1:' + parent.address().port + '/';
const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
    for (const embedded of [false, true]) {
        const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
        const page = await context.newPage();
        const errors = [],
            cdn = [],
            failed = [],
            logs = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('console', (message) => {
            if (message.type() === 'error') logs.push(message.text());
        });
        page.on('requestfailed', (req) => failed.push([req.url(), req.failure()]));
        page.on('response', (res) => {
            if (res.status() >= 400) failed.push([res.url(), res.status()]);
        });
        await page.route('https://cdn.jsdelivr.net/**', (route) => {
            cdn.push(route.request().url());
            return route.abort();
        });
        await page.route('https://bloom-metrics.byh-playground.workers.dev/**', (route) =>
            route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }),
        );
        let frame;
        try {
            await page.goto(embedded ? parentUrl : gameUrl + '?lang=ko', {
                waitUntil: 'domcontentloaded',
                timeout: 20000,
            });
            if (embedded) {
                await page.locator('iframe').waitFor({ timeout: 5000 });
                const handle = await page.locator('iframe').elementHandle();
                frame = await handle.contentFrame();
                await frame.waitForURL(gameUrl + '?lang=ko', { timeout: 10000 });
            } else frame = page.mainFrame();
            await frame.waitForFunction(() => window.__takraw?.ready === true, null, {
                timeout: 25000,
            });
            await frame.locator('#quick-training').click({ timeout: 10000 });
            await frame.waitForFunction(
                () => {
                    const d = window.__takraw.diagnostics();
                    return d.mode === 'training' && d.tick > 3 && !d.failed;
                },
                null,
                { timeout: 10000 },
            );
            const result = await frame.evaluate(async () => ({
                version: window.__takraw.diagnostics().version,
                ready: window.__takraw.ready,
                mode: window.__takraw.diagnostics().mode,
                tick: window.__takraw.diagnostics().tick,
                embedded: window.self !== window.top,
                workers: (await navigator.serviceWorker.getRegistrations()).length,
            }));
            console.log('ITCH_SMOKE ' + JSON.stringify({ ...result, cdn, failed, errors, logs }));
            if (result.version !== '0.31.19' || result.embedded !== embedded || (embedded && result.workers) || cdn.length || errors.length)
                throw Error('itch runtime smoke failed');
        } catch (error) {
            const detail = await frame?.evaluate(() => ({
                boot: document.getElementById('boot-message')?.textContent,
                fatal: document.getElementById('fatal-message')?.textContent,
                runtime: window.__takraw?.diagnostics(),
                body: document.body?.innerText.slice(0, 400),
            })).catch(() => null);
            console.log('ITCH_SMOKE_FAILURE ' + JSON.stringify({ embedded, frames: page.frames().map((f) => f.url()), detail, cdn, failed, errors, logs }));
            throw error;
        } finally {
            await context.close();
        }
    }
} finally {
    await browser.close();
    await new Promise((resolve) => parent.close(resolve));
    await new Promise((resolve) => game.close(resolve));
}
