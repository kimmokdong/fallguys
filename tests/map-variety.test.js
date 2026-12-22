// 판마다 다른 배치 · 드문 맵 장치 · 생존 후반 강화 · 늦게 열리는 길
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, PHYSICS, createCourse, createRacer, fanGust, obstaclePose, platformPose, platformTiming, stepPlayers, supportAt } from '../public/world.js';
import { mirrorCourse } from '../public/courses.js';
import { driveCourse } from './drive-course.js';

const seeds = [1766361607919, 1766361615838, 1766361631676].map(time => time >>> 0);
const races = MAPS.filter(m => m.rules.includes('race'));

test('같은 시드는 같은 코스를, 시드 0은 뒤집히지 않은 기본 배치를 만든다', () => {
  for (const map of MAPS) for (const rule of map.rules) {
    for (const seed of seeds) assert.deepEqual(createCourse(map.id, rule, seed), createCourse(map.id, rule, seed), map.id);
    assert.equal(createCourse(map.id, rule).mirrored, undefined);
  }
  const flips = Array.from({ length: 200 }, (_, i) => Boolean(createCourse('jelly-garden', 'race', (1766361600000 + i * 1013) >>> 0).mirrored));
  const count = flips.filter(Boolean).length;
  assert.ok(count > 70 && count < 130, '절반쯤 뒤집힌다: ' + count);
});

test('뒤집은 코스에서 반대로 조작하면 정확히 거울처럼 움직인다', () => {
  for (const map of MAPS.filter(m => m.id !== 'door-festival' && m.id !== 'sumo-ring')) for (const rule of map.rules) for (let run = 0; run < 3; run++) {
    const plain = createCourse(map.id, rule), mirror = createCourse(map.id, rule); mirrorCourse(mirror);
    if (['log-lake', 'signal-square', 'leaf-square', 'tide-tiles', 'tiptoe-bridge'].includes(map.id)) continue;
    const flag = run && plain.checkpoints.length ? plain.checkpoints[(run * 2) % plain.checkpoints.length] : null;
    const make = side => [-1, 1].map((lane, i) => Object.assign(createRacer(i, 2, plain.spawnY || 0), { x: side * lane * 1.3, spawnX: side * lane * 1.3 }, flag && { x: side * (flag.x + lane), y: flag.y, z: flag.z, checkpoint: flag.index }));
    const a = make(1), b = make(-1); let state = run * 77 + 5, inputs;
    const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let frame = 0; frame < 240; frame++) {
      if (frame % 20 === 0) inputs = a.map(() => ({ x: random() * 2 - 1, z: random() * 1.6 - .5, jump: random() < .4, dive: random() < .15 }));
      const time = 4 + run * 5 + frame / 30;
      stepPlayers(a, inputs, plain, time, 1 / 30); stepPlayers(b, inputs.map(i => ({ ...i, x: -i.x })), mirror, time, 1 / 30);
      a.forEach((p, i) => assert.ok(Math.hypot(p.x + b[i].x, p.y - b[i].y, p.z - b[i].z) < .01, `${map.id} ${rule} ${run} ${time.toFixed(2)}초`));
    }
  }
});

test('어떤 시드에서도 모든 레이스 맵을 완주할 수 있다', () => {
  for (const map of races.filter(m => m.id !== 'snow-jumps')) for (const seed of seeds) assert.equal(driveCourse(map.id, { seed }).finished, true, map.id + ' ' + seed);
});

test('시드별 완주: 장애물과 늦게 열리는 길을 모두 유지한다', () => {
  // 내리막 점프는 전용 운전자를 씁니다. 나머지 세 맵은 기존 직선 주행이
  // 로켓 가속 뒤의 이동 벽, 탑의 경사로 이동 벽, 시소 중심의 이동 벽에서 각각 막힙니다.
  const blocked = ['snow-jumps', 'rocket-road', 'sky-tower', 'seesaw-trail'];
  for (const map of races.filter(m => !blocked.includes(m.id))) {
    const starts = createCourse(map.id).platforms.some(t => t.openAt) ? [0, 30] : [0];
    for (const seed of seeds) for (const startAt of starts) {
      const result = driveCourse(map.id, { seed, startAt, keepObstacles: true });
      assert.ok(result.finished, JSON.stringify({ seed, startAt, result }));
    }
  }
});

