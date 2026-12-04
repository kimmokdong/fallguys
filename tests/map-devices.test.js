import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createCourse, createRacer, stepPlayers, beltReversal, conveyorVelocity, supportAt, jellyBallState, ballInYard, platformTiming,
  obstaclePose, turnDoorState, sprinklerShieldFraction, sprinklerReach, DOOR_LOCKOUT,
  crownBridgeState, platformPose, floodLevel, raftState, RAFT_MAX_DEPTH, PHYSICS, logWavePose, logWaveTilt,
} from '../public/world.js';
import { BALL_STATE_KEYS } from '../public/courses.js';
import { mutatorPhysics } from '../public/mutators.js';
import { StateEncoder, StateDecoder } from '../public/network.js';
import { GameScene } from '../public/scene.js';
import { driveCourse } from './drive-course.js';

const factory = () => createCourse('neon-factory');
const buttonOf = course => course.platforms.find(p => p.type === 'button');
const linkedBelts = (course, button = buttonOf(course)) => course.platforms.filter(p => p.reverseBy === button.id);
const tick = 1 / 90;

function pressButton(course, button = buttonOf(course), time = 4) {
  const racer = Object.assign(createRacer(), { x: button.x, y: button.y, z: button.z });
  stepPlayers([racer], [{}], course, time, tick);
  return time;
}

function buttonCrowd(course) {
  const { x, y, z } = buttonOf(course);
  // 다른 주자에게 밀려나는 경우를 빼고 점프와 발판 점유 판정을 검증합니다.
  return Array.from({ length: 30 }, (_, i) => Object.assign(createRacer(i), {
    x: x + (i % 6 - 2.5) * .45, y, z: z + (Math.floor(i / 6) - 2) * .45, ghostTime: 61,
  }));
}

test('버튼 위의 30명이 60초 동안 점프 입력을 반복해도 작동 간격은 최소 10초다', () => {
  for (const allowLanding of [false, true]) {
    const course = factory(), button = buttonOf(course), players = buttonCrowd(course);
    const start = pressButton(course), activations = [start];
    const inputs = players.map(() => ({ jump: false }));
    for (let frame = 1; frame <= 60 * 90; frame++) {
      // 일부 구간에 입력을 쉬어 예약 점프 없이 착지하는 경우도 검증합니다.
      for (const input of inputs) input.jump = frame % 2 === 0 && (!allowLanding || frame % 90 < 73);
      stepPlayers(players, inputs, course, start + frame / 90, tick);
      const last = activations.at(-1), current = course.collapsed[button.id];
      if (current !== last) {
        assert.ok(current - last >= 10, JSON.stringify({ last, current }));
        assert.ok(players.some(p => (p.grounded || p.touched) && p.supportId === button.id));
        activations.push(current);
      }
    }
    if (allowLanding) assert.ok(activations.length >= 4, JSON.stringify(activations));
    // 착지와 같은 순간 예약 점프로 떠도 밟은 것으로 보지만, 10초 간격은 지킵니다.
    else assert.ok(activations.length >= 2, JSON.stringify(activations));
    assert.ok(players.every(p => p.jumpCount > 20 && p.fallCount === 0));
  }
});

test('쿨다운이 끝나도 버튼이 한 번도 비지 않았다면 재작동하지 않는다', () => {
  const course = factory(), button = buttonOf(course), players = buttonCrowd(course);
  const initial = pressButton(course), inputs = players.map(() => ({}));
  for (let frame = 1; frame <= 60 * 90; frame++) stepPlayers(players, inputs, course, initial + frame / 90, tick);
  assert.ok(players.every(p => p.grounded && p.supportId === button.id));
  assert.equal(course.collapsed[button.id], initial);
  stepPlayers([], [], course, initial + 60 + tick, tick);
  stepPlayers(players, inputs, course, initial + 60 + 2 * tick, tick);
  assert.equal(course.collapsed[button.id], initial + 60 + 2 * tick);
});

test('숲속 팩토리: 직선마다 길 위에 폭 8 버튼 하나가 있고 가장자리로 피할 수 있다', () => {
  const course = factory(), buttons = course.platforms.filter(p => p.type === 'button');
  assert.equal(buttons.length, 3);
  assert.deepEqual(course.collapsed, {});
  for (const [i, button] of buttons.entries()) {
    const [back, front] = course.path.slice(i, i + 2);
    const side = back.x === front.x ? 'x' : 'z', along = side === 'x' ? 'z' : 'x';
    assert.equal(button[side], back[side]);
    assert.ok(button[along] > Math.min(back[along], front[along]) && button[along] < Math.max(back[along], front[along]));
    assert.equal(side === 'x' ? button.w : button.d, 8);
    assert.equal(supportAt(course, button.x, button.z, 0).id, button.id);
    assert.equal(supportAt(course, button.x + (side === 'x' ? 5 : 0), button.z + (side === 'z' ? 5 : 0), 0).type, 'conveyor');
    assert.ok(linkedBelts(course, button).every(belt => belt[side] === button[side]));
  }
  assert.deepEqual(buttons.map(button => linkedBelts(course, button).length), [3, 2, 3]);
  assert.equal(supportAt(course, -9, 28, 0), null);
});

test('숲속 팩토리: 처음 밟은 버튼만 그 시각에 작동한다', () => {
  const course = factory(), button = buttonOf(course);
  const arrival = 195 * tick;
  for (const platform of [button, ...linkedBelts(course)]) {
    assert.deepEqual(beltReversal(platform, arrival, course.collapsed), { warning: false, reversed: false, cooldown: 0 });
  }
  pressButton(course, button, arrival);
  assert.equal(course.collapsed[button.id], arrival);
  assert.deepEqual(beltReversal(button, arrival, course.collapsed), { warning: true, reversed: false, cooldown: 10 });
  assert.deepEqual(Object.keys(course.collapsed), [button.id]);
  assert.ok(beltReversal(button, arrival + 2, course.collapsed).reversed);
});

test('쿨다운 중 올라선 사람이 남아 있으면 만료되거나 다른 사람이 올라와도 재작동하지 않는다', () => {
  const course = factory(), button = buttonOf(course);
  const start = pressButton(course), readyAt = start + 10;
  const held = Object.assign(createRacer(), { x: button.x - .8, y: button.y, z: button.z });
  const newcomer = Object.assign(createRacer(1), { x: button.x + .8, y: button.y, z: button.z });
  stepPlayers([], [], course, start, tick);
  for (let frame = 1; frame <= 900; frame++) stepPlayers([held], [{}], course, start + frame * tick, tick);
  assert.ok(held.grounded && held.supportId === button.id);
  assert.equal(beltReversal(button, readyAt, course.collapsed).cooldown, 0);
  assert.equal(course.collapsed[button.id], start);

  stepPlayers([held, newcomer], [{}, {}], course, readyAt + tick, tick);
  assert.ok(newcomer.grounded && newcomer.supportId === button.id);
  assert.equal(course.collapsed[button.id], start);
  stepPlayers([], [], course, readyAt + 2 * tick, tick);
  stepPlayers([newcomer], [{}], course, readyAt + 3 * tick, tick);
  assert.equal(course.collapsed[button.id], readyAt + 3 * tick);
});

test('각 직선의 벨트는 경고 중 원래 방향을 유지하고 역회전 시간에만 뒤집힌다', () => {
  const course = factory(), buttons = course.platforms.filter(p => p.type === 'button');
  for (const [i, button] of buttons.entries()) pressButton(course, button, 4 + i);
  for (const belt of course.platforms.filter(p => p.type === 'conveyor')) {
    const start = course.collapsed[belt.reverseBy];
    const normal = conveyorVelocity(belt);
    const reversed = { x: normal.x ? -normal.x : 0, z: normal.z ? -normal.z : 0 };
    for (const [elapsed, warning, reverse] of [[-.01,false,false], [0,true,false], [1.49,true,false], [1.5,false,true], [5.49,false,true], [5.5,false,false]]) {
      const time = start + elapsed;
      const phase = beltReversal(belt, time, course.collapsed);
      assert.equal(phase.warning, warning);
      assert.equal(phase.reversed, reverse);
      assert.deepEqual(conveyorVelocity(belt, time, course.collapsed), reverse ? reversed : normal);
    }
  }
  const belt = linkedBelts(course, buttons[1])[0], start = course.collapsed[belt.reverseBy];
  const racer = Object.assign(createRacer(), { x: belt.x, z: belt.z });
  for (let frame = 1; frame <= 18; frame++) stepPlayers([racer], [{}], course, start + 1.5 + frame / 90, tick);
  assert.ok(Math.abs(racer.x - (belt.x - belt.speed * .2)) < .03);
});

