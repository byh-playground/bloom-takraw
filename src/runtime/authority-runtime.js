import RAPIER from 'rapier';
import * as deterministic from '@bloom-gamekit/deterministic';
import { createRoomSession } from '@bloom-gamekit/rollback';
import { createLoop, createDeadlineScheduler } from '@bloom-gamekit/simloop';
import { TAKRAW_CONFIG, TAKRAW_VERSION } from '../config/game.js';
import { TAKRAW_MODE_POLICY, TAKRAW_RUNTIME } from '../config/runtime.js';
import { TakrawGame } from '../simulation/game.js';
import { TAKRAW_MODES } from '../simulation/modes.js';
import { TakrawAuthorityFrame } from './authority-frame.js';
import { TakrawAuthorityRoom } from './authority-room.js';
import { TakrawAuthorityState } from './authority-state.js';
import { takrawSessionProfile } from './authority-profile.js';

await RAPIER.init();

/** 싱글과 멀티 모두 같은 물리·경기 규칙을 사용한다. 시계·입력 확정 방식만 다르다. */
class TakrawAuthority {
    constructor(io) {
        this.io = io;
        this.frame = new TakrawAuthorityFrame();
        this.codec = deterministic.createValueCodec();
        this.time = deterministic.tickTime({ tickRate: TAKRAW_CONFIG.simulation.tickRate });
        this.game = new TakrawGame({
            RAPIER,
            config: TAKRAW_CONFIG,
            deterministic,
            time: this.time,
        });
        this.mode = null;
        this.recorded = false;
        this.finishSent = false;
        this.generation = 0;
        this.stats = { steps: 0, simulationMs: 0, maxSimulationMs: 0, backlogDrops: 0 };
        this.inputBytes = new Uint8Array(TAKRAW_CONFIG.input.size);
        this.commands = [];
        this.replayNeedsAnchor = false;
        this.paused = false;
        this.highlight = false;
        this.manual = false;
    }

    emit(type, value = undefined) {
        this.io.emit({ generation: this.generation, type, value });
    }

    publish(stamp = performance.now()) {
        this.io.publish((slot) => {
            const view = this.game.getView();
            delete view.events;
            this.frame.write(slot, {
                generation: this.generation,
                stamp: this.manual ? stamp : performance.timeOrigin + stamp,
                manual: this.manual,
                team: this.game.teamById?.[this.session?.localPlayerId] ?? 0,
                view,
            });
        });
    }

    publishSession() {
        this.emit('session', TakrawAuthorityState.session(this.session));
    }

    idle() {
        this.stopMatch();
        this.game.setTeams(null, null);
        this.game.setTemperaments();
        this.game.reset('match');
        this.publish();
    }

