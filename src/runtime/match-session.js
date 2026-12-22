import { TakrawAuthorityClient } from './authority-client.js';
import { TAKRAW_MODE_POLICY, TAKRAW_RUNTIME } from '../config/runtime.js';
import { TAKRAW_MODES } from '../simulation/modes.js';
import { takrawEncodeIdentity, takrawIdentitySchools } from '../simulation/identity.js';
import { RUNTIME } from '../i18n/messages/runtime.js';
import { PresentationFeed } from './presentation-feed.js';
import { MatchEventJournal } from './match-events.js';
import { HighlightController } from './highlight-controller.js';
import { takrawHudModel, HudClock } from './hud-model.js';
import { TrainingRecord, PerfSummary } from './usage-metrics.js';
import { takrawMatchSetup } from './match-setup.js';

/**
 * 경기 세션 하나의 수명주기: 모드·일시정지·실패·세션 세대(run)·권위 런타임의 표시 상태·대기 명령,
 * 관전 시드·반복 지점, 도장깨기 상대, 확인용 시드, 입력 관찰 예약, 시뮬 시간 통계(stats), HUD 시계를 소유한다(DEV-001).
 * 표시 통로(PresentationFeed)·경기 이벤트(MatchEventJournal)·득점 리플레이(HighlightController)도 세션이 만들고 쓴다.
 *
 * 부팅 순서 때문에 두 단계로 준비한다. 생성자는 화면·물리가 없어도 되는 의존만 받고(UI 콜백이 세션 메서드를 바로 가리킬 수 있게),
 * attach()가 부팅 끝에 화면(ui)·게임·뷰·코덱·오디오·입력을 받아 표시 통로와 이벤트 저널을 만든다. 준비 전 경기는 열리지 않는다(canStart).
 *
 * run은 stop()마다 올라가 이전 세션의 비동기 콜백(세션 이벤트·관전 재시작·방 만들기)을 무효로 만든다.
 * 위 계층 상태는 조회 함수로만 읽는다: getClub()·isReady()·isDisposed(). 위로 보내는 명령은 publishClub()·clearStatus()다.
 */
class MatchSession {
    constructor({
        config,
        time,
        metrics,
        net,
        rewards,
        record,
        recordError,
        trackFailure,
        getClub,
        isReady,
        isDisposed,
        publishClub,
        clearStatus,
    }) {
        this.config = config;
        this.metrics = metrics;
        this.net = net;
        this.rewards = rewards;
        this.record = record;
        this.trainingRecord = new TrainingRecord({ metrics });
        this.time = time;
        this.perfSummary = new PerfSummary({ metrics, time });
        this.recordError = recordError;
        this.trackFailure = trackFailure;
        this.getClub = getClub;
        this.isReady = isReady;
        this.isDisposed = isDisposed;
        this.publishClub = publishClub;
        this.clearStatus = clearStatus;

        this.ui = null;
        this.view = null;
        this.audio = null;
        this.input = null;
        this.feed = null;
        this.events = null;

        this.mode = null;
        this.paused = false;
        this.failed = false;
        this.run = 0;
        this.session = null;
        this.latestView = null;
        this.pendingCommands = [];
        this.identitySent = false; // 온라인에서 내 팀 이름·학교를 이 세션에서 이미 알렸는지
        this.watch = {
            seed: TAKRAW_RUNTIME.watch.showcaseSeed,
            repeat: true, // 첫 1점 뒤 같은 시드를 처음부터 다시 연다. 확인용 장면은 끄고 요청한 tick까지 이어서 진행한다.
            point: { tick: null, restarting: false },
        };
        this.campaignSchoolId = null;
        this.debugMatchSeed = null; // 확인용 장면(scene=match)이 고정한 AI 대전 시드
        this.observationPending = false;
        this.releasing = false;
        this.stats = { frames: 0, steps: 0, simulationMs: 0, maxSimulationMs: 0, backlogDrops: 0 };
        this.surface = { team: 0, input: null, replay: null };
        this.authority = new TakrawAuthorityClient({
            onFrame: (latestView, stamp, team) => {
                this.surface.team = team;
                this.latestView = latestView;
                this.feed.capture(latestView, stamp);
            },
            onEvent: (type, value) => this.onAuthority(type, value),
            onError: (error) => this.simulationFailed(error),
        });
        this.hud = new HudClock();
        this.highlight = new HighlightController({
            time,
            showReplay: (reason) => this.ui.showReplay(reason),
            snapCamera: () => this.view.snapCamera(),
            onPlaybackChange: (active) => {
                this.releaseControls();
                this.authority.send('hold', { paused: this.paused, highlight: active });
            },
        });
    }

