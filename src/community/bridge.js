import { createCommunityDuel, createCommunityShowcase } from './community.generated.js';
// Demo documents bind the pause convention through the bridge they already
// import; the implementation lives in the GameKit community module.
export { bindShowcasePause } from './community.generated.js';
// One document advertises its capabilities before any game action runs.
// A boot ID belongs to the document; each activation gets its own launch ID.
export const sdkVersion = 3;
const channel = 'bloom.community.lifecycle';
const handshakeMs = 12000;
const startupMs = 45000;
const closeMs = 10000;
const heartbeatMs = 4000;
const validId = (value) => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
const packet = (type, fields) => ({ channel, version: sdkVersion, type, ...fields });
export const validAction = (id, surface) =>
    typeof id === 'string' &&
    /^[a-z][a-z0-9-]{0,47}$/.test(id) &&
    id !== 'exit' &&
    ['game', 'panel'].includes(surface);
const supports = (list, id, surface) =>
    Array.isArray(list) && list.some((item) => item?.id === id && item.surface === surface);

function supportsParty(actions, action, surface, party) {
    return (
        surface === 'game' &&
        validId(party?.key) &&
        Number.isInteger(party.size) &&
        party.size >= 2 &&
        party.size <= 20 &&
        Number.isInteger(party.slot) &&
        party.slot >= 0 &&
        party.slot < party.size &&
        actions.some(
            (item) => item.id === action && item.surface === surface && item.party === true,
        )
    );
}

export function communityEntry(entryUrl) {
    const url = new URL(entryUrl);
    url.searchParams.set('bloomCommunity', String(sdkVersion));
    return url.href;
}

