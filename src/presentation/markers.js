import { InstanceLayer, mergeShapes } from '@bloom-gamekit/three-kit';

const FLAT = -Math.PI / 2;
const GROUND_CAPACITY = 48;
const OVERLAY_CAPACITY = 32;
const BALL_HALO = Object.freeze({ radius: 0.14, minPixels: 8 });

/**
 * 선수·공 표시와 받기·공격 안내를 인스턴스 레이어로 그린다(DEV-034: 드로우콜이 표시 수가 아니라 렌더 상태 묶음 수로 정해진다).
 *   ground  : 바닥에 깔리는 반투명 표시. 접촉 그림자·공 그림자 → 선택 링·착지 표시 → 받기·공격 안내 순으로 쓴다(깊이 테스트).
 *   overlay : 깊이 테스트 없이 위에 겹쳐 그리는 표시. 안내 접점 막대·테두리·킥 링·공 후광(깊이 테스트 끔).
 * 모양이 여럿이라 레이어마다 모양을 한 geometry에 합치고(mergeShapes), 색·투명도·위치·크기는 인스턴스 데이터다. 모든 변종은 view.warmUp()의 warmUp에서 컴파일된다(DEV-032).
 * 앞·뒷면이 모두 보이던 반투명 평면은 한 번에 그린다(InstanceLayer의 forceSinglePass). 위에서 내려다보는 평면이라 화면은 같다.
 * 매 프레임 begin → 표시를 쓰는 draw → end이고, 버퍼·행렬·색은 만들 때 한 번만 할당한다.
 */
class TakrawMarkers {
    constructor({ THREE, scene, config, view }) {
        const T = THREE,
            { receiveGuide: receive, attackGuide: attack } = config.visual,
            radius = config.ai.toss.attack.positionRadius;
        this.THREE = T;
        this.scene = scene;
        this.view = view;
        this.receive = receive;
        this.attack = attack;
        const ground = mergeShapes(T, {
            contactShadow: new T.CircleGeometry(0.4, 32),
            ballShadow: new T.CircleGeometry(0.16, 28),
            selectOutline: new T.RingGeometry(0.3, 0.44, 40),
            selectRing: new T.RingGeometry(0.33, 0.4, 40),
            landingOutline: new T.RingGeometry(0.21, 0.35, 40),
            landingRing: new T.RingGeometry(0.24, 0.32, 40),
            landingDot: new T.CircleGeometry(0.062, 20),
            receiveActor: new T.PlaneGeometry(receive.actorWidth * 0.42, 0.028),
            attackArc: new T.RingGeometry(radius - 0.018, radius, 16, 1, 0.18, Math.PI / 2 - 0.36),
            attackFoot: new T.BoxGeometry(attack.foot.length, 0.005, attack.foot.width),
            attackToe: new T.CircleGeometry(attack.foot.width * 0.5, 12, -Math.PI / 2, Math.PI),
            attackReady: new T.RingGeometry(radius - 0.04, radius - 0.022, 48),
        });
        const overlay = mergeShapes(T, {
            serveRing: new T.RingGeometry(0.86, 1, 48),
            haloOutline: new T.RingGeometry(0.11, BALL_HALO.radius, 40),
            halo: new T.RingGeometry(0.118, 0.132, 40),
            receiveContact: new T.PlaneGeometry(
                receive.contactRadius * 1.25,
                receive.contactRadius * 0.19,
            ),
            attackTarget: new T.PlaneGeometry(
                attack.contactRadius * 0.32,
                attack.contactRadius * 0.65,
            ),
            attackKick: new T.RingGeometry(
                attack.contactRadius * 1.05,
                attack.contactRadius * 1.19,
                40,
            ),
        });
        this.groundShapes = ground.shapes;
        this.overlayShapes = overlay.shapes;
        this.sources = [ground.geometry, overlay.geometry];
        this.ground = new InstanceLayer(T, {
            geometry: ground.geometry,
            capacity: GROUND_CAPACITY,
            side: T.DoubleSide,
        });
        // 안내 접점·후광은 높은 renderOrder로 선·눈금 같은 다른 겹쳐 그림 위에 그린다.
        this.overlay = new InstanceLayer(T, {
            geometry: overlay.geometry,
            capacity: OVERLAY_CAPACITY,
            side: T.DoubleSide,
            depthTest: false,
            order: 4,
        });
        this.layers = [this.ground, this.overlay];
        scene.add(this.ground.mesh, this.overlay.mesh);
        // 그림자만 그리는 그림(renderFrom)을 위해, 앞에서부터 이 개수까지가 그림자다.
        this.shadowCount = 0;
        this.object = new T.Object3D();
        this.parent = new T.Matrix4();
        this.matrix = new T.Matrix4();
        this.color = new T.Color();
        this.shadowColor = new T.Color(0x163d2b);
        this.ballShadowColor = new T.Color(0x263f27);
        this.landingColor = new T.Color(0xffd35a);
        this.focusColor = new T.Color(0xfffcdf);
        this.outlineColor = new T.Color(0x213f37);
        // 안내 막대의 그룹 안 위치는 고정이라 한 번만 만든다. 프레임마다 그룹 행렬과 곱해 쓴다.
        const local = (x, y, z, rx, ry, rz, sx = 1, sy = 1, sz = 1) => {
            const o = this.object;
            o.position.set(x, y, z);
            o.rotation.set(rx, ry, rz);
            o.scale.set(sx, sy, sz);
            o.updateMatrix();
            return o.matrix.clone();
        };
        this.receiveActorBars = [];
        for (const side of [-1, 1])
            for (const arm of [-1, 1])
                this.receiveActorBars.push(
                    local(
                        side * receive.actorWidth,
                        arm * receive.actorWidth * 0.13,
                        0,
                        0,
                        0,
                        (-side * arm * Math.PI) / 4,
                    ),
                );
        this.receiveContactBars = [];
        for (let i = 0; i < 4; i++) {
            const angle = Math.PI / 4 + (i * Math.PI) / 2;
            this.receiveContactBars.push(
                local(
                    Math.cos(angle) * receive.contactRadius * 0.5,
                    Math.sin(angle) * receive.contactRadius * 0.5,
                    0,
                    0,
                    0,
                    angle + Math.PI / 2,
                ),
            );
        }
        this.attackArcs = [];
        this.attackTargets = [];
        this.attackOutlines = [];
        for (let i = 0; i < 4; i++) {
            const angle = (i * Math.PI) / 2,
                x = Math.sin(angle) * attack.contactRadius * 0.72,
                y = Math.cos(angle) * attack.contactRadius * 0.72;
            this.attackArcs.push(local(0, 0, 0, FLAT, 0, angle));
            this.attackTargets.push(local(x, y, 0, 0, 0, -angle));
            this.attackOutlines.push(local(x, y, 0, 0, 0, -angle, 1.7, 1.3, 1));
        }
        this.attackFeet = [];
        this.attackToes = [];
        for (const side of [-1, 1]) {
            this.attackFeet.push(local(0, 0, side * attack.foot.spacing * 0.5, 0, 0, 0));
            this.attackToes.push(
                local(
                    attack.foot.length * 0.5,
                    0.003,
                    side * attack.foot.spacing * 0.5,
                    FLAT,
                    0,
                    0,
                ),
            );
        }
        this.attackReady = local(0, 0, 0, FLAT, 0, 0);
        this.attackKick = local(0, 0, 0, 0, 0, 0);
    }

