import test from 'node:test';
import assert from 'node:assert/strict';
import { createCourse, createRacer, obstaclePose, physicsOf, platformPose, stepPlayers, supportAt } from '../public/world.js';
import { allowedMutators, mutatorPhysics } from '../public/mutators.js';

const city = seed => createCourse('spin-city', 'survival', seed);
const tick = 1 / 30;

test('생존 원판은 27초에 예고하고 30초에 중앙만 연다. 예약 점프·슬라이딩으로 버틸 수 없다', () => {
  const course = city(0), [disc] = course.platforms;
  const pose = t => platformPose(disc, t);
  assert.deepEqual(course.events.map(([at]) => at), [27, 30, 37, 47]);
  assert.deepEqual([26.99, 27, 29.99, 30].map(t => pose(t).warning), [false, true, true, false]);
  assert.deepEqual([29, 30, 40, 42, 44, 50, 52, 54].map(t => pose(t).fling), [9, 9, 9, 9.125, 9.25, 9.25, 9.375, 9.5]);
  assert.ok(supportAt(course, disc.x, disc.z, 29.999));
  for (const t of [30, 40, 59]) for (const side of [-1, 1]) {
    assert.equal(supportAt(course, disc.x + side * (disc.hole.radius - .01), disc.z, t), null);
    assert.ok(supportAt(course, disc.x + side * (disc.hole.radius + .01), disc.z, t));
  }
  for (const grounded of [true, false]) {
    const p = Object.assign(createRacer(), { x: 1, z: disc.z, grounded, y: grounded ? disc.y : 1, vy: grounded ? 0 : 4,
      supportId: disc.id, coyoteTime: .1, jumpBuffer: .1 });
    // 첫 단계가 정확히 30초여야 개방 직전 회전봉과의 충돌을 섞지 않고 잴 수 있습니다.
    for (let i = 0; i < 90; i++) {
      stepPlayers([p], [{ x: 1, jump: true, dive: true }], course, 30 + i / 90, 1 / 90);
      assert.ok(!p.grounded && !p.supportId && p.x === 1 && p.z === disc.z);
    }
    assert.ok(p.eliminated && p.eliminatedAt < 31);
  }
});

test('공중 밀림은 생존 후반에만 작동하고 가속 중에도 반전판과 거울처럼 움직인다', () => {
  const airborne = (course, t, side) => {
    const disc = course.platforms.find(p => p.type === 'rotating');
    const p = Object.assign(createRacer(), { x: disc.x + 5 * side, z: disc.z, y: disc.y + 2, grounded: false });
    course.obstacles = [];
    stepPlayers([p], [{}], course, t, tick);
    return p.vx;
  };
  assert.equal(airborne(createCourse('spin-city'), 55, 1), 0);
  assert.equal(airborne(city(0), 29.99, 1), 0);
  const push = airborne(city(0), 32, 1);
  assert.ok(push > 0 && airborne(city(0), 55, 1) > push);
  assert.equal(airborne(city(1), 32, -1), -push);
  for (const start of [29, 39, 49]) {
    const a = city(0), b = city(1);
    const rider = x => Object.assign(createRacer(), { x, z: 6, y: a.platforms[0].y, supportId: a.platforms[0].id });
    const p = rider(11), q = rider(-11);
    for (let i = 1; i <= 150; i++) {
      const r = Math.hypot(p.x, p.z - 6) || 1, x = -p.x / r * .66, z = (6 - p.z) / r * .66;
      stepPlayers([p], [{ x, z, jump: i === 45 }], a, start + i * tick, tick);
      stepPlayers([q], [{ x: -x, z, jump: i === 45 }], b, start + i * tick, tick);
      assert.ok(Math.hypot(p.x + q.x, p.y - q.y, p.z - q.z) < 1e-8);
      assert.equal(p.eliminated, q.eliminated);
    }
  }
});

