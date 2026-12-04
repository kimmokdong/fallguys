import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, PHYSICS, createCourse, createRacer, stepPlayers, platformPose, platformActive, supportAt, conveyorVelocity } from '../public/world.js';
import { MUTATORS, MUTATOR_EXCLUDED, mutatorPhysics, mutatorScale, allowedMutators, pickMutator, rouletteFrame } from '../public/mutators.js';
import { GameScene } from '../public/scene.js';
import { setup, client, roomWhere, ofType } from './helpers.js';

const flat = (mutator, rule = 'race') => {
  const course = createCourse('jelly-garden', rule); course.obstacles = [];
  if (mutator) course.physics = mutatorPhysics(mutator);
  return course;
};
const run = (course, players, input, seconds, from = 0) => {
  for (let frame = 1; frame <= seconds * 90; frame++) stepPlayers(players, players.map(() => input), course, from + frame / 90, 1 / 90);
};

// 기존 완주 검증과 같은 자동 주행에, 사람처럼 공중에서 착지 지점을 보고 속도를 줄이는 조작을 더했습니다.
function drive(id, mutator, keepObstacles = false) {
  const c = createCourse(id); if (!keepObstacles) c.obstacles = [];
  const P = mutatorPhysics(mutator) || PHYSICS; if (mutator) c.physics = P;
  if (id === 'snow-jumps') {
    // 내리막 자체의 가속을 쓰고 점프 직전에는 다음 발판 쪽으로 좌우 조향만 합니다.
    const p = createRacer(0, 1, c.spawnY), islands = c.platforms.filter(pad => pad.type === 'ice' && !pad.rise);
    let jumpedFrom = null;
    for (let frame = 0; frame < 5400 && !p.finished && !p.fallCount; frame++) {
      const time = frame / 90, floor = supportAt(c, p.x, p.z, time, p.y + .1);
      const index = islands.findIndex(pad => pad.id === floor?.id), target = islands[Math.min(index + 1, islands.length - 1)];
      const x = Math.max(-1, Math.min(1, (target.x - p.x) * .1));
      const jump = p.grounded && index >= 0 && index < islands.length - 1 && p.z >= floor.z + floor.d / 2 - 1.6 && jumpedFrom !== floor.id;
      if (jump) jumpedFrom = floor.id;
      stepPlayers([p], [{ x, jump }], c, time, 1 / 90);
    }
    return { id, mutator, finished: p.finished, time: p.finishTime, falls: p.fallCount, jumps: p.jumpCount };
  }
  const p = Object.assign(createRacer(0, 30, c.spawnY || 0), { x: 0, z: 6 });
  const points = c.waypoints || c.path.slice(1);
  const air = 2 * P.jumpSpeed / P.gravity, reach = P.runSpeed * air;
  const floor = (x, z, time) => c.platforms.some(t => { const q = platformPose(t, time), dx = x - q.x, dz = z - q.z, cos = Math.cos(q.rotation || 0), sin = Math.sin(q.rotation || 0); return Math.abs(dx * cos - dz * sin) < q.w / 2 && Math.abs(dx * sin + dz * cos) < q.d / 2 && Math.abs(q.y - p.y) < 3 && platformActive(q, time, c.collapsed); });
  let goal = 0, frame = 0;
  for (; frame < 18000 && !p.finished; frame++) {
    const target = points[goal], dx = target.x - p.x, dz = target.z - p.z, d = Math.hypot(dx, dz), nx = dx / (d || 1), nz = dz / (d || 1), time = frame / 90;
    if (d < (id === 'neon-factory' ? 3.2 : .9) && Math.abs(p.y - (target.y || 0)) < .7 && goal < points.length - 1) { goal++; continue; }
    let x = nx, z = nz, jump = false;
    if (d < 5) { x = dx * .4 - p.vx * .18; z = dz * .4 - p.vz * .18; }
    const surface = p.grounded ? supportAt(c, p.x, p.z, time, p.y + .1) : null;
    const ahead = supportAt(c, p.x + nx * 1.1, p.z + nz * 1.1, time);
    if (p.grounded && ahead && ahead.y - p.y > .2) jump = true;
    if (surface?.type === 'conveyor') { const drift = conveyorVelocity(surface, time, c.collapsed); x -= drift.x / 10; z -= drift.z / 10; }
    if (p.grounded && !floor(p.x + nx * 1.1, p.z + nz * 1.1, time)) {
      if (floor(p.x + nx * reach * .72, p.z + nz * reach * .72, time + air * .72) || floor(p.x + nx * reach * .9, p.z + nz * reach * .9, time + air * .9) || floor(p.x + nx * 6, p.z + nz * 6, time + .6)) { jump = true; x = nx; z = nz; }
      else { x = 0; z = 0; }
    }
    if (!p.grounded && mutator) {
      const fall = (p.vy + Math.sqrt(Math.max(0, p.vy * p.vy + 2 * P.gravity * Math.max(0, p.y - (target.y || 0))))) / P.gravity;
      if (!floor(p.x + p.vx * fall, p.z + p.vz * fall, time + fall) && (floor(p.x + p.vx * fall * .6, p.z + p.vz * fall * .6, time + fall) || floor(p.x + p.vx * fall * .3, p.z + p.vz * fall * .3, time + fall))) { x = -p.vx / 10; z = -p.vz / 10; }
    }
    stepPlayers([p], [{ x, z, jump }], c, time, 1 / 90);
  }
  return { id, mutator, finished: p.finished, time: (frame / 90).toFixed(1), falls: p.fallCount, goal, checkpoint: p.checkpoint };
}