    begin() {
        for (const layer of this.layers) layer.begin();
    }

    end() {
        for (const layer of this.layers) layer.end();
    }

    clear() {
        this.begin();
        this.end();
    }

    /** 그림자만 남기고 그리는 동안 callback을 부른다. 확인용 고정 카메라 그림은 경기 카메라용 안내·링·후광을 뺀다. */
    withoutGuides(callback) {
        const { ground, overlay } = this,
            count = ground.mesh.count,
            visible = [ground.mesh.visible, overlay.mesh.visible];
        ground.mesh.count = this.shadowCount;
        ground.mesh.visible = visible[0] && this.shadowCount > 0;
        overlay.mesh.visible = false;
        try {
            callback();
        } finally {
            ground.mesh.count = count;
            [ground.mesh.visible, overlay.mesh.visible] = visible;
        }
    }

    /** 이 프레임의 모든 표시를 쓴다. 공(ball)·카메라·선수 포즈는 view가 이미 갱신한 값을 읽는다. */
    draw(viewData, context, ball, controlled) {
        const view = this.view;
        this.begin();
        for (let i = 0; i < 6; i++) this.contactShadow(view.meshes.get(`p${i}:pelvis`));
        if (ball) this.ballShadow(ball);
        this.shadowCount = this.ground.count;
        if (controlled !== null) this.selection(view.meshes.get(`p${controlled}:pelvis`));
        if (viewData.ballLanding && !context.replay) this.landing(viewData.ballLanding);
        this.guides(viewData);
        if (ball) this.halo(ball);
        if (ball && !context.replay) this.serveRing(viewData, ball);
        this.end();
    }

    /** 위치·x축 회전(기본은 바닥에 눕힘)·z축 회전·균일 크기의 행렬. 공용 임시 행렬이라 바로 쓰고 보관하지 않는다. */
    flat(x, y, z, scale, rotationX = FLAT, rotationZ = 0) {
        const o = this.object;
        o.position.set(x, y, z);
        o.rotation.set(rotationX, 0, rotationZ);
        o.scale.setScalar(scale);
        o.updateMatrix();
        return o.matrix;
    }