    /** 부팅 끝: 화면·게임·뷰·코덱·오디오·입력을 받고 표시 통로와 경기 이벤트 저널을 만든다. */
    attach({ ui, view, audio, input }) {
        this.ui = ui;
        this.view = view;
        this.audio = audio;
        this.input = input;
        this.feed = new PresentationFeed({ stepMs: 1000 / this.config.simulation.tickRate });
        this.events = new MatchEventJournal({
            config: this.config,
            time: this.time,
            view,
            ui,
            audio,
            perspective: () => ({ mode: this.mode, team: this.localTeam() }),
        });
    }

    /** 처음 화면도 경기와 같은 GameKit 호스트에서 받은 표시 상태만 그린다. */
    async showIdleCourt() {
        this.resetPresentation();
        await this.authority.readInitialCourt(this.run);
    }

    get watchSeed() {
        return this.watch.seed;
    }

    get lastInput() {
        return this.input?.lastInput;
    }

    get lastContact() {
        return this.events?.lastContact ?? null;
    }

    canStart(nextMode) {
        if (!this.isReady() || this.isDisposed() || this.failed) return false;
        const policy = TAKRAW_MODE_POLICY[nextMode];
        if (!policy) return false;
        return policy.clubTeam ? this.getClub()?.status === 'ready' : true;
    }

    localTeam() {
        return this.surface.team;
    }

    controlsAllowed() {
        const session = this.session;
        return Boolean(
            this.isReady() &&
            session?.ready &&
            !this.paused &&
            !this.highlight.active &&
            !session.failure &&
            (!TAKRAW_MODES[this.mode]?.waitsForPeers || session.players.length === 2),
        );
    }

    clearDeviceState() {
        this.input?.clear();
    }

    releaseControls() {
        if (this.releasing) return;
        this.releasing = true;
        try {
            this.clearDeviceState();
            this.surface.input = null;
            this.authority.send('release');
        } finally {
            this.releasing = false;
        }
    }

    observeSoon() {
        if (!this.mode || this.observationPending || this.isDisposed()) return;
        this.observationPending = true;
        queueMicrotask(() => {
            this.observationPending = false;
            if (this.mode && !this.isDisposed()) this.sendInput();
        });
    }

    sendInput() {
        if (!this.session?.ready || this.session.failure) return;
        const value = this.getInput();
        if (
            value.commands.length ||
            !this.surface.input ||
            value.input.some((byte, index) => byte !== this.surface.input[index])
        ) {
            this.surface.input = value.input.slice();
            this.authority.send('input', value);
        }
    }

    resyncClock() {
        this.authority.send('clock-reset');
    }

    resyncAfterRoster() {
        this.resyncClock();
        this.releaseControls();
    }