export function hostCommunityGame({ frame, origin, onState, onReturn, onSignal }) {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let state, detail, bootId, actions, timer, pulse, lastResponse, launch;
    let requested = false;
    let preparedWaiters = [];
    function settlePrepared(result) {
        const waiters = preparedWaiters;
        preparedWaiters = [];
        for (const resolve of waiters) resolve(result);
    }
    const retired = new Set();
    function send(type, fields = {}) {
        frame.contentWindow?.postMessage(
            packet(type, { bootId, launchId: launch?.launchId, ...fields }),
            origin,
        );
    }
    function transition(next, message) {
        clearTimeout(timer);
        clearInterval(pulse);
        state = next;
        detail = message;
        if (state === 'ready') {
            lastResponse = performance.now();
            pulse = setInterval(() => {
                if (document.hidden) return;
                if (performance.now() - lastResponse > heartbeatMs * 4) transition('unresponsive');
                else send('ping');
            }, heartbeatMs);
        } else if (state === 'checking') {
            send('ping');
            timer = setTimeout(() => transition('unresponsive'), heartbeatMs);
        } else if (state === 'closing') {
            timer = setTimeout(() => transition('delayed'), closeMs);
        } else if (['connecting', 'preparing', 'starting'].includes(state)) {
            // Preparing now covers the whole showcase boot, so it gets the
            // screen-startup budget; only the first response is a handshake.
            timer = setTimeout(
                () => transition('failed', '연결 시간이 초과됐어요.'),
                state === 'connecting' ? handshakeMs : startupMs,
            );
        }
        if (next === 'standby') settlePrepared('standby');
        else if (next === 'failed' || next === 'closed') settlePrepared('failed');
        if (next !== 'closed') onState(next, message);
    }
    function prepare() {
        requested = true;
        if (state === 'preloaded') {
            transition('preparing');
            send('prepare');
        }
    }
    function start() {
        if (!launch || state !== 'standby') return;
        if (
            !supports(actions, launch.action, launch.surface) ||
            (launch.party && !supportsParty(actions, launch.action, launch.surface, launch.party))
        ) {
            transition('failed', '게임이 이 기능을 지원하지 않아요. 마을을 새로고침해 주세요.');
            return;
        }
        transition('starting');
        send('context', launch);
    }
    function retire() {
        if (bootId) retired.add(bootId);
        bootId = null;
        actions = null;
    }
    function onBoot(data) {
        if (retired.has(data.bootId) || bootId === data.bootId || state === 'failed') return;
        if (data.version !== sdkVersion)
            return transition('failed', '게임과 마을의 SDK 버전이 달라요.');
        if (['closing', 'delayed'].includes(state)) return;
        // A published host accepts only games built through the same delivery contract.
        if (
            document.querySelector('meta[name="bloom-gamekit-release"]') &&
            (!frame.contentDocument?.querySelector(
                'meta[name="bloom-gamekit-release"][content="1"]',
            ) ||
                !frame.contentWindow?.BloomGameLoader?.importGame)
        )
            return transition('failed', '게임 배포 파일을 확인해 주세요.');
        retire();
        bootId = data.bootId;
        actions = data.actions;
        transition('preloaded');
        if (requested) prepare();
    }
    globalThis.addEventListener(
        'message',
        ({ source, origin: sender, data }) => {
            if (
                sender !== origin ||
                source !== frame.contentWindow ||
                data?.channel !== channel ||
                !validId(data.bootId)
            )
                return;
            if (data.type === 'ready') return onBoot(data);
            if (data.version !== sdkVersion || data.bootId !== bootId) return;
            if (state === 'preparing' && data.type === 'standby') {
                transition('standby');
                start();
                return;
            }
            if (
                data.type === 'failed' &&
                ['preparing', 'standby'].includes(state) &&
                !data.launchId
            ) {
                transition('failed', '게임 리소스를 준비하지 못했어요.');
                return;
            }
            if (!launch || data.launchId !== launch.launchId) return;
            if (data.type === 'game-signal' && launch.party?.size === 2) {
                onSignal?.(data.packet, launch.party);
                return;
            }
            if (data.type === 'return') {
                const action = launch;
                launch = null;
                transition('standby');
                onReturn(action);
                return;
            }
            if (state === 'failed') return;
            if (data.type === 'failed') {
                transition(
                    'failed',
                    typeof data.message === 'string' ? data.message : '게임을 열지 못했어요.',
                );
            } else if (data.type === 'connected' && state === 'starting') {
                transition('ready');
            } else if (data.type === 'navigating' && (state === 'ready' || state === 'starting')) {
                retire();
                transition('connecting');
            } else if (
                data.type === 'pong' &&
                ['ready', 'checking', 'unresponsive'].includes(state)
            ) {
                lastResponse = performance.now();
                if (state !== 'ready') transition('ready');
            }
        },
        options,
    );
    document.addEventListener(
        'visibilitychange',
        () => {
            lastResponse = performance.now();
        },
        options,
    );
    transition('connecting');
    return {
        prepare,
        // Resolves once preparation settles: 'standby' when the document is
        // ready to activate, 'failed' when it cannot be. The building-entry
        // loading gate waits on this instead of entering the room early.
        whenPrepared() {
            if (state === 'standby' || state === 'ready') return Promise.resolve('standby');
            if (state === 'failed' || state === 'closed') return Promise.resolve('failed');
            return new Promise((resolve) => preparedWaiters.push(resolve));
        },
        activate(action, surface, party) {
            if (launch || state === 'closed' || !validAction(action, surface))
                throw Error('Invalid Community activation');
            launch = {
                action,
                surface,
                launchId: crypto.randomUUID(),
                ...(party === undefined ? {} : { party }),
            };
            prepare();
            if (state === 'standby') start();
            else onState(state, detail);
        },
        signal(packet) {
            if (launch?.party?.size === 2 && (state === 'starting' || state === 'ready'))
                send('game-signal', { packet });
        },
        requestClose() {
            if (state !== 'ready' || launch?.surface !== 'panel') return;
            transition('closing');
            send('close');
        },
        wait() {
            if (state === 'delayed') transition('closing');
            if (state === 'unresponsive') transition('checking');
        },
        close() {
            if (bootId) send('dispose');
            transition('closed');
            listeners.abort();
        },
    };
}

export function wantsCommunity(search = location.search) {
    return globalThis.parent !== globalThis && new URLSearchParams(search).has('bloomCommunity');
}