test('돌발 규칙: 평소 물리 값은 그대로이고 규칙마다 정해진 값만 바뀐다', () => {
  assert.equal(mutatorPhysics('없는 규칙'), null);
  assert.equal(mutatorScale(null), 1); assert.ok(mutatorScale('giant') > 1);
  for (const mutator of MUTATORS) {
    const physics = mutatorPhysics(mutator.id);
    assert.ok(Object.isFrozen(physics)); assert.equal(mutatorPhysics(mutator.id), physics, '같은 값을 다시 쓴다');
    const changed = Object.keys(PHYSICS).filter(key => physics[key] !== PHYSICS[key]).sort();
    assert.deepEqual(changed, Object.keys(mutator.physics).sort(), mutator.id);
    assert.ok(mutator.name && mutator.icon && mutator.tip);
  }
  assert.equal(PHYSICS.gravity, 25); assert.equal(PHYSICS.iceEverywhere, false); assert.equal(PHYSICS.diveKnockback, 16);
});

const jump = mutator => {
  const course = flat(mutator), p = Object.assign(createRacer(0, 1), { x: 0, z: 6 });
  let top = 0, air = 0;
  stepPlayers([p], [{ jump: true }], course, 1 / 90, 1 / 90);
  for (let frame = 2; frame < 400 && !p.grounded; frame++) { stepPlayers([p], [{}], course, frame / 90, 1 / 90); top = Math.max(top, p.y); air = frame / 90; }
  return { top, air };
};

test('저중력은 더 높이 오래 뜨고, 터보는 더 빠르게 달린다', () => {
  const normal = jump(null), low = jump('lowgrav');
  assert.ok(Math.abs(normal.air - 2 * PHYSICS.jumpSpeed / 25) < .05, JSON.stringify(normal));
  assert.ok(low.top > normal.top * 1.5 && low.air > normal.air * 1.5, JSON.stringify({ normal, low }));
  const speed = mutator => {
    const course = flat(mutator), p = Object.assign(createRacer(0, 1), { x: 0, z: 4 });
    run(course, [p], { z: 1 }, 1.2);
    return Math.hypot(p.vx, p.vz);
  };
  assert.ok(Math.abs(speed(null) - 10) < .1); assert.ok(Math.abs(speed('turbo') - 13) < .1);
});

