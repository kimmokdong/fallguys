import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, createCourse, createRacer, stepPlayers } from '../public/world.js';
import { allowedMutators, mutatorPhysics } from '../public/mutators.js';

// 같은 장애물 위상과 진입 위치에서 해당 부스터 하나만 빼고 비교합니다.
function measure(course, pad, index, enabled, rules) {
  let falls = 0, fallsAt4 = 0, reached = 0, frames = 0, boosts = 0;
  for (let s = 0; s < 30; s++) for (const lane of [-1, 0, 1]) {
    const c = createCourse(course.id, 'race', course.seed);
    if (!enabled) c.platforms = c.platforms.filter(t => t.id !== pad.id);
    if (rules) c.physics = mutatorPhysics(rules[s % rules.length].id);
    const start = pad.openAt + 1 + .37 * s, a = c.path[index];
    const p = Object.assign(createRacer(), {
      x: a.x - pad.dirZ * lane, y: a.y, z: a.z + pad.dirX * lane, checkpoint: index - 1,
    });
    let goal = index + 1, arrival = 0;
    // 도착해도 4초까지는 코너 낙하를 셉니다. 통나무에 막힌 빙판은 최대 20초까지 봅니다.
    for (let f = 1; f <= 600; f++) {
      const dx = c.path[goal].x - p.x, dz = c.path[goal].z - p.z, d = Math.hypot(dx, dz);
      if (d < 2.5) {
        arrival ||= f;
        if (c.path[goal + 1]) goal++;
      }
      stepPlayers([p], [{ x: dx / (d || 1), z: dz / (d || 1) }], c, start + f / 30, 1 / 30);
      if (p.fallCount && f <= 120) fallsAt4++;
      if (p.fallCount || (arrival && f >= 120)) break;
    }
    if (p.springSource === pad.id) boosts++;
    if (p.fallCount) falls++;
    if (arrival) { reached++; frames += arrival; }
    assert.ok(arrival || p.fallCount, `${c.id} 깃발${index} ${start}초 차선${lane} 미도착`);
  }
  return { falls, fallsAt4, reached, boosts, time: frames / reached / 30 };
}

const hasBoost = t => t.openAt && t.type === 'boost';
const maps = MAPS.filter(m => m.rules.includes('race') && createCourse(m.id).platforms.some(hasBoost));

test('역전 부스터는 여섯 레이스 맵에 남아 있다', () => {
  for (const id of ['jelly-garden', 'spin-city', 'ice-express', 'wind-valley', 'candy-climb', 'chaos-crown']) {
    assert.ok(maps.some(m => m.id === id), id);
  }
});

for (const map of maps) test(map.name + ': 장애물과 함께 부스터마다 30개 시각 × 3개 차선으로 달린다', () => {
  for (const [seed, rules] of [[0], [1], [1, allowedMutators(map.id)]]) {
    const course = createCourse(map.id, 'race', seed);
    assert.equal(!!course.mirrored, seed === 1);
    for (const pad of course.platforms.filter(hasBoost)) {
      const index = course.path.findIndex(a => Math.hypot(a.x - pad.x, a.z - pad.z) < 5);
      assert.ok(index >= 0 && course.path[index + 1]);
      const off = measure(course, pad, index, false, rules), on = measure(course, pad, index, true, rules);
      const detail = JSON.stringify({ seed, rules: !!rules, index, off, on });
      assert.ok(on.boosts > 0 && off.boosts === 0, detail);
      assert.ok(on.fallsAt4 <= off.fallsAt4 + 3, detail);
      assert.ok(on.falls <= off.falls + 3, detail);
      assert.ok(on.time < off.time, detail);
    }
  }
});
