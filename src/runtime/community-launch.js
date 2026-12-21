import { RUNTIME } from '../i18n/messages/runtime.js';

// 건물과 독립 실행 모두 기존 MatchSession을 사용한다. 두 사람의 신호와 신원만 대기방 전용이다.
export class CommunityLaunch {
    constructor(connection) {
        this.connection = connection;
        this.duel = connection.party ? connection.duel() : null;
        this.started = false;
        this.returning = false;
    }

    async start({ match, ui, runtime, rewards, club }) {
        const { connection, duel } = this;
        if (connection.signal.aborted) return runtime.dispose();
        connection.onDeactivate(async () => {
            clearTimeout(this.timeout);
            match.observeMatchResult();
            try {
                await rewards.finishSaving();
                await club.finishSaving();
            } finally {
                runtime.dispose();
            }
        });
        if (duel) {
            this.timeout = setTimeout(() => this.leave(), 35_000);
            await match.connect(duel.role, duel.room);
            return;
        }
        if (connection.action === 'campaign') ui.navigate('campaign');
        else if (connection.action === 'online') {
            ui.callbacks.onStart('online');
            ui.navigate('network');
        } else {
            const mode = connection.action === 'training' ? 'training' : 'match';
            if (!match.canStart(mode)) return connection.fail(RUNTIME.bootFailed());
            ui.start(mode);
        }
        this.connected();
    }

    connected() {
        if (this.started || this.returning) return;
        clearTimeout(this.timeout);
        this.started = true;
        this.connection.ready();
    }

    network(snapshot) {
        if (!this.duel) return;
        if (snapshot.state === 'error' || (this.started && snapshot.state === 'listening'))
            this.leave();
    }

    screen(screen) {
        if (this.started && screen === 'main') this.leave();
    }

    leave() {
        if (this.returning) return;
        this.returning = true;
        clearTimeout(this.timeout);
        // 현재 세션 통지와 화면 전환이 완료된 뒤 자원을 해제한다.
        queueMicrotask(() => void this.connection.requestReturn());
    }
}
