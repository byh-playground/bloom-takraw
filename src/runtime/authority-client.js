import { createSimulationHost, runtimeModuleUrl, workerUrl } from '../vendor/simulation-assets.js';
import { TakrawAuthorityFrame, TAKRAW_FRAME_BYTES } from './authority-frame.js';
import { TakrawAuthorityNetwork } from './authority-network.js';

/** 창에는 표시 표본·확정 이벤트와 브라우저에만 있는 전송 기능만 있다. */
class TakrawAuthorityClient {
    constructor({ onFrame, onEvent, onError }) {
        this.onFrame = onFrame;
        this.onEvent = onEvent;
        this.onError = onError;
        this.frame = new TakrawAuthorityFrame();
        this.serial = 0;
        this.pending = new Map();
        this.generation = 0;
    }

    async start() {
        this.host = await createSimulationHost({
            runtimeModuleUrl,
            workerUrl,
            frameBytes: TAKRAW_FRAME_BYTES,
            startupTimeoutMs: 12000,
            onEvent: (event) => this.receive(event),
            onError: this.onError,
        });
    }

    send(type, value = undefined, generation = this.generation) {
        return this.host?.send({ generation, type, value }) ?? false;
    }

    open(generation, payload, room = null) {
        this.setGeneration(generation);
        this.room = room
            ? new TakrawAuthorityNetwork(room, (event) => this.send('network', event, generation))
            : null;
        this.send('open', { ...payload, room: this.room?.metadata() });
        this.room?.start();
    }

    setGeneration(generation) {
        this.room?.close();
        this.room = null;
        this.generation = generation;
        for (const { reject, timer } of this.pending.values()) {
            clearTimeout(timer);
            reject(new Error('Takraw match closed'));
        }
        this.pending.clear();
    }

    async readInitialCourt(generation) {
        this.setGeneration(generation);
        await this.request('idle');
    }

    readFrame() {
        this.host?.readFrame((slot) => {
            const frame = this.frame.read(slot);
            if (frame.generation === this.generation)
                this.onFrame(
                    frame.view,
                    frame.manual ? frame.stamp : frame.stamp - performance.timeOrigin,
                    frame.team,
                );
        });
    }

    request(type, value = {}) {
        const id = ++this.serial;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`Takraw simulation ${type} timeout`));
            }, 5000);
            this.pending.set(id, { resolve, reject, timer });
            if (!this.send(type, { ...value, id })) {
                clearTimeout(timer);
                this.pending.delete(id);
                reject(new Error(`Takraw simulation ${type} unavailable`));
            }
        });
    }

    receive({ generation, type, value }) {
        if (generation !== this.generation) return;
        if (type === 'network') this.room?.receive(value);
        else if (type === 'ack' || type === 'diagnose') {
            this.readFrame();
            const id = type === 'ack' ? value : value.id;
            const pending = this.pending.get(id);
            if (!pending) return;
            clearTimeout(pending.timer);
            this.pending.delete(id);
            pending.resolve(type === 'ack' ? undefined : value);
        } else this.onEvent(type, value);
    }

    async close() {
        this.setGeneration(this.generation + 1);
        await this.host?.close();
    }

    get mode() {
        return this.host?.mode ?? 'starting';
    }
}

export { TakrawAuthorityClient };