    open({ mode, setup, room: metadata, recorded, manual = false }) {
        this.stopMatch();
        const online = TAKRAW_MODE_POLICY[mode].room;
        if (online && !metadata) throw new Error('Takraw online room authority capability missing');
        this.mode = mode;
        this.recorded = recorded;
        this.manual = manual;
        this.finishSent = false;
        const room = metadata
            ? new TakrawAuthorityRoom(metadata, (event) => this.emit('network', event))
            : null;
        this.room = room;
        const settings = TAKRAW_RUNTIME.clock;
        this.game.setTeams(setup.home, setup.away);
        this.game.setTemperaments(setup.temperaments);
        this.game.reset(mode, undefined, setup.seed);

        const profile = takrawSessionProfile({ online, time: this.time });
        this.replayNeedsAnchor = Boolean(TAKRAW_MODE_POLICY[mode].replay);
        const session = createRoomSession({
            mode: online ? 'online' : 'local',
            ...(online ? { room } : { localPlayerId: 'local', localFastPath: true }),
            simulationVersion: TAKRAW_VERSION,
            seed: TAKRAW_RUNTIME.network.sessionSeed,
            inputSize: TAKRAW_CONFIG.input.size,
            adapter: this.adapter(online),
            profile,
            recordReplay: recorded,
            membership: {
                maxPlayers: 2,
                transitionTimeoutMs: TAKRAW_RUNTIME.network.transitionTimeout,
                reconnectGraceMs: TAKRAW_RUNTIME.network.reconnectGrace,
                maxCatchupSteps: profile.maxCatchupSteps,
            },
            onEvent: (event) => this.onSessionEvent(event),
        });
        this.session = session;
        const waiting = () =>
            !session.ready || (TAKRAW_MODES[mode].waitsForPeers && session.players.length < 2);
        const holds = () =>
            TAKRAW_MODE_POLICY[mode].holdsSimulation && (this.paused || this.highlight);
        let deferredTick = false;
        let nextWaitingReport = 0;
        this.loop = createLoop({
            session,
            rates: { baseHz: settings.baseHz, inputHz: settings.inputHz },
            getInput: () => ({ input: this.inputBytes, commands: this.commands.splice(0) }),
            canObserveInput: () => session.ready && !session.failure,
            canAdvance: () => !waiting() && !holds() && !session.failure,
            onAdvance: (result, _submission, tickTime) => {
                deferredTick = result.status !== 'advanced';
                if (deferredTick) return;
                this.publish(tickTime);
                this.publishSession();
                if (this.game.state.phase !== 'finished') this.finishSent = false;
                if (
                    this.recorded &&
                    !this.finishSent &&
                    this.game.state.phase === 'finished' &&
                    !session.resimulating &&
                    session.confirmedTick + 1 >= this.game.state.tick
                ) {
                    this.finishSent = true;
                    this.emit('match-finished', {
                        state: this.game.state,
                        replay: session.exportReplay(),
                    });
                }
                this.emit('advance', this.stats);
            },
            onError: (error) => this.fail(error),
            onBacklogDrop: () => {
                this.stats.backlogDrops += 1;
            },
        });
        let inputDeadline = performance.now();
        const waitingToAdvance = () => waiting() || deferredTick || session.failure;
        this.pump = createDeadlineScheduler({
            // 확정 입력을 기다릴 땐 남은 누적 시간이 즉시 마감으로 보인다. 같은 틱을
            // 반복 폴링하지 않고 기존 입력 마감에 재시도해 전송 처리를 위한 시간을 보장한다.
            getDeadlineMs: () =>
                waitingToAdvance()
                    ? inputDeadline
                    : Math.min(inputDeadline, this.loop.nextDeadlineMs ?? inputDeadline),
            pulse: (now) => {
                if (now >= inputDeadline) {
                    inputDeadline = now + 1000 / settings.inputHz;
                    this.loop.pollInput(now);
                }
                this.loop.pulse(now, { render: false, input: false });
                if (waitingToAdvance() && this.session && now >= nextWaitingReport) {
                    this.publishSession();
                    nextWaitingReport = now + TAKRAW_RUNTIME.hud.interval;
                }
            },
        });
        this.publish(this.manual ? 10_000_000 : performance.now());
        this.publishSession();
        if (this.manual) return;
        const now = performance.now();
        this.loop.observeInput(now);
        this.loop.pulse(now, { render: false, input: false });
        this.pump.start();
    }

    resetReplay() {
        this.replayNeedsAnchor = Boolean(TAKRAW_MODE_POLICY[this.mode]?.replay);
        this.emit('replay-reset');
    }

    adapter(online) {
        const { game, codec } = this;
        let firstCheckpoint = true;
        return {
            saveInto: (out) => codec.encodeInto(game.save(), out),
            load: (bytes) => {
                const data = codec.decode(bytes);
                if (!game.validate(data)) throw new Error('Invalid Takraw snapshot');
                game.load(data);
                this.resetReplay();
                if (!online || !firstCheckpoint) return;
                firstCheckpoint = false;
                const encoded = codec.encode(game.save());
                const identical =
                    bytes.length === encoded.length &&
                    bytes.every((byte, index) => byte === encoded[index]);
                this.emit('checkpoint', { identical, before: bytes.length, after: encoded.length });
            },
            validateSnapshot(bytes) {
                try {
                    return game.validate(codec.decode(bytes));
                } catch {
                    return false;
                }
            },
            applyMembership: (change) => {
                game.applyMembership(change);
                this.resetReplay();
            },
            step: (context) => {
                const start = performance.now();
                if (this.replayNeedsAnchor) {
                    // 화면이 리플레이를 재생할 수 있는지와 별개로 양쪽 물리의 재생 시작점은 같다.
                    this.replayNeedsAnchor = false;
                    const bytes = codec.encode(game.save()).slice();
                    game.load(codec.decode(bytes));
                    this.emit('replay-anchor', bytes);
                }
                game.step(context);
                const elapsed = performance.now() - start;
                this.stats.steps += 1;
                this.stats.simulationMs += elapsed;
                this.stats.maxSimulationMs = Math.max(this.stats.maxSimulationMs, elapsed);
                if (game.events.length || TAKRAW_MODE_POLICY[this.mode].replay)
                    this.emit('step', {
                        frame: {
                            tick: context.tick,
                            tickRate: context.tickRate,
                            recovering: context.recovering,
                            replaying: context.replaying,
                            resimulating: context.resimulating,
                            ...(TAKRAW_MODE_POLICY[this.mode].replay
                                ? { inputs: context.inputs }
                                : {}),
                        },
                        view: TakrawAuthorityState.events(game),
                    });
            },
        };
    }