    getInput() {
        const commands = this.pendingCommands
            .splice(0)
            .map((code) => ({ payload: Uint8Array.of(code) }));
        const session = this.session;
        if (
            TAKRAW_MODE_POLICY[this.mode]?.announcesTeam &&
            !this.identitySent &&
            session?.ready &&
            session.players.length === 2
        ) {
            // 두 사람이 모이면 내 팀 이름·학교를 한 번 알린다(표시 전용)
            this.identitySent = true;
            this.record.start({ session, mode: this.mode });
            const mine = this.getClub().getView();
            commands.push({
                payload: takrawEncodeIdentity(
                    mine.campaign.home,
                    mine.teamName || RUNTIME.myTeam(),
                ),
            });
        }
        // 명령 순서: [대기 명령..., 팀 알림?, 점프(1), 발차기(2), 발차기 뗌(6, 누른 길이 ms 하위·상위 바이트)]. 바꾸면 네트워크·경기 기록 바이트가 바뀐다.
        // 누른 길이는 버튼 이벤트 시각 차이라 루프 마감·입력 지연과 무관하다(simulation/game.js decode). 누른 시각을 모르면 [6]만 보낸다.
        const { input: bytes, edges } = this.input.sample({
            allowed: this.controlsAllowed(),
            // Online peers each see their own team from behind. Only world-space input crosses the network.
            movement: (right, back) => this.view.screenMovement(right, back, this.localTeam()),
        });
        if (edges.jump) {
            commands.push({ payload: Uint8Array.of(1) });
            this.view.frameMetrics.count('jump', 1);
        }
        if (edges.kick) {
            commands.push({ payload: Uint8Array.of(2) });
            this.view.frameMetrics.count('kick', 1);
        }
        if (edges.kickReleased)
            commands.push({
                payload:
                    edges.kickHoldMs >= 0
                        ? Uint8Array.of(6, edges.kickHoldMs & 255, edges.kickHoldMs >> 8)
                        : Uint8Array.of(6),
            });
        return { input: bytes, commands };
    }

    /** 보간 표시를 처음부터 다시 시작한다(경기 시작·처음 화면 복귀). 득점 연출·응원과 마지막 접촉도 함께 지운다. */
    resetPresentation() {
        this.feed.reset();
        this.view.scoreMotion.reset();
        this.view.resetCheer();
        this.events.forgetContact();
    }

    observeMatchResult() {
        this.rewards.observe({ mode: this.mode, state: this.latestView?.state });
    }

    observeMetricsMatch(state = this.latestView?.state) {
        if (this.isDisposed()) return;
        this.observeUsageMetrics();
        this.record.observe({
            session: this.session,
            state,
            mode: this.mode,
            schoolId: () => this.rewards.schoolId,
            localTeam: () => this.localTeam(),
        });
    }

    /** 연습 과제 통과(TrainingRecord)와 세션당 한 번의 성능 요약(PerfSummary). 값은 이미 있는 뷰·렌더 진단에서 읽는다. */
    observeUsageMetrics() {
        const latestView = this.latestView;
        if (!latestView) return;
        this.trainingRecord.observe(latestView.training);
        this.perfSummary.observe({
            tick: latestView.state.tick,
            mode: this.mode,
            quality: this.view.quality,
            snapshot: () => this.view.renderStats.snapshot(),
        });
    }

    hudModel() {
        return takrawHudModel({
            view: this.latestView,
            mode: this.mode,
            team: this.localTeam(),
            watchSeed: this.watch.seed,
            tick: this.latestView?.state.tick ?? 0,
            matchReward: this.rewards.hudReward(),
            campaignSchoolId: this.rewards.schoolId || null,
            connection: this.net.snapshot.message,
            maxLead: this.config.visual.attackGuide.maxLead,
        });
    }

    /** 다음 프레임에 HUD를 바로 다시 그린다. */
    invalidateHud() {
        this.hud.invalidate();
    }

    /** 재생 장면을 그린다. 그릴 장면이 없으면(끝남·첫 장면 대기) false라 멈춘 실제 경기를 그대로 그린다. */
    renderHighlight(now, frameTimeMs) {
        const replay = this.highlight.frame(frameTimeMs, this.paused);
        if (!replay) return false;
        const latestView = this.latestView;
        this.events?.update(now);
        this.view.render(
            replay.poses,
            { ...latestView, state: { ...latestView.state, ...replay.state } },
            frameTimeMs,
            {
                team: this.localTeam(),
                mode: this.mode,
                replay: { orbit: TAKRAW_RUNTIME.highlight.camera },
            },
        );
        return true;
    }