test('기존 상태 패킷을 왕복해도 서버와 클라이언트의 벨트 방향이 일치한다', () => {
  const server = factory(), client = factory(), button = buttonOf(server);
  const encoder = new StateEncoder(), decoder = new StateDecoder();
  const epoch = 1234;
  decoder.setRoom({ startsAt: epoch, players: [] });
  const transfer = (time, now) => decoder.decode(encoder.encode({
    epoch, time, players: [], collapsed: server.collapsed,
  }, null, { now }));
  assert.deepEqual(transfer(0, 0).collapsed, server.collapsed);
  stepPlayers([], [], server, 16, tick);
  const racer = Object.assign(createRacer(), { x: button.x, y: button.y, z: button.z });
  stepPlayers([racer], [{}], server, 16 + tick, tick);
  const start = server.collapsed[button.id];
  assert.ok(start > 16);
  for (const [i, elapsed] of [0, 1.49, 1.5, 3, 5.49, 5.5].entries()) {
    const time = start + elapsed, received = transfer(time, 100 + i * 400);
    client.collapsed = received.collapsed;
    assert.deepEqual(Object.keys(client.collapsed), [button.id]);
    assert.equal(client.collapsed[button.id], Math.fround(start));
    for (const belt of linkedBelts(server)) {
      const peer = client.platforms.find(p => p.id === belt.id);
      assert.deepEqual(conveyorVelocity(peer, received.time, client.collapsed), conveyorVelocity(belt, time, server.collapsed));
    }
  }
});

test('역회전 중에도 2·3구간 벨트에서 맞닿은 옆 통로로 이동할 수 있다', () => {
  const course = factory(), start = 4;
  for (const button of course.platforms.filter(p => p.type === 'button').slice(1)) pressButton(course, button, start);
  const paths = [
    { from: { x: 11, z: 38.8 }, input: { z: -1 }, to: { x: 16, z: 36.5 } },
    { from: { x: 26.8, z: 33.5 }, input: { x: -1 }, to: { x: 24.5, z: 26.5 } },
  ];
  for (const { from, input, to } of paths) {
    const racer = Object.assign(createRacer(), from), time = start + 2;
    assert.ok(beltReversal(supportAt(course, from.x, from.z, time), time, course.collapsed).reversed);
    const lane = supportAt(course, to.x, to.z, time);
    assert.equal(lane.type, 'normal');
    for (let frame = 1; frame <= 25; frame++) stepPlayers([racer], [input], course, time + frame / 90, tick);
    assert.ok(racer.grounded && racer.supportId === lane.id);
    assert.equal(racer.fallCount, 0);
  }
});

test('숲속 팩토리: 자동 주행도 길 위 버튼을 밟고 역회전을 지나 완주한다', () => {
  const result = driveCourse('neon-factory', { keepObstacles: true });
  assert.ok(result.finished && result.falls === 0, JSON.stringify(result));
  assert.equal(result.buttonsPressed, 3);
  assert.equal(result.reversedStraights, 3);
});

test('새 라운드에서는 버튼 작동 시각과 점유 기록이 초기화된다', () => {
  const course = factory(), button = buttonOf(course);
  pressButton(course);
  assert.equal(course.collapsed[button.id], 4);
  const next = factory();
  assert.equal(next.collapsed[button.id], undefined);
  pressButton(next, buttonOf(next), tick);
  assert.equal(next.collapsed[button.id], tick);
});

const pinball = (state = {}) => {
  const course = createCourse('pinball-park');
  for (const [field, value] of Object.entries(state)) course.collapsed[BALL_STATE_KEYS[field]] = value;
  return course;
};

const atBall = (course, offsetX, offsetZ = 0, extra = {}) => {
  const { x, z } = jellyBallState(course);
  return Object.assign(createRacer(), { x: x + offsetX, z: z + offsetZ, ...extra });
};

test('핀볼 파크: 슬라이딩 한 번으로 공을 밀고 같은 입력은 같은 결과를 낸다', () => {
  const run = () => {
    const course = pinball(), player = atBall(course, -2.35);
    stepPlayers([player], [{ x: 1, dive: true }], course, tick, tick);
    const kicked = jellyBallState(course);
    assert.equal(kicked.vx, 30);
    assert.equal(kicked.vz, 0);
    assert.ok(player.diveHits.has(course.ball));
    for (let frame = 2; frame <= 9; frame++) {
      // 같은 슬라이딩이 다시 공에 닿아도 큰 충격은 한 번만 더해집니다.
      const { x, z, vx } = jellyBallState(course);
      Object.assign(player, { x: x - 2.15, z, vx: 18 });
      stepPlayers([player], [{ x: 1, dive: true }], course, frame * tick, tick);
      assert.ok(jellyBallState(course).vx < vx);
    }
    assert.ok(jellyBallState(course).x > course.ball.home.x + 2.5);
    assert.ok(jellyBallState(course).vx > 28);
    return jellyBallState(course);
  };
  assert.deepEqual(run(), run());
});

test('핀볼 파크: 같은 서브스텝의 반대 슬라이딩은 순서와 관계없이 상쇄되고 두 명의 달리기는 더 강하다', () => {
  const opposite = reverse => {
    const course = pinball();
    const players = [atBall(course, -2.35), atBall(course, 2.35)];
    const inputs = [{ x: 1, dive: true }, { x: -1, dive: true }];
    stepPlayers(reverse ? players.reverse() : players, reverse ? inputs.reverse() : inputs, course, tick, tick);
    assert.ok(players.every(p => p.diveHits.has(course.ball)));
    return jellyBallState(course);
  };
  assert.deepEqual(opposite(false), opposite(true));
  assert.deepEqual(opposite(false), jellyBallState(pinball()));

  const runPush = offsets => {
    const course = pinball(), players = offsets.map(offset => atBall(course, -2.1, offset, { vx: 8 }));
    stepPlayers(players, players.map(() => ({ x: 1 })), course, tick, tick);
    return jellyBallState(course).vx;
  };
  const solo = runPush([0]), together = runPush([-.7, .7]);
  assert.ok(solo > 0 && solo < .4 && together > solo * 1.5);
});

test('핀볼 파크: 쿠션과 범퍼에 닿으면 최소 반사 속도로 되튄다', () => {
  for (const type of ['cushion', 'bumper']) {
    const course = pinball(), cushion = course.obstacles.find(o => o.type === 'cushion');
    cushion.type = type;
    const x = cushion.x - cushion.w / 2 - course.ball.radius - .01;
    Object.assign(course.collapsed, { [BALL_STATE_KEYS.x]: x, [BALL_STATE_KEYS.z]: cushion.z, [BALL_STATE_KEYS.vx]: 2 });
    stepPlayers([], [], course, tick, tick);
    assert.equal(jellyBallState(course).vx, -6);
    assert.equal(jellyBallState(course).vz, 0);
  }
});

test('핀볼 파크: 낙하는 1.5초 뒤, 구석에서 12초를 멈췄으면 1초 경고 뒤 원위치로 복귀한다', () => {
  const fallen = pinball({ x: 38.99, z: 47, vx: 10 });
  stepPlayers([], [], fallen, tick, tick);
  const falling = jellyBallState(fallen);
  assert.ok(!ballInYard(fallen.ball, falling.x, falling.z));
  assert.ok(Math.abs(falling.returnAt - tick - 1.5) < .01);
  for (let frame = 2; frame <= 135; frame++) stepPlayers([], [], fallen, frame * tick, tick);
  assert.deepEqual(jellyBallState(fallen), falling);
  stepPlayers([], [], fallen, 136 * tick, tick);
  assert.deepEqual(jellyBallState(fallen), jellyBallState(pinball()));

  const stuck = pinball({ x: -12, z: 60 });
  for (let frame = 1; frame <= 1080; frame++) stepPlayers([], [], stuck, frame * tick, tick);
  assert.equal(jellyBallState(stuck).returnAt, -1);
  stepPlayers([], [], stuck, 1081 * tick, tick);
  assert.ok(Math.abs(jellyBallState(stuck).returnAt - 1081 * tick - 1) < .01);
  for (let frame = 1082; frame < 1171; frame++) stepPlayers([], [], stuck, frame * tick, tick);
  assert.equal(jellyBallState(stuck).x, -12);
  stepPlayers([], [], stuck, 1171 * tick, tick);
  assert.deepEqual(jellyBallState(stuck), jellyBallState(pinball()));
  assert.deepEqual(Object.keys(stuck.collapsed).sort(), Object.values(BALL_STATE_KEYS).sort());
});

test('핀볼 파크: 열린 마당에 멈춘 공은 26초가 지나도 복귀하지 않는다', () => {
  const course = pinball({ x: 8, z: 55.27 });
  const stopped = jellyBallState(course);
  for (let frame = 1; frame <= 26 * 90; frame++) {
    stepPlayers([], [], course, frame * tick, tick);
    assert.deepEqual(jellyBallState(course), stopped);
  }
});