test('꽁꽁 빙판은 일반 바닥에서도 미끄러지고 화면에 빙판 상태로 알린다', () => {
  const slide = mutator => {
    const course = flat(mutator), p = Object.assign(createRacer(0, 1), { x: 0, z: 4 });
    run(course, [p], { z: 1 }, 1.5);
    const surface = p.surface;
    run(course, [p], {}, .4, 1.5);
    return { surface, speed: Math.hypot(p.vx, p.vz) };
  };
  const normal = slide(null), icy = slide('ice');
  assert.equal(normal.surface, 0); assert.ok(normal.speed < .1, '평소에는 손을 떼면 바로 멈춘다');
  assert.equal(icy.surface, 1); assert.ok(icy.speed > 4, '빙판에서는 손을 떼도 미끄러진다: ' + icy.speed);
});

test('거대 젤리는 더 멀리서 서로 밀어내고 슬라이딩 충격도 세다', () => {
  const gap = mutator => {
    const course = flat(mutator), a = Object.assign(createRacer(0, 2), { x: -.8, z: 6 }), b = Object.assign(createRacer(1, 2), { x: .8, z: 6 });
    run(course, [a, b], {}, .3);
    return b.x - a.x;
  };
  assert.ok(Math.abs(gap(null) - 1.6) < .01, '평소에는 1.6 떨어지면 닿지 않는다');
  assert.ok(Math.abs(gap('giant') - mutatorPhysics('giant').bodySpacing) < .02);
  assert.ok(diveHit('giant').knockback > diveHit(null).knockback + 2);
});

const diveHit = mutator => {
  const course = flat(mutator), spacing = (course.physics || PHYSICS).bodySpacing;
  const a = Object.assign(createRacer(0, 2), { x: 0, z: 6 }), b = Object.assign(createRacer(1, 2), { x: 0, z: 6 + spacing + .3 });
  stepPlayers([a, b], [{ z: 1, dive: true }, {}], course, 1 / 90, 1 / 90);
  const speed = Math.hypot(a.vx, a.vz), cooldown = a.diveCooldown;
  let best = b.vz;
  for (let frame = 2; frame < 40; frame++) { stepPlayers([a, b], [{ z: 1, dive: true }, {}], course, frame / 90, 1 / 90); best = Math.max(best, b.vz); }
  return { knockback: best, speed, cooldown };
};

const runIntoFriend = mutator => {
  const course = flat(mutator), a = Object.assign(createRacer(0, 2), { x: 0, z: 6, vz: 10 });
  const b = Object.assign(createRacer(1, 2), { x: 0, z: 6 + (course.physics || PHYSICS).bodySpacing });
  stepPlayers([a, b], [{ z: 1 }, {}], course, 1 / 90, 1 / 90);
  return { attacker: a.vz, target: b.vz };
};

test('꼬마 젤리는 작아지고 친구와 부딪히면 더 멀리 밀린다', () => {
  const mini = mutatorPhysics('mini'), scale = mutatorScale('mini');
  assert.equal(scale, .7);
  assert.equal(mini.bodyRadius, PHYSICS.bodyRadius * scale);
  assert.equal(mini.bodySpacing, PHYSICS.bodySpacing * scale);
  assert.ok(runIntoFriend('mini').target > runIntoFriend(null).target);
  assert.ok(diveHit('mini').knockback > diveHit(null).knockback);
});

test('슬라이딩 대장은 더 빠르게 출발하고 충격은 약 두 배, 재사용 시간은 절반이다', () => {
  const normal = diveHit(null), slider = diveHit('slider');
  assert.ok(slider.speed > normal.speed);
  assert.equal(mutatorPhysics('slider').diveKnockback, PHYSICS.diveKnockback * 2);
  assert.ok(slider.knockback > normal.knockback * 1.8);
  assert.equal(slider.cooldown, normal.cooldown / 2);
});

