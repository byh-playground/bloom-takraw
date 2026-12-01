import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import serverModule from '../scripts/dev-server.cjs';

const old = mkdtempSync(join(tmpdir(), 'takraw-before-'));
const base = process.env.BASE_SHA;
const servers = [];
let browser;
async function serve(directory) {
    const server = serverModule.createServer(directory);
    servers.push(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return 'http://127.0.0.1:' + server.address().port + '/';
}
async function open(url, locale, broken) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await context.route('https://bloom-metrics.byh-playground.workers.dev/**', (route) =>
        route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }),
    );
    const page = await context.newPage();
    const errors = [];
    page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    try {
        await page.goto(url + '?lang=' + locale, { timeout: 25000, waitUntil: 'domcontentloaded' });
        if (broken) {
            await page.locator('#boot-status.error').waitFor({ timeout: 20000, state: 'attached' });
            if (!errors.some((error) => error.includes('unknown message quickTraining'))) {
                throw new Error('expected old translation error: ' + JSON.stringify(errors));
            }
            console.log('BOOT BEFORE reproduced: ' + JSON.stringify(errors));
            return;
        }
        await page.waitForFunction(() => window.__takraw?.ready === true, { timeout: 25000 });
        const button = page.locator('#quick-training');
        await button.waitFor({ state: 'visible', timeout: 5000 });
        if (!(await button.isEnabled())) throw new Error('training disabled');
        const boot = await page.evaluate(() => window.__takraw.diagnostics());
        if (locale === 'ko') await button.click();
        else {
            await page.locator('#open-start').click();
            await page.locator('#start-match').click();
        }
        const expected = locale === 'ko' ? 'training' : 'match';
        await page.waitForFunction(
            (mode) => {
                const d = window.__takraw?.diagnostics();
                return d?.mode === mode && d.tick > 0 && !d.failed;
            },
            expected,
            { timeout: 10000 },
        );
        const after = await page.evaluate(() => window.__takraw.diagnostics());
        if (await page.locator('#fatal-panel').isVisible()) throw new Error('fatal panel visible');
        if (errors.some((error) => /i18n:|unknown scene|\[BLOOM TAKRAW\]/.test(error)))
            throw new Error('runtime error: ' + JSON.stringify(errors));
        console.log('BOOT AFTER ' + locale + ' ' + JSON.stringify({
            version: boot.version, ready: boot.ready, stage: boot.bootstrapStage,
            mode: after.mode, phase: after.phase, tick: after.tick, errors,
        }));
    } catch (error) {
        console.log('BOOT SMOKE FAILURE ' + locale + ' ' + JSON.stringify(errors));
        throw error;
    } finally {
        await context.close();
    }
}
try {
    execFileSync('git', ['worktree', 'add', '--detach', old, base], { stdio: 'inherit' });
    const after = await serve(serverModule.root);
    browser = await chromium.launch({
        channel: 'chrome',
        headless: true,
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    await open(after, 'ko', false);
    await open(after, 'en', false);
} finally {
    await browser?.close();
    for (const server of servers) await new Promise((resolve) => server.close(resolve));
    execFileSync('git', ['worktree', 'remove', '--force', old], { stdio: 'inherit' });
    rmSync(old, { recursive: true, force: true });
}