    contactShadow(body) {
        if (!body) return;
        const height = Math.max(0, body.position.y - 0.95);
        this.ground.add(
            this.flat(body.position.x, 0.048, body.position.z, 1 + Math.min(1.4, height * 0.15)),
            this.shadowColor,
            0.13 / (1 + height * 0.3),
            this.groundShapes.contactShadow,
        );
    }

    ballShadow(ball) {
        const view = this.view,
            height = Math.max(0, ball.position.y),
            pulse = view.impacts.shadowPulse(),
            shadow = view.config.visual.impact.shadow;
        this.ground.add(
            this.flat(
                ball.position.x,
                0.053,
                ball.position.z,
                (1 + Math.min(1, height * 0.1)) * (1 + shadow.scale * pulse),
            ),
            this.ballShadowColor,
            (0.3 / (1 + height * 0.12)) * (1 + shadow.opacity * pulse),
            this.groundShapes.ballShadow,
        );
    }

    /** 조작 선수에게만 명암 두 겹의 발밑 표시를 그린다. */
    selection(body) {
        if (!body) return;
        const pose = this.flat(body.position.x, 0.052, body.position.z, 1);
        this.ground.add(pose, this.outlineColor, 0.9, this.groundShapes.selectOutline);
        this.ground.add(pose, this.focusColor, 1, this.groundShapes.selectRing);
    }

    /** 첫 낙하지점은 가운데 점이 있는 링으로 그린다. 공 바로 아래에는 그림자가 있다. */
    landing({ x, z }) {
        const pose = this.flat(x, 0.056, z, 1);
        this.ground.add(pose, this.outlineColor, 0.9, this.groundShapes.landingOutline);
        this.ground.add(pose, this.landingColor, 1, this.groundShapes.landingRing);
        this.ground.add(pose, this.outlineColor, 1, this.groundShapes.landingDot);
    }

    /** 공 후광: 카메라를 향한 링이고 공이 늘어난 만큼 화면에서 같이 늘어난다. 깊이 테스트 없이 위에 그린다. */
    halo(ball) {
        const view = this.view,
            stretch = view.ballScreenStretch,
            size = Math.max(
                1,
                (BALL_HALO.minPixels * this.pixelSize(ball.position)) / BALL_HALO.radius,
            ),
            o = this.object;
        o.position.copy(ball.position);
        o.quaternion.copy(view.camera.quaternion);
        o.scale.set(size * stretch.along, size, size);
        if (stretch.along !== 1) o.rotateZ(stretch.angle);
        o.updateMatrix();
        this.overlay.add(o.matrix, this.outlineColor, 1, this.overlayShapes.haloOutline);
        this.overlay.add(o.matrix, this.focusColor, 1, this.overlayShapes.halo);
    }

    /** 점프서브 점프 안내 고리: 카메라를 향해 공을 둘러싸고 좁아지다가 점프할 때 밝게 두 겹이 된다. */
    serveRing(viewData, ball) {
        const cue = viewData.serveCue?.[this.view.cameraRig.team];
        if (!cue || cue.timeToApex < 0) return;
        const settings = this.view.config.visual.serveCue,
            { colors, opacity } = this.attack,
            o = this.object;
        const { serveJumpWindowMs } = this.view.config.timing;
        const left = Math.max(0, cue.timeToApex * 1000 - serveJumpWindowMs) / settings.leadMs;
        const radius = cue.ready
            ? settings.minRadius
            : settings.minRadius + (settings.maxRadius - settings.minRadius) * Math.min(1, left);
        // 멀리서도 읽히게 화면에서 최소 크기를 지킨다.
        const size = Math.max(radius, 14 * this.pixelSize(ball.position));
        o.position.copy(ball.position);
        o.quaternion.copy(this.view.camera.quaternion);
        const ring = (scale, color, alpha) => {
            o.scale.setScalar(scale);
            o.updateMatrix();
            this.overlay.add(o.matrix, color, alpha, this.overlayShapes.serveRing);
        };
        // 밝은 배경에서도 읽히게 어두운 테두리를 바깥에 먼저 깐다.
        ring(size * 1.16, this.outlineColor, 0.72);
        if (!cue.ready) {
            ring(size, this.color.set(colors.approach), 0.95);
            return;
        }
        this.color.set(settings.readyColor);
        for (const scale of [size, size * 1.1, size * 1.55]) ring(scale, this.color, opacity.ready);
    }