test('스프링 다리는 중력을 유지하고 점프 최고점을 약 1.4배 높인다', () => {
  const normal = jump(null), spring = jump('spring');
  assert.equal(mutatorPhysics('spring').gravity, PHYSICS.gravity);
  assert.ok(Math.abs(spring.top / normal.top - 1.4) < .03);
  assert.ok(spring.air < jump('lowgrav').air);
});

test('고무 젤리는 달리다 닿기만 해도 두 사람이 양쪽으로 튕긴다', () => {
  const rubber = runIntoFriend('rubber');
  assert.ok(rubber.attacker < 0 && rubber.target > runIntoFriend(null).target * 2);
  assert.equal(mutatorPhysics('rubber').diveKnockback, PHYSICS.diveKnockback);
});

test('안개는 기본 물리를 유지하고 다음 판과 대기실에서 원래 시야로 돌아간다', () => {
  assert.deepEqual(mutatorPhysics('fog'), PHYSICS);
  const ignore = () => {};
  const game = Object.assign(Object.create(GameScene.prototype), {
    scene: {}, graphics: { reset: ignore }, clearContent: ignore, resetFx: ignore,
    buildCourse: ignore, buildPreview: ignore, setPlayers: ignore, resize: ignore,
    camera: { updateProjectionMatrix: ignore, position: { set: ignore }, lookAt: ignore },
    sun: { position: { set: ignore }, target: { position: { set: ignore } } },
  });
  game.setMode('race', { mutator: 'fog' });
  assert.deepEqual([game.scene.fog.near, game.scene.fog.far], [24, 40]);
  game.setMode('race', { mutator: 'slider' });
  assert.deepEqual([game.scene.fog.near, game.scene.fog.far], [62, 170]);
  game.setMode('race', { mutator: 'fog' });
  game.setMode('preview');
  assert.equal(game.scene.fog, null);
});

test('돌발 규칙 추첨: 제외 조합과 직전 규칙을 피하고 아홉 규칙을 뽑을 수 있다', () => {
  const ids = MUTATORS.map(item => item.id), mapIds = MAPS.map(map => map.id);
  for (const [mapId, excluded] of Object.entries(MUTATOR_EXCLUDED)) {
    assert.ok(mapIds.includes(mapId), mapId);
    for (const id of excluded) assert.ok(ids.includes(id), id);
  }
  assert.deepEqual(allowedMutators('snow-jumps').map(item => item.id), ['mini', 'slider', 'spring', 'rubber', 'fog']);
  for (const map of MAPS) assert.ok(allowedMutators(map.id).length >= 3, map.id);
  for (let i = 0; i < 200; i++) {
    const random = () => i / 200;
    assert.notEqual(pickMutator('spin-city', null, random), 'ice');
    assert.notEqual(pickMutator('jelly-garden', 'turbo', random), 'turbo');
    assert.ok(ids.includes(pickMutator('jelly-garden', null, random)));
  }
  assert.equal(pickMutator('jelly-garden', null, () => 1), ids.at(-1), '난수 경계에서도 범위를 벗어나지 않는다');
  const seen = new Set(Array.from({ length: 200 }, (_, i) => pickMutator('jelly-garden', null, () => i / 200)));
  assert.equal(seen.size, 9, '아홉 규칙이 모두 나온다');
});

test('룰렛 화면: 점점 느려지다가 뽑힌 규칙에서 멈춘다', () => {
  const count = MUTATORS.length;
  for (let chosen = 0; chosen < count; chosen++) {
    let previous = -1, changes = [];
    const seen = new Set();
    for (let ms = 0; ms <= 2600; ms += 20) {
      const frame = rouletteFrame(ms, chosen, count);
      assert.ok(frame.index >= 0 && frame.index < count);
      seen.add(frame.index);
      assert.ok(frame.step >= previous, '되돌아가지 않는다');
      if (frame.step !== previous) changes.push(ms);
      previous = frame.step;
      assert.equal(frame.settled, ms >= 2200);
      if (frame.settled) assert.equal(frame.index, chosen);
    }
    assert.equal(seen.size, count);
    assert.ok(changes.at(-1) - changes.at(-2) > changes[3] - changes[2], '뒤로 갈수록 천천히 바뀐다');
  }
  assert.equal(rouletteFrame(-50, 2, count).step, 0);
});

