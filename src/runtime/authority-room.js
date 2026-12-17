import { createSimulationPacketTransport } from '@bloom-gamekit/simulation-host';

/** RoomSession에만 제공하는 메쉬 방. 실제 브라우저 RTC 채널은 창에서 연결된다. */
class TakrawAuthorityRoom {
    constructor(metadata, send) {
        this.send = send;
        this.transports = new Map();
        this.links = new Map();
        this.listeners = new Set();
        this.pendingMesh = new Map();
        this.serial = 0;
        this.closed = false;
        this.apply(metadata);
    }

    apply({ localPlayerId, sessionId, coordinatorId, epoch, players, resumed }) {
        this.localPlayerId = localPlayerId;
        this.sessionId = sessionId;
        this.coordinatorId = coordinatorId;
        this.epoch = epoch;
        this.players = players;
        this.resumed = resumed;
    }

    subscribe(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    notify(event) {
        for (const listener of this.listeners) listener(event);
    }

    connectMesh(players) {
        return new Promise((resolve, reject) => {
            const id = ++this.serial;
            this.pendingMesh.set(id, { resolve, reject });
            this.send({ type: 'mesh', id, players });
        });
    }

    setRoster(next) {
        this.epoch = next.epoch;
        this.coordinatorId = next.coordinatorId;
        this.players = next.players;
        this.send({ type: 'roster', next });
    }

    disconnect(peerId) {
        this.send({ type: 'disconnect', peerId });
    }

    receive(value) {
        if (this.closed) return;
        const { type, id, peerId, reason } = value;
        if (type === 'linked') {
            this.links.get(peerId)?.transport.close();
            const transport = createSimulationPacketTransport({
                id,
                post: (packet) => this.send({ type: 'packet', peerId, packet }),
            });
            this.links.set(peerId, { id, transport });
            this.transports.set(peerId, transport);
            this.notify({ type: 'peer-connected', peerId, transport });
        } else if (type === 'unlinked') {
            const link = this.links.get(peerId);
            if (link?.id !== id) return;
            this.links.delete(peerId);
            this.transports.delete(peerId);
            link.transport.close();
            this.notify({ type: 'peer-disconnected', peerId, reason });
        } else if (type === 'packet') {
            this.links.get(peerId)?.transport.receive(value.packet);
        } else if (type === 'failed') {
            this.notify({ type: 'room-failed', reason });
        } else if (type === 'mesh-result') {
            const pending = this.pendingMesh.get(id);
            if (!pending) return;
            this.pendingMesh.delete(id);
            if (reason) pending.reject(new Error(reason));
            else pending.resolve();
        }
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        this.send({ type: 'close' });
        for (const { transport } of this.links.values()) transport.close();
        this.links.clear();
        this.transports.clear();
        this.listeners.clear();
        for (const { reject } of this.pendingMesh.values()) reject(new Error('Takraw room closed'));
        this.pendingMesh.clear();
    }
}

export { TakrawAuthorityRoom };