    /** 카메라 거리에서 한 화면 픽셀이 차지하는 월드 길이. 가까운 물체는 깊이 1로 막는다. */
    pixelSize(position) {
        const view = this.view,
            depth = Math.max(
                1,
                -view.temp.vector.copy(position).applyMatrix4(view.camera.matrixWorldInverse).z,
            );
        return (2 * depth * Math.tan((view.camera.fov * Math.PI) / 360)) / view.height;
    }

    /** 카메라를 향한 접점 그룹의 행렬을 this.parent에 둔다: 위치, 카메라 회전, 최소 화면 크기를 지키는 배율. */
    contactGroup(point, radius, minPixels) {
        const o = this.object;
        o.position.copy(point);
        o.quaternion.copy(this.view.camera.quaternion);
        o.scale.setScalar(Math.max(1, (minPixels * 0.5 * this.pixelSize(point)) / radius));
        o.updateMatrix();
        this.parent.copy(o.matrix);
    }

    /** 그룹 행렬(this.parent)과 막대의 그룹 안 행렬을 곱해 레이어에 쓴다. */
    bars(layer, bars, color, opacity, shape) {
        for (const bar of bars)
            layer.add(this.matrix.multiplyMatrices(this.parent, bar), color, opacity, shape);
    }

    guides(viewData) {
        const view = this.view,
            rig = view.cameraRig,
            rally = viewData.state?.phase === 'rally';
        for (let team = 0; team < 2; team++) {
            const guide = viewData.receiveGuides?.[team],
                body = guide ? view.meshes.get(`p${guide.playerId}:pelvis`) : null;
            if (body && guide && rally && team === rig.team) this.receiveGuide(guide, body);
        }
        for (let team = 0; team < 2; team++) {
            const guide = viewData.attackGuides?.[team];
            if (guide && rally && team === rig.team) this.attackGuide(guide, team);
        }
    }

    /** 받는 선수 괄호(바닥)와 예상 접점 마름모(공중, 이때만). */
    receiveGuide(guide, body) {
        const s = this.receive,
            color = this.color.set(guide.human ? s.colors.human : s.colors.ai),
            opacity = guide.reachable ? s.opacity.active : s.opacity.waiting;
        this.parent.copy(this.flat(body.position.x, s.groundHeight, body.position.z, 1));
        this.bars(
            this.ground,
            this.receiveActorBars,
            color,
            opacity,
            this.groundShapes.receiveActor,
        );
        if (!guide.point || guide.stage === 'recover') return;
        this.contactGroup(guide.point, s.contactRadius, s.contactMinPixels);
        this.bars(
            this.overlay,
            this.receiveContactBars,
            color,
            opacity,
            this.overlayShapes.receiveContact,
        );
    }

    /** 공격수의 서는 자리(발·호·점프 링, 바닥)와 공이 맞을 접점 네 막대(공중). */
    attackGuide(guide, team) {
        const s = this.attack,
            ready = guide.stage === 'jump' && guide.jumpWindow,
            color = this.color.set(ready ? s.colors.ready : s.colors.approach),
            opacity = ready ? s.opacity.ready : s.opacity.approach,
            o = this.object;
        o.position.set(guide.stance.x, s.groundHeight, guide.stance.z);
        o.rotation.set(0, team === 0 ? 0 : Math.PI, 0);
        o.scale.set(1, 1, 1);
        o.updateMatrix();
        this.parent.copy(o.matrix);
        const shapes = this.groundShapes;
        this.bars(this.ground, this.attackArcs, color, opacity, shapes.attackArc);
        this.bars(this.ground, this.attackFeet, color, opacity, shapes.attackFoot);
        this.bars(this.ground, this.attackToes, color, opacity, shapes.attackToe);
        if (ready) this.bars(this.ground, [this.attackReady], color, opacity, shapes.attackReady);
        // 접점 막대는 깊이 테스트 없이 위에 그리고, 어두운 테두리(먼저)가 색 막대 아래에 깔린다.
        this.contactGroup(guide.contact, s.contactRadius, s.contactMinPixels);
        const overlay = this.overlayShapes;
        this.bars(this.overlay, this.attackOutlines, this.outlineColor, 0.72, overlay.attackTarget);
        const contactColor = guide.kickWindow ? this.color.set(s.colors.ready) : color,
            contactOpacity = guide.kickWindow ? s.opacity.ready : opacity;
        this.bars(
            this.overlay,
            this.attackTargets,
            contactColor,
            contactOpacity,
            overlay.attackTarget,
        );
        if (guide.kickWindow)
            this.bars(
                this.overlay,
                [this.attackKick],
                contactColor,
                contactOpacity,
                overlay.attackKick,
            );
    }

    dispose() {
        this.scene.remove(...this.layers.map((layer) => layer.mesh));
        for (const layer of this.layers) layer.dispose();
        for (const geometry of this.sources) geometry.dispose();
    }
}

export { BALL_HALO, TakrawMarkers };