    /**
     * 한 장면을 그린다(시뮬 루프의 render 단계, 세션이 없으면 그리기 주기가 직접).
     * frameTimeMs는 화면 프레임 시각(RAF timestamp, 확인용 장면은 가상 시계)이다: 보간 자세·리플레이 재생·뷰의 프레임 간격이 읽는다.
     * 표시 이벤트 큐와 HUD 주기는 이벤트가 생긴 시계와 같은 지금 시각을 읽는다.
     */
    render(frameTimeMs = performance.now()) {
        const { view, feed, highlight } = this;
        if (!view || !feed?.ready || !this.latestView) return;
        const now = performance.now();
        if (highlight.active && !highlight.running) highlight.end();
        if (highlight.active && this.renderHighlight(now, frameTimeMs)) {
            this.stats.frames += 1;
            return;
        }
        const latestView = this.latestView;
        feed.capture(latestView, frameTimeMs);
        this.events.confirm(this.session);
        this.events.update(now);
        if (TAKRAW_MODE_POLICY[this.mode]?.announcesTeam)
            view.setSchools(takrawIdentitySchools(latestView.teamSchools));
        view.render(feed.frame(frameTimeMs), latestView, frameTimeMs, {
            team: this.localTeam(),
            mode: this.mode,
            controlsAllowed: this.controlsAllowed(),
        });
        this.stats.frames += 1;
        if (this.hud.due(now, this.mode) && this.mode) this.ui.update(this.hudModel());
    }

    /** 창은 GameKit 표시 슬롯을 읽고 입력을 전달할 뿐, 경기 틱은 진행하지 않는다. */
    frame(frameTimeMs) {
        this.view.beginFrame();
        try {
            this.authority.readFrame();
            this.sendInput();
            this.render(frameTimeMs);
        } catch (error) {
            this.simulationFailed(error);
        } finally {
            this.view.endFrame();
        }
    }

    async pulse(now) {
        this.feed.frame(now);
        await this.authority.request('pulse', { stamp: now });
    }

    freezeRealtime(stamp) {
        return this.authority.request('manual', { stamp });
    }

    stopPump() {
        this.authority.send('stop');
    }

    async stateHash(tick) {
        const result = await this.authority.request('diagnose', { tick });
        return result.hash;
    }

    simulationFailed(error, kind = 'simulation') {
        if (this.failed) return error;
        this.failed = true;
        const value = this.recordError(error, 'simulation', 'fatal');
        this.trackFailure('fault', kind, 'fail');
        this.authority.send('stop');
        this.releaseControls();
        if (TAKRAW_MODE_POLICY[this.mode]?.room) {
            this.net.set({ state: 'error', message: RUNTIME.netStopped() });
        }
        this.ui.showFatal(RUNTIME.runFailed());
        return value;
    }

    /**
     * 세션을 멈춘다: 연결 정리(net.reset) → 조작 해제 → 세대 변경과 권위 세션 종료 → 방 닫기 → 이벤트·리플레이 정리.
     * 방은 세션이 쓰고 있으므로 세션을 닫은 뒤 닫는다.
     */
    stop({ preserveResume = false } = {}) {
        this.net.reset({ preserveResume });
        this.run += 1;
        this.releaseControls();
        this.authority.setGeneration(this.run);
        this.authority.send('stop');
        this.surface.input = null;
        this.surface.replay = null;
        this.session = null;
        this.net.closeRoom();
        this.events?.close();
        this.highlight.stop();
        this.pendingCommands.length = 0;
        this.paused = false;
        this.failed = false;
        this.mode = null;
    }