test('핀볼 파크: 마당 안쪽이라도 쿠션 또는 범퍼에 가까이 멈춘 공은 복귀한다', () => {
  for (const type of ['cushion', 'bumper']) {
    const course = pinball({ x: 15, z: 43 });
    const cushion = course.obstacles.find(o => o.x === 19 && o.z === 43);
    cushion.type = type;
    for (let frame = 1; frame <= 1080; frame++) stepPlayers([], [], course, frame * tick, tick);
    assert.equal(jellyBallState(course).returnAt, -1);
    stepPlayers([], [], course, 1081 * tick, tick);
    assert.equal(jellyBallState(course).returnAt, 13.01);
    for (let frame = 1082; frame <= 1171; frame++) stepPlayers([], [], course, frame * tick, tick);
    assert.deepEqual(jellyBallState(course), jellyBallState(pinball()));
  }
});

test('핀볼 파크: 빠른 공은 진행 방향으로 높이 날리고 거대 젤리의 반지름과 보호 상태를 반영한다', () => {
  const course = pinball({ vx: 10 }), player = atBall(course, 2.3);
  stepPlayers([player], [{}], course, tick, tick);
  assert.deepEqual([player.vx, player.vz, player.vy], [14, 0, 8]);
  assert.ok(player.hitCooldown > 0 && player.bumpTime > 0);
  assert.ok(player.x - jellyBallState(course).x >= 2.23);

  const giant = pinball();
  giant.physics = mutatorPhysics('giant');
  const bigPlayer = atBall(giant, 2.45), ordinary = atBall(pinball(), 2.45);
  stepPlayers([bigPlayer], [{}], giant, tick, tick);
  stepPlayers([ordinary], [{}], pinball(), tick, tick);
  assert.ok(Math.abs(bigPlayer.x - (giant.ball.home.x + giant.ball.radius + giant.physics.bodyRadius)) < .002);
  assert.equal(ordinary.x, giant.ball.home.x + 2.45);
  for (const extra of [{ finished: true }, { eliminated: true }, { ghostTime: .5 }]) {
    const protectedCourse = pinball(), ghost = atBall(protectedCourse, -2.35, 0, extra);
    stepPlayers([ghost], [{ x: 1, dive: true }], protectedCourse, tick, tick);
    assert.deepEqual(jellyBallState(protectedCourse), jellyBallState(pinball()));
    assert.ok(!ghost.diveHits?.has(protectedCourse.ball));
  }
});

test('핀볼 파크: 이동 상태를 패킷으로 복원하고 정지 상태는 다음 델타 패킷에서 생략한다', () => {
  const server = pinball({ vx: .6, vz: -.25 }), client = pinball();
  const encoder = new StateEncoder(), decoder = new StateDecoder(), epoch = 4321;
  decoder.setRoom({ startsAt: epoch, players: [] });
  const packet = (time, now, full = false) => encoder.encode({ epoch, time, players: [], collapsed: server.collapsed }, null, { now, full });
  const check = bytes => {
    client.collapsed = decoder.decode(bytes).collapsed;
    const expected = jellyBallState(server), actual = jellyBallState(client);
    for (const key of Object.keys(expected)) assert.ok(Math.abs(actual[key] - expected[key]) < .01, key);
  };
  check(packet(0, 0));
  for (let frame = 1; frame <= 20; frame++) stepPlayers([], [], server, frame * tick, tick);
  const moving = packet(20 * tick, 222);
  assert.equal(moving[2], 0);
  assert.ok(new DataView(moving.buffer).getUint16(4, true) > 0);
  check(moving);
  for (let frame = 21; frame <= 225; frame++) stepPlayers([], [], server, frame * tick, tick);
  assert.equal(jellyBallState(server).vx, 0);
  assert.equal(jellyBallState(server).vz, 0);
  check(packet(225 * tick, 2500, true));
  for (let frame = 226; frame <= 261; frame++) stepPlayers([], [], server, frame * tick, tick);
  const heartbeat = packet(261 * tick, 2900);
  assert.equal(heartbeat[2], 0);
  assert.equal(new DataView(heartbeat.buffer).getUint16(4, true), 0);
  check(heartbeat);
});

test('핀볼 파크: 같은 패킷으로 같은 위치를 예측하고 굴림·복귀 표시를 갱신한다', () => {
  const makeScene = () => {
    const scene = Object.create(GameScene.prototype);
    Object.assign(scene, {
      course: pinball(), content: new THREE.Group(), players: new Map(), materials: new Map(),
      geometries: { sphere: new THREE.SphereGeometry(), shadow: new THREE.CircleGeometry(), torus: new THREE.TorusGeometry() },
      label: text => Object.assign(new THREE.Object3D(), { name: text }),
    });
    scene.buildJellyBall();
    return scene;
  };
  const a = makeScene(), b = makeScene(), { home } = a.course.ball;
  const update = (time, state) => {
    const { collapsed } = pinball(state);
    for (const scene of [a, b]) scene.updateState({ time, collapsed, players: [] });
  };
  update(1, { vx: 4 });
  a.animateJellyBall(1.05);
  for (const scene of [a, b]) scene.animateJellyBall(1.7);
  const { mesh, shadow, warning } = a.jellyBall;
  assert.deepEqual(mesh.position.toArray(), b.jellyBall.mesh.position.toArray());
  assert.equal(mesh.position.x, home.x + 1);
  assert.ok(mesh.material.transparent && shadow.visible && Math.abs(mesh.quaternion.z) > .01);
  update(2, { x: home.x + 4, returnAt: 3 });
  a.animateJellyBall(2);
  assert.equal(mesh.position.x, home.x + 1);
  a.animateJellyBall(2.25);
  assert.equal(mesh.position.x, home.x + 4);
  assert.ok(mesh.visible && warning.visible);
  assert.deepEqual(warning.position.toArray(), [home.x, 0, home.z]);
  assert.equal(warning.children[1].name, '공 복귀');
  update(3, { x: 39.1, returnAt: 4.5 });
  a.animateJellyBall(3);
  assert.ok(!mesh.visible && !shadow.visible && warning.visible);
  update(4.5, {});
  a.animateJellyBall(4.5);
  assert.equal(mesh.position.x, home.x);
  assert.ok(mesh.visible && shadow.visible && !warning.visible);
});

test('핀볼 파크: 공 주변에서 30명이 60초 동안 무작위로 달리고 슬라이딩해도 상태가 유한하다', () => {
  const course = pinball();
  const players = Array.from({ length: 30 }, (_, i) => {
    const angle = i * Math.PI * 2 / 30;
    return atBall(course, Math.cos(angle) * 6, Math.sin(angle) * 6);
  });
  let seed = 72, peakSpeed = 0;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (let frame = 1; frame <= 60 * 90; frame++) {
    const ball = jellyBallState(course), target = ball.returnAt < 0 ? ball : course.ball.home;
    const inputs = players.map(p => {
      const dx = target.x - p.x, dz = target.z - p.z, distance = Math.hypot(dx, dz) || 1;
      return { x: dx / distance + random() * 1.4 - .7, z: dz / distance + random() * 1.4 - .7, dive: random() < .025, jump: random() < .01 };
    });
    stepPlayers(players, inputs, course, frame * tick, tick);
    const after = jellyBallState(course);
    assert.ok(Object.values(after).every(Number.isFinite));
    assert.ok(ballInYard(course.ball, after.x, after.z) || after.returnAt >= frame * tick - .01);
    const speed = Math.hypot(after.vx, after.vz);
    assert.ok(speed <= 32.01);
    peakSpeed = Math.max(speed, peakSpeed);
    for (const p of players) {
      for (const value of Object.values(p)) if (typeof value === 'number') assert.ok(Number.isFinite(value));
    }
  }
  assert.ok(peakSpeed >= 25);
});

test('핀볼 파크: 기존 동선을 따라 번호 깃발을 모두 통과해 완주한다', () => {
  for (const keepObstacles of [false, true]) {
    const result = driveCourse('pinball-park', { keepObstacles });
    assert.ok(result.finished && result.checkpoint === 2 && result.falls === 0, JSON.stringify(result));
  }
});

test('핀볼 파크: 공은 두 깃발을 잇는 길목에서 출발하고 피격 낙하는 마지막 깃발로 복귀한다', () => {
  const course = pinball({ x:35, z:47, vx:30 });
  const [first, second] = course.checkpoints;
  const { home, radius } = course.ball;
  const lineZ = first.z + (home.x - first.x) * (second.z - first.z) / (second.x - first.x);
  assert.ok(first.x < home.x && home.x < second.x && Math.abs(home.z - lineZ) < radius);
  const racer = atBall(course, 2.3, 0, { checkpoint:second.index });
  for (let i = 1; i <= 180 && !racer.fallCount; i++) stepPlayers([racer], [{}], course, 5 + i * tick, tick);
  assert.equal(racer.fallCount, 1);
  assert.equal(racer.checkpoint, second.index);
  assert.deepEqual([racer.x, racer.y, racer.z], [second.x, second.y + .15, second.z]);
});