// 조작만 비교할 때는 장치는 모두 켜고 몸싸움만 분리합니다. 마지막 검사는 같은 판에 30명을 넣습니다.
function survivors(style, seed, start, crowd = false, mutator = null) {
  const course = city(seed), [disc] = course.platforms, [bar] = course.obstacles;
  course.physics = mutatorPhysics(mutator);
  const physics = physicsOf(course);
  let state = seed;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const bots = Array.from({ length: 30 }, (_, i) => {
    const angle = random() * Math.PI * 2, radius = 5 + random() * 8.5;
    const p = Object.assign(createRacer(i), { x: Math.cos(angle) * radius, z: disc.z + Math.sin(angle) * radius, y: disc.y, supportId: disc.id });
    return { p, direction: random() * Math.PI * 2, history: [], goal: 9.5 + random() };
  });
  const players = bots.map(b => b.p);
  const end = style === 'center' ? 40 : ['idle', 'fixed'].includes(style) ? 35 : 60;
  for (let n = 1; n <= Math.round((end - start) * 30) && players.some(p => !p.eliminated); n++) {
    const time = start + n / 30, angle = obstaclePose(bar, time, course).rotation;
    const inputs = bots.map(b => {
      const { p } = b;
      // 탈락한 봇의 난수도 소비해 변경 전후에 각 봇이 같은 순간에 실수하게 합니다.
      if (style === 'normal' && n % 9 === 1) b.wrong = random() < .03;
      if (p.eliminated || style === 'idle') return {};
      if (style === 'fixed') return { x: Math.sin(b.direction), z: Math.cos(b.direction) };
      const dz = p.z - disc.z, r = Math.hypot(p.x, dz) || 1, x = p.x / r, z = dz / r;
      if (style === 'center') return { x: -x, z: -z, jump: p.grounded };
      // 구멍과 바깥 끝 사이를 유지하며, 낮은 봉이 가까우면 끝으로 비키거나 뛰어넘습니다.
      const near = Math.abs(p.x * Math.sin(angle) + dz * Math.cos(angle)) < 2;
      const jump = near && r < bar.w / 2 + physics.bodyRadius && p.grounded;
      const goal = near ? bar.w / 2 + .9 : b.goal;
      const danger = disc.hole && time >= disc.hole.sinkAt - disc.hole.warningDuration && r < disc.hole.radius + .5;
      const steer = danger ? -.3 : r > disc.w / 2 - 1 ? 1 : (r - goal) * .21 + .66;
      const force = Math.min(1, Math.max(-1, steer)) * 10 / physics.runSpeed;
      const input = { x: -x * force, z: -z * force, jump };
      if (style === 'expert') return input;
      // 보통 봇은 같은 판단을 9프레임 늦게 실행하고, 0.3초마다 3% 확률로 옆 방향을 누릅니다.
      b.history.push(b.wrong ? { x: input.z, z: -input.x, jump: false } : input);
      return b.history.length > 9 ? b.history.shift() : {};
    });
    if (crowd) stepPlayers(players, inputs, course, time, tick);
    else players.forEach((p, i) => { if (!p.eliminated) stepPlayers([p], [inputs[i]], course, time, tick); });
  }
  return players.filter(p => !p.eliminated).length;
}

test('30명씩 다른 위치·시각·시드에서 조작별 생존율을 확인한다', () => {
  for (const rounds of [[[1, 24], [4, 26.5], [5, 28]], [[101, 22.7], [202, 24.8], [303, 26.3], [404, 27.9]]]) {
    const total = 30 * rounds.length;
    const count = style => rounds.reduce((sum, [seed, start]) => sum + survivors(style, seed, ['idle', 'fixed'].includes(style) ? 30 : start), 0);
    assert.equal(count('idle'), 0);
    assert.equal(count('fixed'), 0);
    assert.ok(count('center') <= total * .1);
    const normal = count('normal'), expert = count('expert');
    assert.ok(normal >= total * .05 && normal <= total * .25, '보통 ' + normal + '/' + total);
    assert.ok(expert >= total * .5, '능숙 ' + expert + '/' + total);
  }
});

test('구멍 바깥 점프 연타는 반지름·반응 지연·몸싸움 여부별로 60초 생존율이 15% 이하다', () => {
  for (const goal of [8.5, 10, 11, 12]) for (const lag of [0, 3, 6, 9]) for (const crowd of [false, true]) {
    const course = city(11), [disc] = course.platforms;
    const players = Array.from({ length: 30 }, (_, i) => {
      const angle = i * Math.PI * 2 / 30;
      return Object.assign(createRacer(i), { x: goal * Math.cos(angle), z: disc.z + goal * Math.sin(angle),
        y: disc.y, supportId: disc.id });
    });
    const queues = players.map(() => []);
    for (let n = 1; n <= (60 - 27) * 30 && players.some(p => !p.eliminated); n++) {
      const time = 27 + n * tick;
      const inputs = players.map((p, i) => {
        if (p.eliminated) return {};
        const dz = p.z - disc.z, r = Math.hypot(p.x, dz) || 1;
        const force = Math.max(-1, Math.min(1, (r - goal) * .35 + .6));
        queues[i].push({ x: -p.x / r * force, z: -dz / r * force, jump: p.grounded });
        return queues[i].length > lag ? queues[i].shift() : {};
      });
      if (crowd) stepPlayers(players, inputs, course, time, tick);
      else players.forEach((p, i) => { if (!p.eliminated) stepPlayers([p], [inputs[i]], course, time, tick); });
    }
    const alive = players.filter(p => !p.eliminated).length;
    assert.ok(alive <= players.length * .15, `${goal}m, ${lag / 30}초, ${crowd ? '충돌' : '혼자'} 생존 ${alive}/30`);
  }
});

test('30명 몸싸움과 허용된 모든 돌발 규칙에서 능숙한 봇이 전멸하지 않는다', () => {
  const rules = [null, ...allowedMutators('spin-city').map(m => m.id)];
  for (const [i, rule] of rules.entries()) assert.ok(survivors('expert', i + 1, 25, true, rule) > 0, rule || '기본');
});