    onSessionEvent(event, token) {
        if (token !== this.run || this.isDisposed()) return;
        const { events, feed } = this;
        if (event.type === 'rollback') {
            events.beginRollback(event.from);
            feed.invalidate('rollback');
        } else if (event.type === 'reconciled') {
            events.endRollback();
            feed.invalidate('rollback');
        } else if (event.type === 'membership-committed' || event.type === 'recovered') {
            events.replace();
            feed.invalidate('reset');
            if (event.type === 'membership-committed') this.record.membershipCommitted();
        }
        if (
            [
                'membership-committed',
                'peer-disconnected',
                'recovered',
                'fatal',
                'desync-unrecoverable',
            ].includes(event.type)
        ) {
            this.net.event(`session:${event.type}`, event.reason || `tick=${event.tick ?? '?'}`);
        }
        // fatal은 단계가 던진 원래 예외를 곧바로 다시 던지므로 그 예외가 onError로 올라온다. 여기서 감싸 먼저 실패 처리하면 원래 예외가 버려진다.
        // desync-unrecoverable은 던져진 예외가 없어 세션이 알려 준 사실로 직접 만든 오류다.
        if (event.type === 'desync-unrecoverable')
            this.simulationFailed(new Error(event.reason || event.type), 'desync');
    }

    /** 신뢰 레인: 상태와 리플레이 입력을 슬롯에 싣지 않아 그리기가 늦어도 처리한다. */
    onAuthority(type, value) {
        if (type === 'session') {
            const first = !this.session;
            if (first) {
                this.session = {
                    room: this.net.room,
                    exportReplay: () => this.surface.replay,
                    getStateHash: (tick) => this.stateHash(tick),
                };
            }
            Object.assign(this.session, value);
            if (first) {
                if (TAKRAW_MODE_POLICY[this.mode]?.room) this.net.sessionOpened(this.session);
                else this.record.start({ session: this.session, mode: this.mode });
            }
            this.sendInput();
        } else if (type === 'session-event') this.onSessionEvent(value, this.run);
        else if (type === 'step') {
            const { frame, view } = value;
            this.events.emit(frame, view);
            this.highlight.record(frame, view);
            if (frame.resimulating) this.view.frameMetrics.count('resim', 1);
            else {
                this.view.frameMetrics.count('ticks', 1);
                const touches = view.events.filter((event) => event.type === 'touch').length;
                if (touches) this.view.frameMetrics.count('touch', touches);
            }
        } else if (type === 'replay-anchor') this.highlight.anchor(value);
        else if (type === 'replay-reset') this.highlight.reset();
        else if (type === 'match-finished') {
            this.surface.replay = value.replay;
            this.observeMetricsMatch(value.state);
        } else if (type === 'advance') {
            this.authority.readFrame();
            Object.assign(this.stats, value);
            this.events.confirm(this.session);
            this.observeMatchResult();
            if (this.latestView?.state.phase !== 'finished') this.surface.replay = null;
            if (this.latestView?.state.phase !== 'finished' || this.surface.replay)
                this.observeMetricsMatch();
            this.observeWatchLoop(this.run);
            this.highlight.tryBegin(this.mode);
        } else if (type === 'checkpoint') {
            this.net.event(
                value.identical ? 'checkpoint-verified' : 'checkpoint-mismatch',
                `physics=${value.identical ? 'equal' : 'unverified'} bytes=${value.before}/${value.after}`,
            );
        } else if (type === 'error') {
            const error = new Error(value.message);
            error.name = value.name;
            error.stack = value.stack;
            this.simulationFailed(error);
        }
    }

    open(nextMode, capability, token, manual = false) {
        const { view } = this;
        this.mode = nextMode;
        const policy = TAKRAW_MODE_POLICY[nextMode];
        const recorded = this.record.begin(nextMode);
        this.trainingRecord.reset();
        this.watch.point = { tick: null, restarting: false };
        const setup = takrawMatchSetup({
            mode: nextMode,
            home: () => this.getClub().getView().campaign.home,
            homeTeam: () => this.getClub().matchTeam(),
            campaignSchoolId: this.campaignSchoolId,
            watchSeed: this.watch.seed,
            roomCode: capability?.room,
            debugSeed: this.debugMatchSeed,
            randomSeed: () => crypto.getRandomValues(new Uint32Array(1))[0],
        });
        view.setSchools(setup.schools);
        this.paused = false;
        this.audio?.setBackground(TAKRAW_RUNTIME.bgm.levelRampMs);
        if (policy.rewards) this.rewards.begin({ schoolId: this.campaignSchoolId });
        else this.rewards.clear();
        this.resetPresentation();
        this.events.replace();
        this.identitySent = false;
        this.authority.open(token, { mode: nextMode, setup, recorded, manual }, capability);
        this.clearStatus();
        if (!policy.room) {
            this.ui.showGame(nextMode);
            this.ui.canvas.focus({ preventScroll: true });
            this.net.set({ state: 'idle', code: '', message: '', count: 0 });
        }
        this.hud.invalidate();
        this.audio.unlock();
    }