test('초코 진흙탕: 다섯 직선의 위험 구간에서 마른 차선은 모두 소용돌이에 닿는다', () => {
  const course = createCourse('choco-swamp');
  const mud = course.platforms.filter(p => p.type === 'mud');
  const vortices = course.obstacles.filter(o => o.type === 'vortex');
  assert.equal(mud.length, 5);
  for (const [i, patch] of mud.entries()) {
    const [start, end] = course.path.slice(i, i + 2);
    const alongZ = start.x === end.x, length = alongZ ? patch.d : patch.w;
    for (let along = -length / 2; along <= length / 2; along += .25) {
      let dry = 0, soft = 0;
      for (let across = -7; across <= 7; across += .25) {
        const x = alongZ ? start.x + across : patch.x + along;
        const z = alongZ ? patch.z + along : start.z + across;
        const surface = supportAt(course, x, z, 0);
        assert.ok(surface);
        if (surface.type === 'mud') soft++;
        else {
          dry++;
          assert.ok(Math.hypot(x - vortices[i].x, z - vortices[i].z) < vortices[i].w / 2, JSON.stringify({ i, x, z }));
        }
      }
      assert.ok(dry && soft);
    }
  }
  const result = driveCourse(course.id, { keepObstacles:true });
  assert.ok(result.finished && result.falls === 0, JSON.stringify(result));
});

test('폭풍 섬: 공전 선풍기는 위치에 맞게 안쪽으로 밀고 같은 자리가 바람에 들었다 빠진다', () => {
  const course = createCourse('storm-island'), [fan] = course.obstacles;
  course.obstacles = [fan];
  const sample = (x, z, time) => {
    const player = Object.assign(createRacer(), { x, z });
    stepPlayers([player], [{}], course, time, tick);
    return player;
  };
  for (const time of [3, 6, 9, 12]) {
    const pose = obstaclePose(fan, time, course), peer = createCourse(course.id, 'survival', 29);
    assert.deepEqual(pose, obstaclePose(peer.obstacles[0], time, peer));
    assert.ok(Math.abs(Math.hypot(pose.x, pose.z - 6) - 20) < 1e-9);
    const { vx, vz } = sample(0, 6, time);
    assert.ok(Math.hypot(vx, vz) > .5);
    assert.ok(Math.hypot(vx / Math.hypot(vx, vz) - Math.sin(pose.rotation), vz / Math.hypot(vx, vz) - Math.cos(pose.rotation)) < 1e-9);
  }
  assert.equal(sample(5, 6, 6).vz, 0);
  assert.ok(sample(5, 6, 3).vx < -1);
});

test('폭풍 섬: 후반에도 숨을 발판이 남고 조작하면 60초를 버틸 수 있다', () => {
  const course = createCourse('storm-island'), center = course.platforms.find(p => p.x === 0 && p.z === 6);
  assert.equal(platformTiming(center, 40, course.collapsed).warning, true);
  assert.equal(platformTiming(center, 42, course.collapsed).active, false);
  assert.equal(platformTiming(center, 44, course.collapsed).active, true);
  assert.equal(course.platforms.filter(p => platformTiming(p, 52, course.collapsed).active).length, 6);
  const rider = createRacer(0, 1);
  for (let i = 1; i <= 60 * 90; i++) {
    stepPlayers([rider], [{ x:1.25 * (-4.8 - rider.x) - .25 * rider.vx, z:1.25 * (10.8 - rider.z) - .25 * rider.vz }], course, i * tick, tick);
  }
  assert.ok(rider.grounded && !rider.eliminated);
  for (const [x, z] of [[0, 6], [-4.8, 10.8], [4.8, 1.2]]) {
    const idle = Object.assign(createRacer(), { x, z });
    for (let i = 1; i <= 60 * 90 && !idle.eliminated; i++) stepPlayers([idle], [{}], course, i * tick, tick);
    assert.ok(idle.eliminated, JSON.stringify({ x, z }));
  }
});

test('소용돌이 만: 6초에 선착장을 예고하고 8초에 잠기며 모든 출발 칸에서 건널 수 있다', () => {
  const course = createCourse('whirlpool-bay'), dock = course.platforms.filter(p => p.z < 12);
  assert.equal(dock.length, 9);
  for (const tile of dock) {
    assert.equal(platformTiming(tile, 5.99).warning, false);
    assert.equal(platformTiming(tile, 6).warning, true);
    assert.equal(platformTiming(tile, 8).active, false);
  }
  for (let slot = 0; slot < 30; slot++) {
    const rider = createRacer(slot), targetX = rider.x < 0 ? -5 : 5;
    let reached = false;
    for (let i = 1; i <= 8 * 90; i++) {
      stepPlayers([rider], [{ x:.5 * (targetX - rider.x) - .16 * rider.vx, z:.45 * (15 - rider.z) - .15 * rider.vz }], course, i * tick, tick);
      reached ||= rider.grounded && rider.z > 13 && !dock.some(p => p.id === rider.supportId);
    }
    assert.ok(reached && !rider.eliminated, String(slot));
  }
});

test('물결 징검마당과 신호등 광장: 발판 이음새에서도 잠길 때 이동해야 한다', () => {
  for (const [id, x, z] of [['tide-tiles', 7.2, 13.2], ['signal-square', 9.6, 15.6]]) {
    const course = createCourse(id);
    for (const offset of [-.1, 0, .1]) {
      const racer = Object.assign(createRacer(), { x:x + offset, z:z + offset });
      const tile = supportAt(course, racer.x, racer.z, 0);
      assert.ok(tile);
      for (let i = 1; i <= 60 * 90 && !racer.eliminated; i++) {
        const time = i * tick;
        assert.equal(supportAt(course, racer.x, racer.z, time)?.id,
          platformTiming(tile, time, course.collapsed, course.seed).active ? tile.id : undefined);
        stepPlayers([racer], [{}], course, time, tick);
      }
      assert.ok(racer.eliminated, JSON.stringify({ id, offset }));
    }
  }
});

test('빙글빙글 시티 생존: 정중앙에 정지해도 범퍼가 지나가 밀어낸다', () => {
  const course = createCourse('spin-city', 'survival');
  const bumper = course.obstacles.find(o => o.type === 'bumper');
  assert.ok(bumper);
  course.obstacles = [bumper];
  const racer = Object.assign(createRacer(), { x:0, z:6, y:course.platforms[0].y });
  for (let i = 1; i <= 6 * 90 && racer.hitCooldown === 0; i++) stepPlayers([racer], [{}], course, i * tick, tick);
  assert.ok(racer.hitCooldown > 0 && Math.hypot(racer.vx, racer.vz) > 10);
  assert.equal(createCourse('spin-city').obstacles.some(o => o.type === 'bumper'), false);
  const full = createCourse('spin-city', 'survival');
  const idle = Object.assign(createRacer(), { x:0, z:6, y:full.platforms[0].y });
  for (let i = 1; i <= 60 * 90 && !idle.eliminated; i++) stepPlayers([idle], [{}], full, i * tick, tick);
  assert.ok(idle.eliminated);
});

test('아이스 익스프레스: 두 통나무는 빙판 양끝까지 닿고 장애물을 켜도 완주할 수 있다', () => {
  const course = createCourse('ice-express');
  const logs = course.obstacles.filter(o => o.type === 'log');
  assert.equal(logs.length, 2);
  for (const log of logs) {
    for (const offset of [-7.45, 7.45]) {
      const racer = Object.assign(createRacer(), { x:log.x + offset, z:log.z });
      assert.equal(supportAt(course, racer.x, racer.z, 0).type, 'ice');
      const time = (2 * Math.PI - log.phase) / log.speed;
      stepPlayers([racer], [{}], course, time, tick);
      assert.ok(racer.hitCooldown > 0, JSON.stringify({ log, offset }));
    }
  }
  const result = driveCourse(course.id, { keepObstacles:true });
  assert.ok(result.finished && result.falls === 0, JSON.stringify(result));
});

test('용암 피라미드: 모든 뗏목에 범퍼를 피할 자리가 남지만 같은 자리에 계속 설 수는 없다', () => {
  const course = createCourse('lava-rise');
  for (const raft of course.rafts) {
    const bumpers = course.obstacles.filter(o => o.raftId === raft.id);
    assert.equal(bumpers.length, 2);
    const points = [-.95, 0, .95].flatMap(x => [-.95, 0, .95].map(z => ({ x:raft.x + x * raft.w / 2, z:raft.z + z * raft.d / 2 })));
    const covered = new Set();
    for (let time = 32.4; time < 32.4 + 2 * Math.PI / .7; time += .05) {
      const poses = bumpers.map(o => ({ ...obstaclePose(o, time, course), radius:o.w / 2 + PHYSICS.bodyRadius }));
      const hit = points.filter(p => poses.some(o => Math.hypot(p.x-o.x, p.z-o.z) < o.radius));
      assert.ok(hit.length < points.length);
      hit.forEach(p => covered.add(p));
    }
    assert.equal(covered.size, points.length);
  }
});