function createActivation(data, send, release) {
    const { launchId, action, surface } = data;
    const controller = new AbortController();
    let handleClose,
        cleanup,
        closing = false,
        ready = false;
    function notify(type, fields) {
        if (!controller.signal.aborted) send(type, { launchId, ...fields });
    }
    function fail(message) {
        notify('failed', { message });
    }
    async function deactivate(returning) {
        if (controller.signal.aborted) return;
        controller.abort();
        try {
            await cleanup?.();
            release();
            if (returning) send('return', { launchId });
        } catch {
            send('failed', { launchId, message: '화면을 정리하지 못했어요.' });
        }
    }
    const signals = new Set();
    const connection = {
        duel() {
            return createCommunityDuel(connection);
        },
        sendSignal(packet) {
            if (controller.signal.aborted || data.party?.size !== 2) return false;
            notify('game-signal', { packet });
            return true;
        },
        onSignal(listener) {
            signals.add(listener);
            return () => signals.delete(listener);
        },
        launchId,
        action,
        surface,
        fail,
        ...(data.party
            ? { party: { key: data.party.key, slot: data.party.slot, size: data.party.size } }
            : {}),
        signal: controller.signal,
        onClose(handler) {
            if (typeof handler !== 'function') throw TypeError('Expected a close handler');
            handleClose = handler;
        },
        onDeactivate(handler) {
            if (typeof handler !== 'function' || cleanup)
                throw TypeError('Expected one cleanup handler');
            cleanup = handler;
        },
        ready() {
            if (ready) return;
            if (surface === 'panel' && !handleClose)
                return fail('패널 닫기 처리가 등록되지 않았어요.');
            ready = true;
            notify('connected');
        },
        requestReturn: () => deactivate(true),
    };
    return {
        connection,
        dispose: () => deactivate(false),
        receive(type, packet) {
            if (type === 'game-signal' && data.party?.size === 2 && !controller.signal.aborted) {
                for (const listener of signals) listener(packet);
                return;
            }
            if (type === 'ping') notify('pong');
            if (type === 'close' && surface === 'panel' && ready && !closing) {
                closing = true;
                Promise.resolve()
                    .then(handleClose)
                    .catch(() => fail('저장하지 못했어요. 변경 사항을 확인해 주세요.'));
            }
        },
    };
}

// The release graph stamps this one HTML dependency with its URL and integrity.
// The browser fetches it without evaluation. Activation imports that exact URL.
function gameEntry() {
    const entries = document.head.querySelectorAll('link[data-community-entry]');
    const entry = entries[0];
    if (
        entries.length !== 1 ||
        entry.rel !== 'modulepreload' ||
        !entry.getAttribute('href')?.trim() ||
        entry.hasAttribute('media') ||
        entry.crossOrigin === 'use-credentials'
    )
        throw Error('Expected one unconditional Community modulepreload');
    const url = new URL(entry.href);
    if (url.origin !== location.origin || !/\.m?js$/u.test(url.pathname) || url.hash)
        throw Error('Invalid Community game module');
    return url.href;
}

export function importCommunityGame() {
    return globalThis.BloomGameLoader.importGame(gameEntry());
}

// One showcase declaration shape for every game: title is a { ko, en } pair
// and tips are localized lines. src defaults to the isolated demo address
// and readiness defaults to the demo document's data-showcase-ready="1"
// flag, so games declare neither. A game with a different demo document
// (Soulmori's preview) overrides src only.
export function normalizeShowcase(showcase) {
    if (showcase === undefined) return undefined;
    const { title, tips } = showcase ?? {};
    if (
        !title ||
        typeof title !== 'object' ||
        typeof title.ko !== 'string' ||
        !title.ko.trim() ||
        typeof title.en !== 'string' ||
        !title.en.trim() ||
        !Array.isArray(tips) ||
        !tips.length ||
        (showcase.src !== undefined && (typeof showcase.src !== 'string' || !showcase.src)) ||
        (showcase.ready !== undefined && typeof showcase.ready !== 'function')
    )
        throw Error('Invalid Community showcase');
    return {
        src: './?showcaseDemo=1',
        ready: (win) => win.document?.documentElement?.dataset.showcaseReady === '1',
        ...showcase,
    };
}

