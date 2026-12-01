import test from 'node:test';
import assert from 'node:assert/strict';
import { playerEvents, rushFactor, RankTracker, Streak, Shake } from '../public/juice.js';
import { Particles } from '../public/fx.js';
import { GameMusic } from '../public/music.js';
import * as THREE from 'three';

const base = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grounded: true, finished: false, eliminated: false, checkpoint: -1, fallCount: 0, jumpCount: 0, landCount: 0, springCount: 0, diveCooldown: 0, bumpTime: 0, hitCooldown: 0 };
const types = (previous, next) => playerEvents(previous, next).map(event => event.type);

test('타격감: 상태 변화에서 사건을 한 번씩만 고른다', () => {
  assert.deepEqual(types(null, base), []);
  assert.deepEqual(types(base, { ...base }), [], '변화가 없으면 사건도 없다');
  assert.deepEqual(types(base, { ...base, jumpCount: 1 }), ['jump']);
  assert.deepEqual(types({ ...base, vy: -16 }, { ...base, landCount: 1 }), ['land']);
  assert.deepEqual(types(base, { ...base, checkpoint: 0 }), ['checkpoint']);
  assert.deepEqual(types(base, { ...base, diveCooldown: 1.2 }), ['dive']);
  assert.deepEqual(types(base, { ...base, eliminated: true }), ['out']);
  assert.deepEqual(types({ ...base, eliminated: true }, { ...base, eliminated: true }), []);
  assert.deepEqual(types(base, { ...base, finished: true, finishTime: 12 }), ['finish']);
});

test('타격감: 낙하 복귀와 탄성 기믹은 피격으로 세지 않는다', () => {
  // 복귀 직후에는 서버가 hitCooldown을 올리지만 맞은 것이 아니다.
  assert.deepEqual(types(base, { ...base, fallCount: 1, hitCooldown: .8 }), ['respawn']);
  assert.deepEqual(types(base, { ...base, springCount: 1, hitCooldown: .55, vx: 12 }), ['spring']);
  const light = playerEvents(base, { ...base, bumpTime: .22, vx: 2 })[0];
  const heavy = playerEvents(base, { ...base, hitCooldown: .3, vx: 20 })[0];
  assert.equal(light.type, 'hit'); assert.equal(heavy.type, 'hit');
  assert.ok(light.power < .7 && heavy.power >= .7, '펀치 벽처럼 크게 날아갈 때만 강한 충격');
  assert.ok(playerEvents({ ...base, vy: -2 }, { ...base, landCount: 1 })[0].power < .55, '낮은 착지는 화면을 흔들지 않는다');
});

test('타격감: 속도감은 평소 달리기·빙판 속도에서 켜지지 않는다', () => {
  assert.equal(rushFactor(10), 0); assert.equal(rushFactor(11.5), 0);
  assert.ok(rushFactor(19) > .5); assert.equal(rushFactor(40), 1);
});

test('추월 알림: 잠깐 유지된 순위 변화만 알리고 선두를 구분한다', () => {
  const tracker = new RankTracker(.5);
  assert.equal(tracker.update(5, 0), null, '첫 순위는 기준만 잡는다');
  assert.equal(tracker.update(4, .1), null);
  assert.equal(tracker.update(5, .2), null, '바로 되돌아온 순위는 무시');
  assert.equal(tracker.update(5, 2), null);
  assert.equal(tracker.update(3, 2.1), null);
  assert.deepEqual(tracker.update(3, 2.7), { gained: 2, rank: 3, lead: false });
  assert.equal(tracker.update(3, 3), null, '같은 순위는 다시 알리지 않는다');
  tracker.update(1, 3.1);
  assert.deepEqual(tracker.update(1, 3.7), { gained: 2, rank: 1, lead: true });
  tracker.update(2, 4);
  assert.deepEqual(tracker.update(2, 4.6), { gained: -1, rank: 2, lead: false });
  assert.equal(tracker.update(null, 5), null);
  assert.equal(tracker.update(1, 5.1), null, '완주·탈락 뒤에는 기준을 새로 잡는다');
});

test('연속 추월과 흔들림: 간격이 벌어지면 처음으로, 흔들림은 잦아든다', () => {
  const streak = new Streak(4, 3);
  assert.deepEqual([streak.hit(0), streak.hit(1), streak.hit(2), streak.hit(3), streak.hit(4)], [0, 1, 2, 3, 3]);
  assert.equal(streak.hit(20), 0);
  const shake = new Shake(.6, 9);
  assert.deepEqual(shake.step(.016, 1), { x: 0, y: 0 });
  shake.add(1); shake.add(.2);
  assert.ok(Math.abs(shake.amount - .6) < 1e-9, '약한 충격이 큰 흔들림을 줄이지 않는다');
  for (let i = 0; i < 90; i++) { const offset = shake.step(1 / 60, i / 60); assert.ok(Math.abs(offset.x) <= .6 && Math.abs(offset.y) <= .6); }
  assert.equal(shake.amount, 0, '1.5초 안에 완전히 멈춘다');
});

test('조각 효과: 한도를 넘지 않고 수명이 끝나면 비운다', () => {
  const particles = new Particles(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 40);
  for (let i = 0; i < 10; i++) particles.emit('stars', 0, 0, 0);
  assert.equal(particles.items.length, 40);
  particles.emit('없는 효과', 0, 0, 0);
  particles.update(.1);
  assert.equal(particles.mesh.count, 40);
  particles.emit('pop', 1, 2, 3, { color: '#ff0000', scale: .1 });
  assert.equal(particles.items.at(-1).color, '#ff0000');
  for (let i = 0; i < 30; i++) particles.update(.06);
  assert.equal(particles.mesh.count, 0); assert.equal(particles.items.length, 0);
});

test('막판 음악 가속: 빠르게 튼 구간도 실제 재생한 위치에서 이어 듣는다', async t => {
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }));
  const context = {
    state: 'running', currentTime: 0, sources: [],
    createGain() { return { gain: { value: 1 }, connect() {} }; },
    async decodeAudioData() { return { duration: 120 }; },
    createBufferSource() {
      const source = { playbackRate: { value: 1, setTargetAtTime(value) { this.value = value; } }, connect() {}, disconnect() {}, start(time, offset) { this.offset = offset; }, stop() {} };
      this.sources.push(source); return source;
    },
  };
  const music = new GameMusic(context, {});
  music.setPlaying(true); await new Promise(resolve => setImmediate(resolve));
  context.currentTime = 50; music.setRate(1.1);
  assert.equal(context.sources[0].playbackRate.value, 1.1);
  context.currentTime = 60; music.setPlaying(false);
  music.setPlaying(true); await new Promise(resolve => setImmediate(resolve));
  assert.ok(Math.abs(context.sources[1].offset - 61) < 1e-9, '50초 + 10초×1.1배');
  assert.equal(context.sources[1].playbackRate.value, 1.1, '다시 틀 때도 배속 유지');
  music.setRate(1);
  assert.equal(context.sources[1].playbackRate.value, 1);
});