test('젤리 정원: 물줄기는 접선 방향으로 밀고 바닥이 없는 쪽에서는 세기가 줄어든다', () => {
  const course = createCourse('jelly-garden'), spray = course.obstacles.find(o => o.type === 'sprinkler');
  const exposed = Object.assign(createRacer(), { x: spray.x + 5, z: spray.z });
  const missed = Object.assign(createRacer(), { x: exposed.x, z: exposed.z + 2 });
  stepPlayers([exposed, missed], [{}, {}], course, 0, tick);
  assert.ok(exposed.vz < -.1 && exposed.vz > -.3 && exposed.vy > 0);
  assert.equal(exposed.vx, 0);
  assert.equal(missed.vz, 0);

  const edge = Object.assign(createRacer(), { x: spray.x + 5, z: 46.1 });
  const facing = Math.atan2(spray.z - edge.z, edge.x - spray.x) / spray.speed;
  stepPlayers([edge], [{}], course, facing, tick);
  assert.ok(edge.grounded && Math.hypot(edge.vx, edge.vz) < .001);
});

test('젤리 정원: 같은 물줄기 위라도 회전된 울타리 상자 너머에서는 힘을 받지 않는다', () => {
  const course = createCourse('jelly-garden'), spray = course.obstacles.find(o => o.type === 'sprinkler');
  const near = Object.assign(createRacer(), { x: -5, z: 51 });
  const covered = Object.assign(createRacer(), { x: -8.5, z: 47.5 });
  const facing = 3 * Math.PI / 4 / spray.speed;
  assert.equal(sprinklerShieldFraction(spray, near.x, near.z), 1);
  assert.ok(sprinklerShieldFraction(spray, covered.x, covered.z) < 1);
  stepPlayers([near, covered], [{}, {}], course, facing, tick);
  assert.ok(near.vx < 0 && near.vz > 0 && near.vy > 0);
  assert.deepEqual([covered.vx, covered.vy, covered.vz], [0, 0, 0]);
  assert.deepEqual(course.collapsed, {});
});

const festival = () => createCourse('door-festival');
const doorPads = course => course.door.switchIds.map(id => course.platforms.find(pad => pad.id === id));
const onPad = (pad, index = 0) => Object.assign(createRacer(index), { x: pad.x, y: pad.y, z: pad.z });

test('문 열려라 축제: 발판 두 개를 동시에 밟아도 한 번만 돌고 비웠다 밟아야 다시 돈다', () => {
  const course = festival(), { door } = course, [front, back] = doorPads(course);
  const players = [onPad(back, 1), onPad(front)];
  const count = () => course.collapsed[door.pivotId];
  const pose = time => turnDoorState(door, time, course.collapsed);
  stepPlayers(players, [{}, {}], course, 1, tick);
  assert.equal(count(), 1);
  assert.equal(course.collapsed[front.id], 1);
  assert.equal(course.collapsed[back.id], undefined);
  assert.ok(pose(2.49).warning && pose(2.49).direction < 0);
  assert.equal(pose(2.49).rotation, Math.PI / 2);
  assert.ok(!pose(2.5).warning);
  assert.ok(Math.abs(pose(3.25).rotation - Math.PI / 4) < 1e-10);
  assert.equal(pose(4).rotation, 0);
  assert.equal(pose(4).cooldown, 6);

  stepPlayers([], [], course, 5, tick);
  stepPlayers(players, [{}, {}], course, 6, tick);
  for (let frame = 1; frame <= 450; frame++) stepPlayers(players, [{}, {}], course, 6 + frame * tick, tick);
  assert.equal(count(), 1);
  assert.equal(pose(1 + DOOR_LOCKOUT).cooldown, 0);
  stepPlayers([], [], course, 12, tick);
  stepPlayers([players[0]], [{}], course, 13, tick);
  assert.equal(count(), 2);
  assert.equal(course.collapsed[back.id], 13);
  assert.ok(pose(13).warning && pose(13).direction > 0);
  assert.equal(pose(13).rotation, 0);
  assert.equal(pose(16).rotation, Math.PI / 2);
  const next = festival();
  assert.deepEqual(next.collapsed, { [next.door.pivotId]: 0 });
  assert.equal(next._buttonOccupied, undefined);
});

test('문 열려라 축제: 회전 날개가 참가자를 면 법선으로 밀고 끼임을 풀어 준다', () => {
  const course = festival(), { door } = course, [pad] = doorPads(course);
  stepPlayers([onPad(pad)], [{}], course, 1, tick);
  const time = 3.25, { rotation } = obstaclePose(door, time, course);
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  const player = Object.assign(createRacer(), { x: door.x + 5 * cos + .65 * sin, z: door.z - 5 * sin + .65 * cos });
  const { x, z } = player;
  stepPlayers([player], [{}], course, time, tick);
  assert.ok((player.x - x) * sin + (player.z - z) * cos > .3);
  assert.ok(Math.abs((player.x - x) * cos - (player.z - z) * sin) < 1e-10);
  assert.ok(player.vx * sin + player.vz * cos > 2);
  for (let frame = 1; frame <= 90; frame++) stepPlayers([player], [{}], course, time + frame * tick, tick);
  assert.ok(Math.abs(player.z - door.z) > 1 && player.grounded && !player.fallCount);
});

test('문 열려라 축제: 열린 중앙길, 기존 왼쪽길, 옆 연결로와 발판으로 연 지름길을 완주한다', () => {
  const normal = driveCourse('door-festival', { keepObstacles: true });
  const middle = driveCourse('door-festival', { keepObstacles: true, doorRoute: 'middle' });
  const switched = driveCourse('door-festival', { keepObstacles: true, doorRoute: 'switch' });
  const alley = driveCourse('door-festival', { keepObstacles: true, doorRoute: 'alley' });
  for (const drive of [normal, middle, switched, alley]) assert.ok(drive.finished && !drive.falls && drive.checkpoint === 1, JSON.stringify(drive));
  assert.ok(Number(middle.time) < Number(normal.time));
  assert.ok(switched.pressedAt > 1 + DOOR_LOCKOUT);

  for (const closed of [false, true]) {
    const course = festival();
    if (closed) stepPlayers([onPad(doorPads(course)[0])], [{}], course, 1, tick);
    const player = Object.assign(createRacer(), { x: 0, z: 38.5 });
    for (let frame = 1; frame <= 180; frame++) {
      stepPlayers([player], [closed ? { z: 1 } : { x: -1 }], course, 5 + frame * tick, tick);
    }
    if (closed) assert.ok(player.z < course.door.z && player.z > course.door.z - 1.1);
    else assert.ok(player.x > course.door.x && player.x < course.door.x + 1.1);
    assert.equal(player.fallCount, 0);
  }
});

test('젤리 정원: 스프링클러와 기존 장애물을 켜고 번호 깃발을 모두 지나 완주한다', () => {
  const drive = driveCourse('jelly-garden', { keepObstacles: true });
  assert.ok(drive.finished && drive.checkpoint === 4 && !drive.falls, JSON.stringify(drive));
});

test('두 장치의 각도와 회전문 예고 상태는 패킷 왕복 후 일치하고 같은 값은 델타에서 빠진다', () => {
  for (const [id, type] of [['jelly-garden', 'sprinkler'], ['door-festival', 'turn-door']]) {
    const server = createCourse(id), client = createCourse(id);
    const device = server.obstacles.find(o => o.type === type), peer = client.obstacles.find(o => o.type === type);
    const encoder = new StateEncoder(), decoder = new StateDecoder(), epoch = 2345;
    decoder.setRoom({ startsAt: epoch, players: [] });
    const pack = (time, now) => encoder.encode({ epoch, time, players: [], collapsed: server.collapsed }, null, { now });
    if (server.door) stepPlayers([onPad(doorPads(server)[0])], [{}], server, 1.0234, tick);
    const start = server.door ? server.collapsed[device.switchIds[0]] : 1.0234;
    for (const [i, phase] of [0, 1.49, 1.5, 2.25, 3, 8.999, 9].entries()) {
      const time = start + phase, packet = pack(time, i * 400), received = decoder.decode(packet);
      client.collapsed = received.collapsed;
      assert.deepEqual(obstaclePose(peer, received.time, client), obstaclePose(device, time, server));
      assert.deepEqual(client.collapsed, server.collapsed);
      if (i === 1) assert.equal(new DataView(packet.buffer).getUint16(4, true), 0);
    }
  }
});