    /** 관전은 그 시드의 첫 1점만 반복한다. 득점 뒤 loopHoldMs가 지나면 같은 시드를 처음부터 다시 연다(루프 콜백 안에서 세션을 부수지 않도록 한 박자 늦춘다). */
    observeWatchLoop(token) {
        const point = this.watch.point;
        if (
            !TAKRAW_MODE_POLICY[this.mode]?.loopsFirstPoint ||
            !this.watch.repeat ||
            point.restarting
        )
            return;
        if (!this.latestView) return;
        const { score, tick } = this.latestView.state;
        if (score[0] + score[1] < 1) return;
        point.tick ??= tick;
        if (
            tick - point.tick <
            (TAKRAW_RUNTIME.watch.loopHoldMs / 1000) * this.config.simulation.tickRate
        )
            return;
        point.restarting = true;
        setTimeout(() => {
            // 일시정지(쇼케이스 숨김 포함) 중에는 다시 열지 않는다. open이 paused를 풀어 숨긴 채
            // 시뮬이 돌아 버린다. restarting을 되돌리면 재개 뒤 첫 advance에서 다시 예약된다.
            point.restarting = false;
            if (
                token === this.run &&
                !this.paused &&
                TAKRAW_MODE_POLICY[this.mode]?.loopsFirstPoint
            )
                this.startWatch(this.watch.seed);
        }, 0);
    }

    /**
     * 시드 하나가 AI 대 AI 경기 하나다. 팀·성향은 기본값이라 저장소를 읽거나 쓰지 않는다.
     * repeat가 false면 첫 1점 뒤에 다시 열지 않고 경기를 이어 간다(확인용 장면: 요청한 tick의 상태를 그대로 보고한다).
     */
    startWatch(seed, { repeat = true, manual = false } = {}) {
        const value = Number(seed);
        if (
            !Number.isInteger(value) ||
            value < 0 ||
            value > TAKRAW_RUNTIME.watch.maxSeed ||
            !this.isReady()
        )
            return false;
        this.watch.seed = value;
        this.watch.repeat = repeat;
        this.startLocal('watch', { manual });
        return true;
    }

    startLocal(nextMode, { manual = false } = {}) {
        if (!this.canStart(nextMode)) {
            this.publishClub();
            return;
        }
        this.audio.unlock();
        this.observeMatchResult();
        this.stop();
        try {
            this.open(nextMode, null, this.run, manual);
        } catch (error) {
            this.simulationFailed(error);
        }
    }

    /** 메뉴에서 고른 경기는 도장깨기 상대를 비운다. */
    clearCampaign() {
        this.campaignSchoolId = null;
    }

    /** 도장깨기 한 판(상대 학교 schoolId). 확인은 호출자가 한다. */
    startCampaign(schoolId) {
        this.campaignSchoolId = schoolId;
        this.startLocal('match');
    }

    /** 확인용 장면: 시드를 고정한 AI 대전. every면 모든 득점을 리플레이한다(판정 기준만 낮추고 재생 방식은 그대로다). */
    openDebugMatch(seed, every) {
        this.debugMatchSeed = seed;
        if (every) this.highlight.replayEveryScore();
        this.startLocal('match');
        return this.mode === 'match';
    }