test('돌발 규칙을 걸어도 허용한 조합은 모든 레이스 맵을 완주할 수 있다', () => {
  for (const map of MAPS.filter(map => map.rules.includes('race'))) {
    const usual = drive(map.id, null, true);
    for (const mutator of allowedMutators(map.id)) {
      const terrain = drive(map.id, mutator.id);
      assert.equal(terrain.finished, true, JSON.stringify(terrain));
      assert.ok(terrain.falls <= 4, JSON.stringify(terrain));
      // 장애물을 켠 자동 주행이 평소에 완주하는 맵은 돌발 규칙에서도 완주해야 합니다.
      if (usual.finished) { const hazards = drive(map.id, mutator.id, true); assert.equal(hazards.finished, true, JSON.stringify(hazards)); }
    }
  }
});

test('30명이 거대 젤리·꽁꽁 빙판으로 출발해도 출발 칸에서 밀려 떨어지지 않는다', () => {
  for (const mutator of ['giant', 'ice']) for (const map of MAPS.filter(map => allowedMutators(map.id).some(item => item.id === mutator))) for (const rule of map.rules) {
    const course = createCourse(map.id, rule); course.physics = mutatorPhysics(mutator);
    const players = Array.from({ length: 30 }, (_, i) => createRacer(i, 30, course.spawnY || 0));
    run(course, players, {}, 1);
    const lost = players.filter(p => p.eliminated || p.fallCount).length;
    assert.equal(lost, 0, `${map.id} ${rule} ${mutator}: ${lost}명`);
  }
});

test('서버: 방장이 켠 방만 라운드마다 돌발 규칙을 뽑아 모두에게 알린다', async t => {
  const app = await setup(t), host = await client(app.url);
  host.send({ type: 'create', name: '룰렛 방장' }); const welcome = await host.wait(ofType('welcome'));
  const room = app.rooms.get(welcome.code);
  assert.equal(room.settings.mutators, false, '기본은 꺼짐');
  host.send({ type: 'settings', mutators: 'yes' });
  assert.match((await host.wait(ofType('error'))).message, /돌발 규칙/);
  assert.equal(room.settings.mutators, false);
  host.send({ type: 'settings', matchMode: 'series', mapId: 'spin-city', mutators: true });
  await host.wait(roomWhere(r => r.settings.mutators === true));
  host.send({ type: 'start' });
  const first = (await host.wait(roomWhere(r => r.phase === 'countdown' || r.phase === 'playing'))).room;
  assert.ok(allowedMutators('spin-city').some(item => item.id === first.mutator), String(first.mutator));
  assert.equal(room.course.physics, mutatorPhysics(first.mutator));
  await host.wait(roomWhere(r => r.phase === 'playing'));
  Object.assign(room.players.get(welcome.id).racer, { finished: true, finishTime: 5 });
  await host.wait(roomWhere(r => r.phase === 'results'));
  host.send({ type: 'next' });
  const second = (await host.wait(roomWhere(r => r.round === 2 && r.phase !== 'results'))).room;
  assert.ok(allowedMutators(second.mapId).some(item => item.id === second.mutator));
  assert.notEqual(second.mutator, first.mutator, '직전 판과 다른 규칙');
});

test('서버: 돌발 규칙을 끄면 코스에 물리 값을 붙이지 않는다', async t => {
  const app = await setup(t), host = await client(app.url);
  host.send({ type: 'create', name: '평소 방장' }); const welcome = await host.wait(ofType('welcome'));
  host.send({ type: 'start' });
  const started = (await host.wait(roomWhere(r => r.phase === 'playing'))).room;
  assert.equal(started.mutator, null);
  assert.equal(app.rooms.get(welcome.code).course.physics, undefined);
});