test('젤리 정원과 문 열려라 축제에서 30명이 60초 무작위로 움직여도 상태는 유한하다', () => {
  for (const id of ['jelly-garden', 'door-festival']) {
    const course = createCourse(id);
    const device = course.door || course.obstacles.find(o => o.type === 'sprinkler');
    let seed = 176;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const players = Array.from({ length: 30 }, (_, i) => Object.assign(createRacer(i), {
      x: device.x + 1 + (i % 6) * .7, z: device.z + (Math.floor(i / 6) - 2) * 1.5,
    }));
    if (course.door) doorPads(course).forEach((pad, index) => Object.assign(players[index], { x: pad.x, y: pad.y, z: pad.z }));
    for (let frame = 1; frame <= 60 * 30; frame++) {
      const inputs = players.map(() => ({ x: random() * 2 - 1, z: random() * 2 - 1, jump: random() < .08, dive: random() < .04 }));
      const time = frame / 30;
      stepPlayers(players, inputs, course, time, 1 / 30);
      assert.ok(players.every(p => [p.x, p.y, p.z, p.vx, p.vy, p.vz].every(Number.isFinite)), id);
      assert.ok(Number.isFinite(obstaclePose(device, time, course).rotation), id);
      assert.ok(Object.values(course.collapsed).every(Number.isFinite), id);
    }
  }
});

test('왕관 대소동: 양쪽 연결은 예고 때 흔들리고 1.5초에 걸쳐 90도 돈다', () => {
  const course = createCourse('chaos-crown'), { crownBridge: bridge } = course;
  const state = time => platformPose(bridge, time);
  assert.equal(state(0).rotation, 0);
  assert.equal(state(4.99).warning, false);
  assert.equal(state(5).warning, true);
  assert.ok(Math.abs(state(5.18).rotation) > .001);
  assert.ok(Math.abs(state(6.49).rotation) < .025);
  assert.equal(state(6.5).warning, false);
  assert.equal(state(6.5).turning, true);
  assert.equal(state(6.5).rotation, 0);
  assert.equal(state(7.25).rotation, -Math.PI / 4);
  assert.equal(state(8).rotation, -Math.PI / 2);
  assert.equal(state(8).turning, false);
  assert.equal(state(9.99).warning, false);
  assert.equal(state(10).warning, true);
  assert.ok(Math.abs(state(10.18).rotation + Math.PI / 2) > .001);
  assert.equal(state(12.25).rotation, -Math.PI / 4);
  assert.deepEqual(state(13), state(0));
  assert.deepEqual(course.collapsed, {});
});

test('왕관 대소동: 다리가 탑승자를 옮기고 양옆에 닿으며 추락하면 마지막 깃발로 돌아간다', () => {
  const course = createCourse('chaos-crown'), bridge = course.crownBridge;
  const rider = Object.assign(createRacer(), { x:bridge.x, z:bridge.z + 4, y:bridge.y, supportId:bridge.id });
  for (let i = 1; i <= 135; i++) {
    stepPlayers([rider], [{}], course, 6.5 + i * tick, tick);
    assert.ok(rider.grounded && rider.supportId === bridge.id);
    assert.equal(rider.y, bridge.y);
  }
  assert.ok(Math.hypot(rider.x - (bridge.x - 4), rider.z - bridge.z) < 1e-9);
  // 옆 연결 상태에서는 동쪽 받침에서 서쪽 계단까지 건너갈 수 있습니다.
  const east = Object.assign(createRacer(), { x:31.5, z:bridge.z, y:bridge.y });
  for (let i = 1; i <= 171; i++) stepPlayers([east], [{ x:-1 }], course, 8 + i * tick, tick);
  assert.ok(east.grounded && east.x < 15 && east.x > 9 && !east.fallCount);

  const last = course.checkpoints.at(-1);
  const falling = Object.assign(createRacer(), { x:23, y:8, z:40.3, vz:-10, checkpoint:last.index });
  for (let i = 1; i <= 180 && !falling.fallCount; i++) stepPlayers([falling], [{ z:-1 }], course, 8 + i * tick, tick);
  assert.equal(falling.fallCount, 1);
  assert.equal(falling.checkpoint, last.index);
  assert.deepEqual([falling.x, falling.y, falling.z], [last.x, last.y + .15, last.z]);
  assert.deepEqual(course.finish, { x:23, y:8, z:20, radius:4 });
});

test('왕관 대소동: 한 주기 안의 어느 출발 시각에도 계단과 다리로 완주한다', () => {
  for (let step = 0; step < 26; step++) {
    const options = { startAt:step / 2, fromLastFlag:true, keepObstacles:true };
    const stairs = driveCourse('chaos-crown', options);
    const bridge = driveCourse('chaos-crown', { ...options, crownRoute:'bridge' });
    for (const drive of [stairs, bridge]) {
      assert.ok(drive.finished && drive.falls === 0 && drive.checkpoint === 5, JSON.stringify({ options, drive }));
    }
    assert.ok(stairs.jumps > 0 && !stairs.rodeBridge);
    assert.ok(bridge.rodeBridge);
  }
  const full = driveCourse('chaos-crown', { crownRoute:'bridge', keepFans:true });
  assert.ok(full.finished && full.rodeBridge && full.falls === 0, JSON.stringify(full));
});

const lavaStart = 55;
function raftCrowd(course, raft, count, time = lavaStart) {
  const height = platformPose(raft, time, course.collapsed, course).y;
  return Array.from({ length:count }, (_, i) => {
    const across = (i % 3 - 1) * 1.7, along = -4.5 + Math.floor(i / 3) * 1.7;
    return Object.assign(createRacer(i), {
      x:raft.x + (raft.w > raft.d ? along : across), y:height,
      z:raft.z + (raft.w > raft.d ? across : along), supportId:raft.id,
    });
  });
}

test('용암 피라미드: 같은 뗏목에서 뛰어오른 주자도 인원에 넣고 정원 초과 예고 후 무게에 따라 가라앉다가 복구한다', () => {
  const course = createCourse('lava-rise'), [raft, empty] = course.rafts;
  course.obstacles = [];
  const riders = raftCrowd(course, raft, 4), state = () => raftState(raft, course.collapsed);
  const step = (frame, players, inputs = players.map(() => ({}))) => stepPlayers(players, inputs, course, lavaStart + frame * tick, tick);
  step(1, riders, [{}, {}, {}, { jump:true }]);
  assert.deepEqual(state(), { depth:0, count:4, overloaded:true });
  for (let i = 2; i <= 180; i++) step(i, riders.slice(0, 3));
  assert.deepEqual(state(), { depth:0, count:3, overloaded:false });
  Object.assign(riders[3], { y:riders[0].y, vy:0, grounded:true });
  let depth = 0;
  for (let i = 181; i <= 360; i++) {
    step(i, riders);
    const next = state();
    assert.equal(next.count, 4);
    assert.equal(next.overloaded, true);
    if (i <= 243) assert.equal(next.depth, 0);
    assert.ok(next.depth >= depth && !riders.some(p => p.eliminated));
    depth = next.depth;
  }
  assert.ok(Math.abs(depth - .15) < .01);
  assert.deepEqual(raftState(empty, course.collapsed), { depth:0, count:0, overloaded:false });
  const fifth = raftCrowd(course, raft, 5).at(-1);
  fifth.y = riders[0].y;
  for (let i = 361; i <= 450; i++) step(i, [...riders, fifth]);
  assert.equal(state().count, 5);
  depth = state().depth;
  assert.ok(Math.abs(depth - .33) < .01);
  for (let i = 451; i <= 630; i++) {
    step(i, riders.slice(0, 3));
    assert.ok(state().depth <= depth);
    depth = state().depth;
  }
  assert.deepEqual(state(), { depth:0, count:3, overloaded:false });
  const reset = createCourse('lava-rise');
  assert.equal(reset._raftMotion, undefined);
  assert.deepEqual(raftState(reset.rafts[0], reset.collapsed), { depth:0, count:0, overloaded:false });
});

test('용암 피라미드: 과적이어도 4초 넘게 피할 시간이 있고 용암 판정과 최대 깊이를 지킨다', () => {
  const course = createCourse('lava-rise'), [raft] = course.rafts;
  course.obstacles = [];
  const riders = raftCrowd(course, raft, 9), inputs = riders.map(() => ({}));
  for (let i = 1; i <= 450 && !riders[0].eliminated; i++) stepPlayers(riders, inputs, course, lavaStart + i * tick, tick);
  assert.ok(riders.every(p => p.eliminated && p.eliminatedAt - lavaStart >= 4 && p.y < floodLevel(course, p.eliminatedAt)));
  assert.equal(course.collapsed[raft.loadKey], 0);

  // 여유 높이를 늘려 용암에 닿기 전에 물리 상한까지 관찰합니다.
  const deep = createCourse('lava-rise'), [tall] = deep.rafts;
  deep.obstacles = [];
  tall.clearance = 1.35;
  const crowd = raftCrowd(deep, tall, 9);
  for (let i = 1; i <= 900; i++) {
    stepPlayers(crowd, inputs, deep, lavaStart + i * tick, tick);
    assert.ok(deep.collapsed[tall.id] <= Math.fround(RAFT_MAX_DEPTH));
  }
  assert.equal(deep.collapsed[tall.id], Math.fround(RAFT_MAX_DEPTH));
  assert.ok(crowd.every(p => p.grounded && !p.eliminated));
});