// Standby has no activation timeout: a player can stay in the hall indefinitely.
export function joinCommunity({ actions, showcase: declaredShowcase, prepare, activate }) {
    const showcase = normalizeShowcase(declaredShowcase);
    if (
        typeof activate !== 'function' ||
        !Array.isArray(actions) ||
        !actions.length ||
        !actions.every((a) => validAction(a?.id, a?.surface)) ||
        (showcase !== undefined && actions.some((a) => a.id === 'showcase'))
    )
        throw Error('Invalid Community client');
    // The showcase is part of the default SDK flow: the building-entry
    // loading gate waits for the demo boot, and the pad only reveals what
    // is already prepared.
    let demo = null;
    const ensureDemo = () =>
        (demo ??= showcase === undefined ? null : createCommunityShowcase(showcase));
    const advertised = showcase ? [{ id: 'showcase', surface: 'panel' }, ...actions] : actions;
    const target = globalThis.parent,
        origin = location.origin,
        bootId = crypto.randomUUID();
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let prepared = false,
        preparing = false,
        active;
    const retired = new Set();
    function send(type, fields = {}) {
        if (!listeners.signal.aborted)
            target.postMessage(packet(type, { bootId, ...fields }), origin);
    }
    function dispose() {
        listeners.abort();
        void demo?.dispose();
        void active?.dispose();
    }
    function reportLoadFailure() {
        if (active) active.connection.fail('게임 파일을 불러오지 못했어요.');
        else if (prepared) send('failed');
    }
    globalThis.addEventListener('bloom-game-load-error', reportLoadFailure, options);
    async function start(data) {
        if (!prepared || active || !validId(data.launchId) || retired.has(data.launchId)) return;
        if (
            !supports(advertised, data.action, data.surface) ||
            (data.party !== undefined &&
                !supportsParty(actions, data.action, data.surface, data.party))
        ) {
            send('failed', { launchId: data.launchId, message: '지원하지 않는 기능입니다.' });
            return;
        }
        retired.add(data.launchId);
        const instance = createActivation(data, send, () => {
            active = null;
        });
        active = instance;
        try {
            if (showcase && data.action === 'showcase') ensureDemo().open(instance.connection);
            else {
                if (data.surface === 'game') await demo?.dispose();
                await activate(instance.connection);
            }
        } catch (error) {
            console.error(error);
            instance.connection.fail('게임을 열지 못했어요.');
        }
    }
    globalThis.addEventListener(
        'message',
        ({ origin: sender, source, data }) => {
            if (
                source !== target ||
                sender !== origin ||
                data?.channel !== channel ||
                data.version !== sdkVersion ||
                data.bootId !== bootId
            )
                return;
            if (data.type === 'dispose') return dispose();
            if (data.type === 'prepare' && !preparing) {
                preparing = true;
                Promise.resolve()
                    .then(() => {
                        gameEntry();
                        // Standby means the showcase demo has finished booting
                        // too, so the room never absorbs its load peak. A demo
                        // that resolves 'failed' (or throws) still reaches
                        // standby: the panel shows the failure immediately and
                        // the game itself stays usable.
                        const demoReady = Promise.resolve()
                            .then(() => ensureDemo()?.preload())
                            .catch((error) => {
                                console.error(error);
                                return 'failed';
                            });
                        return Promise.all([demoReady, prepare?.(listeners.signal)]);
                    })
                    .then(
                        () => {
                            const loader = globalThis.BloomGameLoader;
                            if (typeof loader?.importGame !== 'function' || loader.failure) {
                                send('failed');
                                return;
                            }
                            prepared = true;
                            send('standby');
                        },
                        () => send('failed'),
                    );
            } else if (data.type === 'context') void start(data);
            else if (active && data.launchId === active.connection.launchId)
                active.receive(data.type, data.packet);
        },
        options,
    );
    globalThis.addEventListener(
        'pagehide',
        () => {
            if (active) send('navigating', { launchId: active.connection.launchId });
            dispose();
        },
        options,
    );
    send('ready', {
        actions: advertised.map(({ id, surface, party }) => ({
            id,
            surface,
            ...(party === true ? { party: true } : {}),
        })),
    });
    return { dispose };
}

// The isolated showcase can be reopened before the single-use game starts.
// Games with their own panel lifecycle use joinCommunity directly.
export async function bootCommunityGame({ actions, load, showcase }) {
    if (typeof load !== 'function') throw TypeError('Expected a game loader');
    if (!wantsCommunity()) {
        try {
            return await load(null, importCommunityGame);
        } catch (error) {
            globalThis.BloomGameLoader.reportFailure(error);
            throw error;
        }
    }
    if (!Array.isArray(actions) || actions.some((action) => action.surface !== 'game'))
        throw Error('Game activations only');
    if (!showcase) throw Error('Missing Community showcase');
    let started = false;
    return joinCommunity({
        actions,
        showcase,
        async activate(connection) {
            if (started) throw Error('This game document has already started');
            started = true;
            // A standalone boot gate can stay open for a manual reload. A hall
            // must cancel the joint launch as soon as that gate reports
            // failure through the shared data-boot-state flag, even while the
            // game module is still loading.
            const gate = document.documentElement;
            const watch = new MutationObserver(() => {
                if (gate.dataset.bootState === 'failed')
                    connection.fail('게임 리소스를 불러오지 못했어요.');
                if (['failed', 'ready'].includes(gate.dataset.bootState)) watch.disconnect();
            });
            watch.observe(gate, { attributes: true, attributeFilter: ['data-boot-state'] });
            connection.signal.addEventListener('abort', () => watch.disconnect(), {
                once: true,
            });
            try {
                await load(connection, importCommunityGame);
            } finally {
                watch.disconnect();
            }
        },
    });
}