    onSessionEvent(event) {
        this.emit('session-event', event);
        if (
            event.type === 'reconciled' ||
            event.type === 'membership-committed' ||
            event.type === 'recovered'
        ) {
            this.publish();
            this.publishSession();
        }
        if (event.type === 'membership-committed' || event.type === 'recovered') {
            this.loop?.resetTiming();
            this.pump?.rebase();
        }
    }

    command({ generation, type, value }) {
        if (type === 'open' || type === 'idle' || type === 'stop') {
            if (generation < this.generation) return;
            this.stopMatch();
            this.generation = generation;
            this.io.emitFrameBoundary({ generation, type: 'scene' });
            if (type === 'open') this.open(value);
            else if (type === 'idle') {
                this.idle();
                if (value?.id) this.emit('ack', value.id);
            } else this.stopMatch();
            return;
        }
        if (generation !== this.generation || !this.session) return;
        if (type === 'network') this.room?.receive(value);
        else if (type === 'input') {
            this.inputBytes.set(value.input);
            this.commands.push(...value.commands);
            this.loop.observeInput(performance.now());
            this.pump.wake();
        } else if (type === 'release') {
            this.inputBytes.fill(0);
            this.commands.length = 0;
            this.loop.releaseInput();
        } else if (type === 'clock-reset') {
            this.rebaseClock();
            this.pump.rebase();
            this.pump.wake();
        } else if (type === 'hold') {
            this.paused = value.paused;
            this.highlight = value.highlight;
            if (TAKRAW_MODE_POLICY[this.mode].holdsSimulation) {
                this.rebaseClock();
                if (this.manual || this.paused || this.highlight) this.pump.stop();
                else {
                    this.pump.start();
                    this.pump.wake();
                }
            }
        } else if (type === 'manual') {
            this.manual = true;
            this.pump.stop();
            this.loop.resetTiming();
            this.publish(value.stamp);
            this.emit('ack', value.id);
        } else if (type === 'pulse') {
            if (!this.manual) throw new Error('Takraw debug clock must be manual');
            this.loop.pulse(value.stamp, { render: false, input: false });
            this.emit('ack', value.id);
        } else if (type === 'export-replay') {
            this.emit('diagnose', { id: value.id, replay: this.session.exportReplay() });
        } else if (type === 'diagnose') {
            this.emit('diagnose', {
                id: value.id,
                hash:
                    value.tick === undefined
                        ? deterministic.hashBytes(this.codec.encode(this.game.save()))
                        : this.session.getStateHash(value.tick),
                stats: this.stats,
            });
        }
    }

    rebaseClock() {
        this.loop.resetTiming();
        this.loop.pulse(performance.now(), { render: false, input: false });
    }

    fail(error) {
        this.pump?.stop();
        this.loop?.stop();
        this.emit('error', { name: error.name, message: error.message, stack: error.stack });
    }

    stopMatch() {
        this.pump?.stop();
        this.loop?.stop();
        this.session?.close();
        this.pump = null;
        this.loop = null;
        this.session = null;
        this.room?.close();
        this.room = null;
        this.paused = false;
        this.highlight = false;
        this.manual = false;
        this.inputBytes.fill(0);
        this.commands.length = 0;
    }

    close() {
        this.stopMatch();
        this.game.physics.dispose();
    }
}

function createSimulationRuntime(io) {
    const authority = new TakrawAuthority(io);
    return {
        command: (value) => authority.command(value),
        close: () => authority.close(),
    };
}

export { createSimulationRuntime };