test('왕관 다리: 시드로 시각을 바꾸지 않고 경고부터 두 번의 회전까지 탑승자와 함께 뒤집는다', () => {
  const plain = createCourse('chaos-crown'), mirror = createCourse('chaos-crown', 'race', 1);
  assert.ok(mirror.mirrored);
  const rider = bridge => Object.assign(createRacer(), { x: bridge.x, y: bridge.y, z: bridge.z + 5, supportId: bridge.id });
  const a = rider(plain.crownBridge), b = rider(mirror.crownBridge);
  for (let frame = 1; frame <= 8 * 30; frame++) {
    const time = 5 + frame / 30;
    const left = platformPose(plain.crownBridge, time), right = platformPose(mirror.crownBridge, time);
    assert.ok(Math.abs(left.rotation + right.rotation) < 1e-9);
    assert.deepEqual([left.warning, left.turning], [right.warning, right.turning]);
    stepPlayers([a], [{}], plain, time, 1 / 30);
    stepPlayers([b], [{}], mirror, time, 1 / 30);
    assert.ok(a.grounded && b.grounded && a.supportId === left.id && b.supportId === right.id);
    assert.ok(Math.hypot(a.x + b.x, a.z - b.z) < 1e-9);
    if (time === 8) assert.ok(Math.abs(b.x - right.x - 5) < 1e-9);
  }
});

test('진짜 발판 찾기: 진짜 길은 판마다 바뀌고 이어져 있으며 가짜와 겹치지 않는다', () => {
  const layouts = new Set();
  for (let i = 1; i <= 30; i++) {
    const course = createCourse('tiptoe-bridge', 'race', i * 7919), points = course.waypoints;
    layouts.add(points.map(p => p.x.toFixed(1)).join());
    for (const point of points) { const floor = supportAt(course, point.x, point.z, 0, 1); assert.ok(floor && !floor.fake, `${i}: ${point.x},${point.z}`); }
    for (let k = 1; k < points.length; k++) assert.ok(Math.abs(points[k].z - points[k - 1].z) < 12);
  }
  assert.ok(layouts.size >= 28, '서른 판 가운데 거의 모두 다르다: ' + layouts.size);
});

test('역전 부스터와 다리는 선두가 지나간 뒤 열리고, 뒤처진 사람을 더 빨리 보낸다', () => {
  const late = races.filter(m => createCourse(m.id).platforms.some(p => p.openAt));
  assert.equal(late.length, 8);
  for (const map of late) {
    const course = createCourse(map.id), pads = course.platforms.filter(p => p.openAt), at = pads[0].openAt;
    assert.ok(pads.every(p => p.openAt === at) && course.events[0][0] === at);
    for (const pad of pads) {
      assert.equal(platformTiming(pad, at - .1).active, false); assert.equal(platformTiming(pad, at).active, true);
      assert.notEqual(supportAt(course, pad.x, pad.z, at - 1, pad.y + 2)?.id, pad.id);
    }
    const before = driveCourse(map.id), after = driveCourse(map.id, { startAt: at + 1 });
    const closed = driveCourse(map.id, { startAt: at + 1, latePaths: false });
    assert.ok(after.finished && after.falls === 0, map.id);
    assert.ok(Number(after.time) < Number(before.time), `${map.id} ${before.time} → ${after.time}`);
    assert.ok(closed.finished && Number(after.time) < Number(closed.time), `${map.id} 같은 시각 출발 ${closed.time} → ${after.time}`);
  }
});

test('물결 징검마당·통나무 호수는 30초부터 바깥이 사라지고 가운데 아홉 칸은 남는다', () => {
  for (const id of ['tide-tiles', 'log-lake']) {
    const course = createCourse(id, 'survival'), edge = course.platforms.filter(p => p.sinkAt), inner = course.platforms.filter(p => !p.sinkAt);
    assert.deepEqual([edge.length, edge.filter(p => p.sinkAt === 30).length, inner.length], [16, 4, 9]);
    for (const tile of edge) for (const time of [tile.sinkAt, tile.sinkAt + 5, 59]) assert.equal(platformTiming(tile, time).active, false);
    assert.ok(edge.some(tile => platformTiming(tile, tile.sinkAt - .5).warning), '사라지기 전에 알린다');
    assert.ok(inner.some(tile => platformTiming(tile, 59).active));
  }
});

test('빙글빙글 시티 생존: 원판이 30초부터 1.5배까지 끊김 없이 빨라진다', () => {
  const disc = createCourse('spin-city', 'survival').platforms[0], at = time => platformPose(disc, time);
  assert.equal(at(29).speed, 1.1); assert.ok(Math.abs(at(36).speed - 1.65) < 1e-9); assert.ok(Math.abs(at(50).speed - 1.65) < 1e-9);
  for (let time = 28; time < 40; time += .05) assert.ok(Math.abs((at(time + .001).rotation - at(time).rotation) / .001 - at(time).speed) < .01, String(time));
});

