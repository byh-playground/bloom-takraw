import { profiles } from '@bloom-gamekit/rollback';
import { TAKRAW_RUNTIME } from '../config/runtime.js';

/**
 * 롤백 세션 프로필. 온라인은 롤백, 혼자 하는 경기는 지연 없는 락스텝이다.
 * gamekit 롤백 프로필은 틱 개수를 받으므로, ms로 적은 설정(config/runtime.js network·clock)을 여기서 한 번 올림해 넘긴다.
 */
function takrawSessionProfile({ online, time }) {
    const tickRate = time.tickRate;
    const { network, clock } = TAKRAW_RUNTIME;
    const ticks = (ms, minimum = 0) => Math.max(minimum, time.ceilTicks(ms));
    const maxCatchupSteps = ticks(clock.maxCatchupMs, 1);
    return online
        ? {
              ...profiles.action,
              mode: 'rollback',
              tickRate,
              baseInputDelayTicks: ticks(network.inputDelayMs.base),
              minInputDelayTicks: 0,
              maxInputDelayTicks: ticks(network.inputDelayMs.max),
              rollbackWindowTicks: ticks(network.rollbackWindowMs, 1),
              stateHistorySize: ticks(network.historyMs, 1),
              checksumInterval: ticks(network.checksumIntervalMs, 1),
              maxCatchupSteps,
              maxSnapshotBytes: TAKRAW_RUNTIME.network.maxSnapshotBytes,
              maxHistoryBytes: TAKRAW_RUNTIME.network.maxHistoryBytes,
              maxReplayBytes: TAKRAW_RUNTIME.network.maxReplayBytes,
          }
        : {
              ...profiles.lockstep,
              mode: 'lockstep',
              tickRate,
              baseInputDelayTicks: 0,
              minInputDelayTicks: 0,
              maxInputDelayTicks: 0,
              adaptiveInputDelay: false,
              pacingPolicy: 'none',
              maxCatchupSteps,
          };
}

export { takrawSessionProfile };
