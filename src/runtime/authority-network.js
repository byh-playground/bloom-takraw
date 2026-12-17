import { bindSimulationPacketTransport } from '../vendor/simulation-assets.js';

/** RTC I/O만 창에서 실행한다. 방의 동기화·확정·복구 상태는 워커의 RoomSession에만 있다. */
class TakrawAuthorityNetwork {
    constructor(room, send) {
        this.room = room;
        this.send = send;
        this.links = new Map();
        this.serial = 0;
        this.closed = false;
    }

    start() {
        this.unsubscribe = this.room.subscribe((event) => {
            const { type, peerId, transport, reason } = event;
            if (type === 'peer-connected') this.bind(peerId, transport);
            else if (type === 'peer-disconnected') this.unbind(peerId, reason);
            else if (type === 'room-failed' || type === 'room-closed')
                this.send({ type: 'failed', reason });
        });
        for (const [peerId, transport] of this.room.transports) this.bind(peerId, transport);
    }

    metadata() {
        const { localPlayerId, sessionId, coordinatorId, epoch, players, resumed } = this.room;
        return { localPlayerId, sessionId, coordinatorId, epoch, players, resumed };
    }

    bind(peerId, transport) {
        if (this.closed) return;
        if (this.links.get(peerId)?.transport === transport) return;
        this.unbind(peerId, 'replaced');
        const id = `${peerId}:${++this.serial}`;
        // 링크 생성이 첫 패킷보다 먼저 같은 메시지 레인에 들어가야 한다.
        this.send({ type: 'linked', id, peerId });
        const bridge = bindSimulationPacketTransport({
            id,
            transport,
            post: (packet) => this.send({ type: 'packet', peerId, packet }),
            onError: (error) => this.disconnectLink(peerId, id, error.message),
        });
        this.links.set(peerId, { id, transport, bridge });
    }

    disconnectLink(peerId, id, reason) {
        if (this.links.get(peerId)?.id !== id) return;
        // 단일 RTC 링크의 오류는 방 전체가 아니라 해당 연결만 교체한다.
        this.unbind(peerId, reason);
        this.room.disconnect(peerId);
    }

    unbind(peerId, reason) {
        const link = this.links.get(peerId);
        if (!link) return;
        this.links.delete(peerId);
        link.bridge.close();
        this.send({ type: 'unlinked', id: link.id, peerId, reason });
    }

    receive(value) {
        if (this.closed) return;
        const { type, peerId, id } = value;
        if (type === 'packet') this.links.get(peerId)?.bridge.receive(value.packet);
        else if (type === 'roster') this.room.setRoster(value.next);
        else if (type === 'disconnect') this.room.disconnect(peerId);
        else if (type === 'mesh')
            void this.room.connectMesh(value.players).then(
                () => this.send({ type: 'mesh-result', id }),
                (error) => this.send({ type: 'mesh-result', id, reason: error.message }),
            );
        else if (type === 'close') this.close();
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        this.unsubscribe?.();
        for (const { bridge } of this.links.values()) bridge.close();
        this.links.clear();
        this.room.close();
    }
}

export { TakrawAuthorityNetwork };