    async connect(action, code, resuming = false) {
        const net = this.net;
        if (!this.isReady() || this.isDisposed()) return;
        if (action === 'close') {
            this.quit();
            return;
        }
        if (action === 'resume') {
            const saved = net.savedRoom();
            if (saved) return this.connect(saved.role, saved.room, true);
            net.set({ state: 'error', canResume: false, message: RUNTIME.netNoResume() });
            return;
        }
        if (action !== 'host' && action !== 'join') return;
        this.metrics.track('online', resuming ? 'resume' : action, 'click');
        const roomCode = String(
            code ||
                (action === 'host'
                    ? String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0')
                    : ''),
        ).trim();
        if (action === 'join' && !/^\d{4}$/.test(roomCode)) {
            net.set({ state: 'error', message: RUNTIME.netEnterCode(), count: 0 });
            return;
        }
        if (!net.preflight()) return;
        this.audio.unlock();
        this.stop({ preserveResume: resuming });
        const token = this.run;
        let capability;
        try {
            capability = await net.openRoom({ action, roomCode, resuming });
            if (!capability) return;
            this.open('online', capability, token);
        } catch (error) {
            capability?.close();
            if (token !== this.run || this.isDisposed()) return;
            net.failConnect(error, action, () => this.stop({ preserveResume: true }));
        }
    }

    /** 훈련 명령(과제·속도) 하나를 다음 입력에 싣는다. 조작할 수 없을 때는 무시한다. */
    trainingCommand(command) {
        if (!TAKRAW_MODES[this.mode]?.drill || !this.controlsAllowed()) return;
        this.releaseControls();
        this.pendingCommands.push(command);
        this.observeSoon();
        this.ui.canvas.focus({ preventScroll: true });
    }

    restart() {
        const mode = this.mode;
        if (!mode) return;
        this.metrics.track('match', mode, 'restart');
        const restart = TAKRAW_MODE_POLICY[mode].restart;
        if (restart === 'command') {
            this.releaseControls();
            this.pendingCommands.push(4);
            this.observeSoon();
            this.ui.canvas.focus({ preventScroll: true });
            return;
        }
        if (restart === 'hostCommand') {
            const session = this.session;
            if (!session?.ready || session.players.length !== 2) return;
            if (this.localTeam() !== 0) return;
            this.pendingCommands.push(4);
            this.observeSoon();
        } else this.startLocal(mode);
    }

    quit() {
        if (!this.isReady() || this.isDisposed()) return;
        if (this.mode) this.metrics.track('match', this.mode, 'quit');
        this.observeMatchResult();
        this.stop();
        this.audio?.setBackground(TAKRAW_RUNTIME.bgm.levelRampMs);
        this.rewards.clear();
        this.campaignSchoolId = null;
        this.resetPresentation();
        const run = this.run;
        void this.authority.readInitialCourt(run).catch((error) => {
            if (run === this.run && !this.isDisposed()) this.simulationFailed(error);
        });
        this.clearStatus();
        this.ui.showHome();
        this.publishClub();
        this.net.set({
            state: 'idle',
            code: '',
            message: '',
            count: 0,
            phase: RUNTIME.phaseIdle(),
            hint: '',
            canResume: false,
        });
    }

    setPaused(value) {
        this.paused = Boolean(value);
        this.releaseControls();
        this.authority.send('hold', { paused: this.paused, highlight: this.highlight.active });
        this.audio?.setBackground(TAKRAW_RUNTIME.bgm.levelRampMs);
    }

    /** 득점 리플레이를 보여 주는 중인지(화면을 누르면 건너뛴다). */
    get replayActive() {
        return this.highlight.active;
    }

    skipReplay() {
        this.highlight.end();
    }

    replayState() {
        return this.highlight.replayState();
    }

    /** diagnostics().simulation: 부팅 이후 누적 시뮬 시간 통계. */
    simulationDiagnostics() {
        const stats = this.stats;
        return { ...stats, averageMs: stats.steps ? stats.simulationMs / stats.steps : 0 };
    }

    highlightDiagnostics() {
        return this.highlight.diagnostics();
    }

    /** stop() 뒤에 부른다. 리플레이 worker를 닫고 이벤트 저널·표시 통로를 놓는다. */
    dispose() {
        void this.authority.close();
        this.highlight.dispose();
        this.events?.dispose();
        this.feed?.dispose();
    }
}

export { MatchSession };
