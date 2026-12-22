// 탈락자 투표 · 응원 · 이색 상장 · 점수전 생존 배점
import test from 'node:test';
import assert from 'node:assert/strict';
import { MUTATORS, allowedMutators, ballotOptions, ballotWinner } from '../public/mutators.js';
import { addRoundScores, roundAwards, roundPoints, sharedRank, trackWorstRanks } from '../public/results.js';
import { createCourse, createRacer, stepPlayers } from '../public/world.js';
import { setup, client, roomWhere, ofType, prepareRoom, barrier } from './helpers.js';

test('투표 후보는 이번 규칙을 뺀 서로 다른 셋이고, 최다 득표·동점 추첨·무투표를 구분한다', () => {
  for (const current of [null, ...MUTATORS.map(item => item.id)]) for (const random of [() => 0, () => .5, () => .999999]) {
    const options = ballotOptions(current, random);
    assert.equal(new Set(options).size, 3);
    assert.ok(options.every(id => id !== current && MUTATORS.some(item => item.id === id)));
  }
  const options = ['ice', 'fog', 'mini'];
  assert.equal(ballotWinner(options, ['fog', 'ice', 'fog', undefined]), 'fog');
  assert.equal(ballotWinner(options, ['ice', 'mini'], () => 0), 'ice');
  assert.equal(ballotWinner(options, ['ice', 'mini'], () => .99), 'mini');
  assert.equal(ballotWinner(options, [undefined, 'turbo']), null);
});

test('생존 배점: 함께 살아남으면 순위 점수를 나누고 판마다 총점이 레이스와 같다', () => {
  const survival = (count, alive) => Array.from({ length: count }, (_, i) => ({ id: String(i), status: i < alive ? 'survived' : 'eliminated', rank: i < alive ? 1 : i + 1 }));
  const points = rows => rows.map(row => roundPoints(row, rows.length, sharedRank(row, rows)));
  assert.deepEqual(points(survival(4, 1)), [5, 4, 2, 1]);
  const many = points(survival(30, 20));
  assert.equal(many[0], 21); assert.equal(many[19], 21); assert.equal(many[20], 10); assert.equal(many[29], 1);
  assert.ok(points(survival(30, 30)).every(score => score === 16));
  const race = Array.from({ length: 30 }, (_, i) => roundPoints({ status: 'finished', rank: i + 1 }, 30)).reduce((a, b) => a + b);
  for (let alive = 1; alive <= 30; alive++) {
    const rows = points(survival(30, alive));
    assert.ok(Math.abs(rows.reduce((a, b) => a + b) - race) <= alive / 2, '반올림 말고는 총점이 같다');
    assert.ok(rows.every((score, i) => score > 0 && (!i || score <= rows[i - 1])));
  }
  const scores = addRoundScores([], survival(4, 2).map(row => ({ ...row, name: row.id })));
  assert.deepEqual(scores.map(row => [row.score, row.completed, row.wins]), [[5, 1, 1], [5, 1, 1], [2, 0, 0], [1, 0, 0]]);
});

test('이색 상장: 밀치기·오뚝이·역전 기준, 동점은 낮은 순위, 퇴장자 제외', () => {
  const player = (id, racer, withdrawn = false) => ({ id, withdrawn, racer: { hits: 0, fallCount: 0, worstRank: 0, ...racer } });
  const row = (id, rank) => ({ id, name: id, rank, status: rank ? 'finished' : 'dnf' });
  const results = [row('a', 1), row('b', 2), row('c', 3), row('d', null)];
  const awards = roundAwards([player('a', { hits: 3, worstRank: 4 }), player('b', { hits: 3, fallCount: 2 }), player('c', { fallCount: 2, worstRank: 5 }), player('d', { fallCount: 9, worstRank: 9 })], results);
  assert.deepEqual(awards.map(a => [a.id, a.playerId, a.value]), [['push', 'b', 3], ['tumbler', 'c', 2], ['comeback', 'a', 3]]);
  assert.deepEqual(roundAwards([player('a', { hits: 1, fallCount: 1, worstRank: 3 })], results), [], '기준에 못 미치면 상을 만들지 않는다');
  assert.deepEqual(roundAwards([player('a', { hits: 9 }, true)], results), []);
  const racers = [{ progress: .2 }, { progress: .9 }, { progress: .5 }];
  trackWorstRanks(racers, 2);
  assert.deepEqual(racers.map(r => r.worstRank), [5, 3, 4]);
  racers[0].progress = 1; trackWorstRanks(racers, 2);
  assert.deepEqual(racers.map(r => r.worstRank), [5, 4, 5], '가장 뒤처졌던 순위를 유지한다');
});

test('슬라이딩으로 맞힌 횟수는 한 번에 한 명당 한 번만 센다', () => {
  const course = createCourse('jelly-garden'), attacker = createRacer(0, 2), target = createRacer(1, 2);
  Object.assign(attacker, { x: 0, z: 2 }); Object.assign(target, { x: 0, z: 4.2 });
  for (let i = 0; i < 20; i++) stepPlayers([attacker, target], [{ x: 0, z: 1, dive: i === 0 }, { x: 0, z: 0 }], course, 5 + i / 30, 1 / 30);
  assert.equal(attacker.hits, 1); assert.equal(target.hits, 0);
});