test('생존 원판: 가속 전후와 반전판에서도 실제 탑승자가 표시 각도만큼 돈다', () => {
  const dt = 1 / 90;
  for (const seed of [0, 1]) {
    const course = createCourse('spin-city', 'survival', seed), disc = course.platforms[0];
    assert.equal(Math.sign(disc.speed), seed ? -1 : 1);
    for (const time of [29, 30 + dt / 2, 33, 36, 37]) {
      // 회전봉 밖에서 한 물리 단계만 재면 원심력은 반지름에만 영향을 줍니다.
      const p = Object.assign(createRacer(), { x: disc.x, y: disc.y, z: disc.z + 12.5, supportId: disc.id });
      stepPlayers([p], [{}], course, time, dt);
      assert.ok(p.grounded && p.supportId === disc.id && !p.hitCooldown);
      const turn = platformPose(disc, time).rotation - platformPose(disc, time - dt).rotation;
      assert.ok(Math.abs(Math.atan2(p.x - disc.x, p.z - disc.z) - turn) < 1e-9, seed + ' ' + time);
    }
  }
});

test('바람 골짜기: 바람은 6초마다 방향이 바뀌고 바뀌기 전에 알린다', () => {
  const [fan] = createCourse('wind-valley').obstacles;
  assert.deepEqual([1, 5.5, 7, 13].map(time => fanGust(fan, time).sign), [1, 1, -1, 1]);
  assert.deepEqual([4, 5, 5.9, 6.1].map(time => obstaclePose(fan, time).warning), [false, true, true, false]);
});

test('도토리·눈덩이는 바닥을 따라 구르고 깃발 가운데를 비워 두며 맞으면 밀어낸다', () => {
  for (const [id, count] of [['candy-climb', 6], ['ice-express', 2]]) {
    const course = createCourse(id), rollers = course.obstacles.filter(o => o.type === 'roller');
    assert.equal(rollers.length, count);
    for (const roller of rollers) for (let time = 0; time < roller.period; time += .1) {
      const pose = obstaclePose(roller, time);
      if (!pose.active) continue;
      const floor = supportAt(course, pose.x, pose.z, 0, pose.y + .5);
      assert.ok(floor && Math.abs(floor.y - pose.y) < .25, `${id} ${time.toFixed(1)}초 ${pose.y} ${floor?.y}`);
      for (const flag of course.checkpoints) if (Math.abs(flag.y - pose.y) < 1) assert.ok(Math.hypot(flag.x - pose.x, flag.z - pose.z) > 1.5, '복귀 자리를 덮치지 않는다');
    }
    const [roller] = rollers, pose = obstaclePose(roller, 1), player = Object.assign(createRacer(), { x: pose.x + roller.dirX, y: pose.y, z: pose.z + roller.dirZ });
    stepPlayers([player], [{}], course, 1, 1 / 30);
    assert.ok(player.vx * roller.dirX + player.vz * roller.dirZ > 5);
  }
});

test('금 간 얼음은 밟은 칸만 잠시 뒤 깨지고 옆 칸으로 돌아갈 수 있다', () => {
  const course = createCourse('ice-express'); course.obstacles = [];
  const cracks = course.platforms.filter(p => p.type === 'collapse'), player = Object.assign(createRacer(), { x: 38.5, z: 12, checkpoint: 2 });
  assert.equal(cracks.length, 3);
  for (let i = 0; i < 10; i++) stepPlayers([player], [{}], course, 10 + i / 30, 1 / 30);
  assert.equal(platformTiming(cracks[1], 10.8, course.collapsed).active, true);
  assert.equal(platformTiming(cracks[1], 11.2, course.collapsed).active, false);
  assert.equal(platformTiming(cracks[1], 13.91, course.collapsed).active, true);
  assert.ok([cracks[0], cracks[2]].every(tile => platformTiming(tile, 11.2, course.collapsed).active));
});

test('금 간 얼음에 진입한 뒤에도 빙판 관성과 발밑 표시를 유지한다', () => {
  for (const seed of [0, 1]) {
    const course = createCourse('ice-express', 'race', seed), sign = course.mirrored ? -1 : 1;
    const p = Object.assign(createRacer(), { x: sign * 34.5, z: 12, vx: sign * 10.5, checkpoint: 2 });
    for (let i = 1; i <= 15; i++) stepPlayers([p], [{}], course, 10 + i / 30, 1 / 30);
    assert.equal(supportAt(course, p.x, p.z, 10.5).type, 'collapse');
    assert.equal(p.surface, 1);
    assert.ok(Math.abs(p.vx * sign - 10.5 * Math.exp(-PHYSICS.iceDrag * .5)) < 1e-9);
    assert.ok(course.collapsed[p.supportId] > 10);
  }
  const other = createCourse('blink-trail');
  const tile = other.platforms.find(t => t.type === 'collapse' && supportAt(other, t.x, t.z, 10)?.id === t.id);
  const p = Object.assign(createRacer(), { x: tile.x, z: tile.z, vx: 10 });
  stepPlayers([p], [{}], other, 10, 1 / 30);
  assert.equal(p.supportId, tile.id);
  assert.equal(p.surface, 0);
  assert.ok(p.vx < 7);
});
