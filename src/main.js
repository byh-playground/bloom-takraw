import { bootCommunityGame } from './community/bridge.js';
import { TAKRAW_INTRO } from './config/intro.js';
import { TAKRAW_DIAGNOSTIC_NAME } from './config/game.js';

// Load the runtime after the shell so a failed CDN import stays visible.
// The page text comes first: index.html leaves every data-i18n element empty until LOCALE.applyPage fills it (docs/i18n.md).
const message = document.getElementById('boot-message');
for (const button of document.querySelectorAll('.start-button')) button.disabled = true;
const actions = [
    { id: 'ai', surface: 'game' },
    { id: 'training', surface: 'game' },
    { id: 'campaign', surface: 'game' },
    { id: 'online', surface: 'game', party: true },
];

async function load(connection, importGame) {
    let boot = null;
    try {
        const [{ LOCALE }, { PAGE, BOOT }] = await Promise.all([
            import('./i18n/locale.js'),
            import('./i18n/messages/page.js'),
        ]);
        boot = BOOT;
        LOCALE.applyPage(document, PAGE);
        message.textContent = boot.loading();
        const { bootTakraw } = await importGame();
        await bootTakraw(connection);
    } catch (error) {
        if (connection) throw error;
        if (window.parent !== window) window.BloomGameLoader.reportFailure(error);
        console.error(`[${TAKRAW_DIAGNOSTIC_NAME}]`, error);
        document.getElementById('boot-status').className = 'boot-status error';
        // Without the i18n module there is no language to write in; the reload button keeps its ↻ glyph.
        if (!window.__takraw) message.textContent = boot ? boot.failed() : '⚠';
        const reload = document.getElementById('reload-button');
        reload.hidden = false;
        // The UI owns this listener once bootTakraw has created the runtime.
        if (!window.__takraw)
            reload.addEventListener('click', () => location.reload(), { once: true });
    }
}
// 기존 소개영상과 같은 격리 관전 경기. 저장·매칭은 열지 않고 첫 득점 뒤 다시 서브한다.
const showcase = {
    src: './?showcaseDemo=1',
    title: TAKRAW_INTRO.title,
    tips: [
        { ko: '공이 떨어질 위치로 먼저 이동하세요.', en: 'Move under the ball before it lands.' },
        { ko: '점프를 길게 누르면 더 높이 떠요.', en: 'Hold jump to leap higher.' },
        {
            ko: '동료가 올려 준 공을 공중에서 차면 스파이크!',
            en: 'Kick the set in midair to spike!',
        },
    ],
    ready: (win) => Boolean(win.__takraw?.ready),
    start(win) {
        const runtime = win.__takraw;
        if (!runtime.watch(TAKRAW_INTRO.seed)) throw Error('Showcase match unavailable');
        return () => runtime.dispose();
    },
};
await bootCommunityGame({ actions, load, showcase });