test('서버: 탈락자만 투표하고, 다음 판은 뽑힌 규칙을 쓸 수 있는 맵에서 열린다', async t => {
  const app = await setup(t), host = await client(app.url);
  host.send({ type: 'create', name: '투표 방장' }); const welcome = await host.wait(ofType('welcome'));
  const guests = [];
  for (let i = 0; i < 14; i++) { const guest = await client(app.url); guest.send({ type: 'join', code: welcome.code, name: '투표' + i }); Object.assign(guest, await guest.wait(ofType('welcome'))); guests.push(guest); }
  host.send({ type: 'settings', matchMode: 'elimination', mapId: 'jelly-garden', mutators: true });
  await host.wait(roomWhere(r => r.settings.mutators)); await prepareRoom(guests, host, 15);
  host.send({ type: 'start' }); await host.wait(roomWhere(r => r.phase === 'playing'));
  const room = app.rooms.get(welcome.code);
  assert.equal(room.ballot.options.includes(room.mutator), false);
  host.send({ type: 'vote', option: room.ballot.options[0] });
  assert.match((await host.wait(ofType('error'))).message, /투표할 수 없어요/, '뛰는 사람은 투표하지 못한다');
  guests.slice(0, 12).forEach((g, i) => Object.assign(room.players.get(g.id).racer, { finished: true, finishTime: 10 + i }));
  const ended = (await host.wait(roomWhere(r => r.phase === 'results'))).room;
  assert.equal(ended.mutatorVoted, false); assert.equal(ended.ballot.options.length, 3);
  // 빙판은 여섯 맵에서 쓸 수 없으므로 맵 고르기까지 확인할 수 있습니다.
  room.ballot.options = ['fog', 'ice', 'mini'];
  host.send({ type: 'vote', option: 'turbo' }); assert.match((await host.wait(ofType('error'))).message, /투표/, '후보가 아닌 규칙은 거절한다');
  guests[0].send({ type: 'vote', option: 'fog' }); assert.match((await guests[0].wait(ofType('error'))).message, /투표/, '통과한 사람은 투표하지 못한다');
  host.send({ type: 'vote', option: 'fog' }); host.send({ type: 'vote', option: 'ice' });
  guests[12].send({ type: 'vote', option: 'ice' }); guests[13].send({ type: 'vote', option: 'mini' });
  const seen = await guests[0].wait(m => m.type === 'ballot' && Object.keys(m.ballot.votes).length === 3);
  assert.deepEqual(Object.values(seen.ballot.votes).sort(), ['ice', 'ice', 'mini'], '마지막으로 고른 표만 남는다');
  guests[13].send({ type: 'leave' }); await guests[13].wait(ofType('left'));
  assert.equal(Object.keys(room.ballot.votes).length, 2, '나간 사람의 표는 지운다');
  host.send({ type: 'next' });
  const second = (await host.wait(roomWhere(r => r.round === 2 && r.phase !== 'results'))).room;
  assert.equal(second.mutator, 'ice'); assert.equal(second.mutatorVoted, true);
  assert.ok(allowedMutators(second.mapId).some(item => item.id === 'ice'));
  assert.deepEqual(second.ballot.votes, {}, '새 판에는 새 투표를 연다'); assert.equal(second.ballot.options.includes('ice'), false);
  await host.wait(roomWhere(r => r.round === 2 && r.phase === 'playing'));
  host.send({ type: 'vote', option: second.ballot.options[1] });
  await host.wait(m => m.type === 'ballot' && Object.keys(m.ballot.votes).length === 1);
  room.roundPlayers.slice(1).forEach(p => Object.assign(p.racer, { eliminated: true, eliminatedAt: 9 }));
  const final = (await host.wait(roomWhere(r => r.round === 2 && r.phase === 'results'))).room;
  assert.equal(final.matchOver, true); assert.equal(final.ballot, null, '경기가 끝나면 투표를 닫는다');
});

test('서버: 투표한 규칙을 쓸 수 있는 맵이 모든 다음 판 종류에 있다', async () => {
  const { MAPS } = await import('../public/world.js');
  for (const { id } of MUTATORS) for (const rule of ['race', 'survival']) for (const final of [false, true]) {
    const maps = MAPS.filter(m => m.rules.includes(rule) && (!final || m.final) && allowedMutators(m.id).some(item => item.id === id));
    assert.ok(maps.length >= 2, `${id} ${rule} ${final}`);
  }
});

test('서버: 감정표현은 모아서 보내고 1초에 한 번만 받으며 대기실·잘못된 값은 무시한다', async t => {
  const app = await setup(t), host = await client(app.url);
  host.send({ type: 'create', name: '응원' }); const welcome = await host.wait(ofType('welcome'));
  const guest = await client(app.url); guest.send({ type: 'join', code: welcome.code, name: '친구' }); const joined = await guest.wait(ofType('welcome'));
  const room = app.rooms.get(welcome.code);
  host.send({ type: 'emote', emote: 0 }); await barrier(host); assert.equal(room.emotes.length, 0, '대기실에서는 보내지 않는다');
  await prepareRoom([guest], host, 2); host.send({ type: 'start' }); await host.wait(roomWhere(r => r.phase === 'playing'));
  for (const emote of [-1, 4, 1.5, '0', null]) host.send({ type: 'emote', emote });
  await barrier(host); assert.equal(room.emotes.length, 0);
  host.send({ type: 'emote', emote: 2 }); host.send({ type: 'emote', emote: 1 }); guest.send({ type: 'emote', emote: 3 });
  const message = await guest.wait(ofType('emotes'));
  assert.deepEqual(message.list.sort((a, b) => a[0] - b[0]), [[room.players.get(welcome.id).netId, 2], [room.players.get(joined.id).netId, 3]]);
  assert.equal(room.emotes.length, 0);
});