test('새 장치의 각도와 뗏목·범퍼 높이 및 정원은 패킷 왕복 후 일치한다', () => {
  const epoch = 8756;
  for (const id of ['chaos-crown', 'lava-rise']) {
    const server = createCourse(id), client = createCourse(id);
    const encoder = new StateEncoder(), decoder = new StateDecoder();
    decoder.setRoom({ startsAt:epoch, players:[] });
    const transfer = (time, now) => {
      const packet = encoder.encode({ epoch, time, players:[], collapsed:server.collapsed }, null, { now });
      const received = decoder.decode(packet);
      client.collapsed = received.collapsed;
      return { received, tileCount:new DataView(packet.buffer).getUint16(4, true) };
    };
    if (server.crownBridge) {
      for (const [i, time] of [4.994, 5.178, 6.51, 7.348, 8, 12.47, 13].entries()) {
        const { received, tileCount } = transfer(time, i * 350);
        assert.equal(tileCount, 0);
        assert.deepEqual(crownBridgeState(received.time), crownBridgeState(time));
        assert.deepEqual(platformPose(client.crownBridge, received.time), platformPose(server.crownBridge, time));
      }
    } else {
      const [raft] = server.rafts, [peer] = client.rafts;
      const bumper = server.obstacles.find(o => o.raftId === raft.id);
      server.obstacles = [];
      const time = 30.003, riders = raftCrowd(server, raft, 4, time);
      const step = i => stepPlayers(riders, [{}, {}, {}, {}], server, time + i * tick, tick);
      transfer(time, 0);
      step(1);
      assert.equal(transfer(time + tick, 350).tileCount, 1);
      step(2);
      assert.equal(transfer(time + 2 * tick, 700).tileCount, 0);
      for (let i = 3; i <= 180; i++) step(i);
      const sample = time + 180 * tick, { received, tileCount } = transfer(sample, 1050);
      assert.equal(tileCount, 1);
      assert.ok(client.collapsed[raft.id] > 0);
      assert.deepEqual(raftState(peer, client.collapsed), raftState(raft, server.collapsed));
      const height = platformPose(raft, sample, server.collapsed, server).y;
      assert.equal(platformPose(peer, received.time, client.collapsed, client).y, height);
      assert.equal(obstaclePose(bumper, received.time, client).y, height);
      assert.equal(obstaclePose(bumper, sample, server).y, height);
    }
  }
});

test('왕관 대소동과 용암 피라미드에서 30명이 1800프레임 움직여도 값이 유한하다', () => {
  let seed = 232;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (const id of ['chaos-crown', 'lava-rise']) {
    const course = createCourse(id), start = course.rafts ? 23 : 0;
    const players = course.rafts
      ? course.rafts.flatMap((raft, index) => raftCrowd(course, raft, index < 2 ? 8 : 7, start))
      : Array.from({ length:30 }, (_, i) => Object.assign(createRacer(i), {
        x:23 + (i % 3 - 1) * 1.55, y:8, z:25.6 + Math.floor(i / 3) * 1.5, checkpoint:5,
      }));
    for (let frame = 1; frame <= 1800; frame++) {
      const time = start + frame / 30;
      const inputs = players.map(() => ({ x:random() * 2 - 1, z:random() * 2 - 1, jump:random() < .08, dive:random() < .04 }));
      stepPlayers(players, inputs, course, time, 1 / 30);
      assert.ok(players.every(p => [p.x, p.y, p.z, p.vx, p.vy, p.vz].every(Number.isFinite)), id);
      assert.ok(Object.values(course.collapsed).every(Number.isFinite), id);
      if (course.crownBridge) assert.ok(Number.isFinite(crownBridgeState(time).rotation));
    }
  }
});

test('통나무 호수: 같은 시간에 같은 변을 예고하고 파도는 뗏목을 0.8초간 기울인다', () => {
  const course = createCourse('log-lake'), { logWave } = course;
  const pose = time => logWavePose(logWave, time);
  const first = course.platforms.find(tile => tile.x === 9.6 && tile.z === 6);
  const next = course.platforms.find(tile => tile.x === 4.8 && tile.z === 6);
  assert.equal(pose(6.24), null);
  assert.equal(pose(6.25).warning, true);
  assert.ok(pose(7.55).logY < pose(6.25).logY);
  assert.equal(logWaveTilt(first, pose(7.74)), 0);
  assert.deepEqual([pose(7.75).x, pose(7.75).z, pose(7.75).warning], [14, 6, false]);
  assert.equal(pose(7.75).logY - 1.15, logWave.waterY);
  assert.deepEqual([pose(8.75).x, pose(8.75).z], [6.5, 6]);
  assert.equal(pose(8.75).logVisible, false);

  const arrival = 7.75 + (14 - 12) / 7.5;
  assert.equal(logWaveTilt(first, pose(arrival - .001)), 0);
  assert.ok(logWaveTilt(first, pose(arrival + .4)) > .1999);
  assert.equal(logWaveTilt(next, pose(arrival + .4)), 0);
  assert.equal(logWaveTilt(first, pose(arrival + .801)), 0);
  assert.ok(logWaveTilt(next, pose(arrival + .801)) > 0);
  assert.equal(pose(11.49), null);
  const drops = [7.75, 19.45, 31.1, 42.6].map(time => pose(time + .01));
  assert.deepEqual(drops.map(({ dropX, dropZ }) => [dropX, dropZ]), [[14,6], [0,-8], [0,20], [-14,6]]);
  for (const time of [6.25, 7.73, 8.316, 19.521, 57.898, 95.074]) {
    assert.deepEqual(logWavePose(createCourse('log-lake', 'survival', 987).logWave, time), pose(time));
  }
});

test('통나무 호수: 접지한 주자만 밀리고 보호 시간에는 힘을 받지 않는다', () => {
  const course = createCourse('log-lake');
  course.obstacles = [];
  const grounded = Object.assign(createRacer(), { x:9.6, z:6 });
  const airborne = Object.assign(createRacer(), { x:9.6, z:1.2, y:1, grounded:false });
  const protectedRacer = { ...grounded };
  const time = 8.416;
  stepPlayers([grounded, airborne], [{}, {}], course, time, tick);
  assert.ok(grounded.grounded && grounded.vx < -.5 && grounded.vz === 0);
  assert.ok(!airborne.grounded && airborne.vx === 0 && airborne.vz === 0);
  const sheltered = { ...course, physics:{ ...PHYSICS, survivalGrace:time + .1 } };
  stepPlayers([protectedRacer], [{}], sheltered, time, tick);
  assert.equal(protectedRacer.vx, 0);
  assert.deepEqual(course.collapsed, {});
});

test('통나무 호수: 바깥 줄에서 점프로 파도를 넘거나 반대 입력으로 지난 줄에 간다', () => {
  const course = createCourse('log-lake');
  const run = (x, input) => {
    const player = Object.assign(createRacer(), { x, z:1.2 });
    for (let frame = 1; frame <= 99; frame++) {
      stepPlayers([player], [input(frame)], course, 10.55 + frame * tick, tick);
    }
    return player;
  };
  const center = run(-9.6, () => ({}));
  const edge = run(-11.2, () => ({}));
  const jumper = run(-11.2, frame => ({ jump:frame === 1 }));
  const counter = run(-11.2, () => ({ x:.4 }));
  assert.ok(center.grounded && center.x < -10.8 && center.x > -12);
  assert.ok(edge.eliminated);
  assert.ok(jumper.grounded && !jumper.eliminated && jumper.jumpCount === 1 && Math.abs(jumper.x + 11.2) < .01);
  assert.ok(counter.grounded && !counter.eliminated && counter.x > -8.5);
});

