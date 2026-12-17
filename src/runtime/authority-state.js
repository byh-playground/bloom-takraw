/** 새 프레임이 오지 않아도 참가/복구 UI에 필요한 세션 메타데이터. */
class TakrawAuthorityState {
    static session(session) {
        if (!session) return null;
        return {
            sessionId: session.sessionId,
            localPlayerId: session.localPlayerId,
            coordinatorId: session.coordinatorId,
            epoch: session.epoch,
            players: session.players,
            ready: session.ready,
            status: session.status,
            confirmedTick: session.confirmedTick,
            tick: session.tick,
            resimulating: session.resimulating,
            failure: session.failure ?? null,
            metrics: session.metrics,
        };
    }

    static events(view) {
        const { state, events } = view;
        return {
            events,
            state: {
                touches: state.touches,
                play: state.play,
                ballSpeed: state.ballSpeed,
                sets: state.sets,
                score: state.score,
                serving: state.serving,
                phase: state.phase,
            },
        };
    }
}

export { TakrawAuthorityState };
