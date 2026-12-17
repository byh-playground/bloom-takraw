import { ByteBuffer, createValueCodec } from '@bloom-gamekit/deterministic';

const TAKRAW_FRAME_BYTES = 64 * 1024;
const LENGTH_BYTES = Uint32Array.BYTES_PER_ELEMENT;
const BODY_BYTES = TAKRAW_FRAME_BYTES - LENGTH_BYTES;

/** 슬롯은 표시 전용이다. 확정 이벤트·입력·Rapier 체크포인트는 이 레인에 싣지 않는다. */
class TakrawAuthorityFrame {
    constructor() {
        this.codec = createValueCodec({ maxBytes: BODY_BYTES, omitUndefined: true });
        this.staging = null;
    }

    write(slot, frame) {
        this.staging ??= new ByteBuffer(BODY_BYTES);
        this.codec.encodeInto(frame, this.staging.reset());
        slot.set(this.staging.view(), LENGTH_BYTES);
        new DataView(slot.buffer, slot.byteOffset, LENGTH_BYTES).setUint32(
            0,
            this.staging.length,
            true,
        );
    }

    read(slot) {
        const length = new DataView(slot.buffer, slot.byteOffset, LENGTH_BYTES).getUint32(0, true);
        if (!length || length + LENGTH_BYTES > slot.length)
            throw new RangeError('Invalid Takraw display frame size');
        return this.codec.decode(slot.subarray(LENGTH_BYTES, length + LENGTH_BYTES));
    }
}

export { TakrawAuthorityFrame, TAKRAW_FRAME_BYTES };