test('통나무 호수: 300초 동안 강한 파도와 평행 통나무가 같은 줄을 덮지 않고 피할 뗏목이 남는다', () => {
  const course = createCourse('log-lake');
  for (let frame = 0; frame < 300 * 90; frame++) {
    const time = frame * tick, wave = logWavePose(course.logWave, time);
    if (!wave || wave.warning) continue;
    const logs = course.obstacles.map(log => ({ ...log, ...obstaclePose(log, time, course) }));
    const parallel = logs.find(log => log.axis === (wave.dx ? 'x' : 'z'));
    const axis = parallel.axis, width = axis === 'x' ? 'w' : 'd';
    let safe = 0, hasSharedRow = false;
    for (const tile of course.platforms) {
      const tilt = logWaveTilt(tile, wave);
      if (tilt > .1 && Math.abs(tile[axis] - parallel[axis]) < (tile[width] + parallel[width]) / 2 + PHYSICS.bodyRadius) hasSharedRow = true;
      if (!tilt && logs.every(log => Math.abs(tile.x - log.x) >= log.w / 2 + PHYSICS.bodyRadius || Math.abs(tile.z - log.z) >= log.d / 2 + PHYSICS.bodyRadius)) safe++;
    }
    assert.ok(!hasSharedRow && safe >= 8, JSON.stringify({ time, safe, hasSharedRow }));
  }
});

test('통나무 호수: 패킷에 장치 상태를 넣지 않아도 예고·낙하·파도와 기울기가 화면과 일치한다', () => {
  const server = createCourse('log-lake');
  const scene = Object.assign(Object.create(GameScene.prototype), {
    course:createCourse('log-lake', 'survival', 763), content:new THREE.Group(), players:new Map(), materials:new Map(),
    geometries:{ box:new THREE.BoxGeometry(), cylinder:new THREE.CylinderGeometry() }, label:() => new THREE.Sprite(),
    camera:new THREE.PerspectiveCamera(48, 390 / 700, .1, 280),
  });
  scene.camera.position.set(0,18,-9);
  scene.camera.lookAt(0,.8,7);
  scene.buildLogWave();
  const encoder = new StateEncoder(), decoder = new StateDecoder(), epoch = 4256;
  decoder.setRoom({ startsAt:epoch, players:[] });
  const phases = [6.249, 6.25, 7.713, 7.75, 8.3, 8.416, 11.49, 18.3, 30.2, 41.9, 43.314, 92.183];
  for (const [i, time] of phases.entries()) {
    const packet = encoder.encode({ epoch, time, players:[], collapsed:server.collapsed }, null, { now:i * 350 });
    scene.updateState(decoder.decode(packet));
    assert.equal(new DataView(packet.buffer).getUint16(4, true), 0);
    const expected = logWavePose(server.logWave, time), actual = scene.animateLogWave(scene.stateTime);
    const { root, log, shadow, crest, label } = scene.logWave;
    assert.deepEqual(actual, expected);
    assert.equal(root.visible, !!expected);
    if (expected) {
      assert.equal(label.visible, expected.warning);
      assert.equal(shadow.visible, expected.warning);
      assert.equal(crest.visible, !expected.warning);
      assert.equal(log.visible, expected.logVisible);
      assert.deepEqual(log.position.toArray(), [expected.dropX, expected.logY, expected.dropZ]);
      assert.deepEqual([crest.position.x, crest.position.z], [expected.x, expected.z]);
      if (expected.warning) {
        scene.camera.updateMatrixWorld();
        const source = label.position.clone().project(scene.camera);
        scene.placeLogWaveLabel();
        const point = label.position.clone().project(scene.camera);
        assert.ok(Math.abs(point.x) <= .95 && Math.abs(point.y) <= .85);
        assert.equal(Math.sign(point.x), Math.sign(source.x));
        assert.equal(Math.sign(point.y), Math.sign(source.y));
      }
    }
    assert.deepEqual(scene.course.platforms.map(tile => logWaveTilt(tile, actual)), server.platforms.map(tile => logWaveTilt(tile, expected)));
  }
});

test('통나무 호수: 30명이 무작위로 움직이는 60초 동안 모든 좌표와 속도는 유한하다', () => {
  const course = createCourse('log-lake');
  const players = Array.from({ length:30 }, (_, index) => createRacer(index));
  let seed = 176;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  for (let frame = 1; frame <= 1800; frame++) {
    // 후반 파도에도 30명의 물리를 계속 실행하도록 탈락한 자리에는 새 주자를 넣습니다.
    for (const [index, player] of players.entries()) if (player.eliminated) players[index] = createRacer(index);
    const inputs = players.map(() => ({ x:random() * 2 - 1, z:random() * 2 - 1, jump:random() < .08, dive:random() < .04 }));
    const time = frame / 30;
    stepPlayers(players, inputs, course, time, 1 / 30);
    assert.ok(players.every(p => [p.x, p.y, p.z, p.vx, p.vy, p.vz].every(Number.isFinite)));
    const wave = logWavePose(course.logWave, time);
    if (wave) assert.ok([wave.x, wave.z, wave.logY].every(Number.isFinite));
  }
  assert.deepEqual(course.collapsed, {});
});

// 2단계 교차 검증에서 찾은 문제의 회귀 테스트입니다.
test('용암 피라미드: 과적 뗏목에서 착지마다 제자리 점프를 반복해도 함께 가라앉는다', () => {
  const course = createCourse('lava-rise'), [raft] = course.rafts;
  course.obstacles = [];
  const riders = raftCrowd(course, raft, 4);
  for (let i = 1; i <= 360; i++) stepPlayers(riders, riders.map((_, j) => ({ jump: j === 3 && i % 2 === 0 })), course, lavaStart + i * tick, tick);
  assert.ok(riders[3].jumpCount >= 3);
  assert.ok(raftState(raft, course.collapsed).depth > .1, JSON.stringify(raftState(raft, course.collapsed)));
});

test('용암 피라미드: 생존 시작 보호 시간에는 뗏목이 가라앉지 않는다', () => {
  const course = createCourse('lava-rise', 'survival'), players = Array.from({ length: 30 }, (_, i) => createRacer(i));
  for (let f = 1; f <= 270; f++) stepPlayers(players, players.map(() => ({})), course, f / 90, tick);
  assert.ok(course.rafts.every(raft => raftState(raft, course.collapsed).depth === 0));
});

test('문 열려라 축제: 도는 회전문 날개가 서 있는 사람을 코스 밖으로 쓸어내지 않는다', () => {
  const course = festival(), door = course.door, pad = course.platforms.find(p => p.id === door.switchIds[0]);
  course.collapsed = { [door.pivotId]: 1, [pad.id]: 1 };
  const p = Object.assign(createRacer(), { x: 1.35, y: 0, z: 35.4, checkpoint: 0 });
  for (let f = 1; f <= 360; f++) stepPlayers([p], [{}], course, 2.5 + f * tick, tick);
  assert.equal(p.fallCount, 0);
});

test('착지와 같은 순간 예약 점프로 떠도 팩토리 버튼과 축제 발판이 작동한다', () => {
  // 발판 0.3 위에서 떨어지며 착지 직전에 점프를 눌러, 착지한 서브스텝에 곧바로 뜨게 합니다.
  const landJump = (course, pad) => {
    const p = Object.assign(createRacer(), { x: pad.x, y: pad.y + .3, z: pad.z, vy: 0, grounded: false });
    let landedAndJumped = false;
    for (let f = 1; f <= 40; f++) {
      const before = p.jumpCount;
      stepPlayers([p], [{ jump: f === 10 }], course, 2 + f * tick, tick);
      if (p.jumpCount > before && p.touched) landedAndJumped = true;
    }
    return landedAndJumped;
  };
  const course = factory(), button = buttonOf(course);
  assert.equal(landJump(course, button), true);
  assert.ok(course.collapsed[button.id] < 4.5, '자동 예고 전에 수동 작동');
  const fest = festival(), [pad] = doorPads(fest);
  assert.equal(landJump(fest, pad), true);
  assert.equal(fest.collapsed[fest.door.pivotId], 1);
});

test('젤리 정원: 울타리에 잘린 물줄기 끝 너머의 사람은 밀리지 않는다(화면과 같은 길이)', () => {
  const course = createCourse('jelly-garden'), spray = course.obstacles.find(o => o.type === 'sprinkler');
  // 물줄기가 울타리에 가장 짧게 잘리는 시각을 찾습니다.
  let best = { reach: Infinity };
  for (let t = 0; t < 8; t += .01) { const r = sprinklerReach(spray, obstaclePose(spray, t).rotation); if (r < best.reach) best = { t, reach: r }; }
  assert.ok(best.reach < spray.w - 2);
  const rotation = obstaclePose(spray, best.t).rotation, along = (best.reach + spray.w) / 2;
  const p = Object.assign(createRacer(), { x: spray.x + along * Math.cos(rotation), z: spray.z - along * Math.sin(rotation) });
  const before = [p.vx, p.vz];
  stepPlayers([p], [{}], course, best.t, tick);
  assert.ok(Math.hypot(p.vx - before[0], p.vz - before[1]) < .05, JSON.stringify({ reach: best.reach, along, v: [p.vx, p.vz] }));
});
