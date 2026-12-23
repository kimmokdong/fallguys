import test from 'node:test';
import assert from 'node:assert/strict';
import { canVote, eliminationQuota } from '../public/match.js';
import { setup, client, roomWhere, ofType, prepareRoom, barrier, waitFor } from './helpers.js';

const shortMaps = ['blink-trail', 'cloud-hop', 'neon-factory', 'rocket-road', 'rotating-maze', 'door-festival'];

async function lobby(t, count, settings = {}) {
  const app = await setup(t), peers = [];
  for (let i = 0; i < count; i++) {
    const peer = await client(app.url);
    peer.send({ type: i ? 'join' : 'create', code: peers[0]?.code, name: '젤리' + i });
    peers.push(Object.assign(peer, await peer.wait(ofType('welcome'))));
  }
  const room = app.rooms.get(peers[0].code);
  const game = { app, room, peers, get host() { return peers.find(p => p.id === room.hostId); } };
  game.host.send({ type: 'settings', mapId: 'cloud-hop', ...settings });
  await barrier(game.host);
  return game;
}

async function play(game) {
  const { host, peers, room } = game;
  const first = room.phase === 'lobby';
  if (first) await prepareRoom(peers.filter(p => p !== host), host, peers.length);
  host.messages.length = 0;
  host.send({ type: first ? 'start' : 'next' });
  return (await host.wait(roomWhere(r => r.phase === 'playing'))).room;
}

async function results({ room, host }) {
  const { startsAt } = room;
  return (await host.wait(roomWhere(r => r.phase === 'results' && r.startsAt === startsAt))).room;
}

function finish(p, time) { Object.assign(p.racer, { finished: true, finishTime: time }); }

// 실제 게임 틱에서 판정을 받되 이동만 생략합니다. 통과자 배열 순서가 레이스의 도착 순서입니다.
async function advance(game, passed = game.room.roundPlayers.slice(0, game.room.quota)) {
  const { room } = game;
  if (room.rule === 'race') passed.forEach((p, i) => finish(p, i + 1));
  else room.roundPlayers.filter(p => !passed.includes(p)).forEach((p, i) => Object.assign(p.racer, { eliminated: true, eliminatedAt: i + 1 }));
  if (passed.length < room.quota && room.rule === 'race') room.endsAt = Date.now() - 1;
  return results(game);
}

async function leave(peer) {
  peer.send({ type: 'leave' });
  await peer.wait(ofType('left'));
}

async function reconnect(game, index) {
  const old = game.peers[index], player = game.room.players.get(old.id);
  old.socket.terminate();
  await waitFor(() => !player.socket, '연결 끊김');
  const restored = await client(game.app.url);
  restored.send({ type: 'join', code: old.code, token: old.token });
  game.peers[index] = Object.assign(restored, await restored.wait(ofType('welcome')));
  assert.equal(restored.id, old.id);
  return (await restored.wait(roomWhere(r => r.phase === 'playing'))).room;
}

function checkStandings(room, count) {
  assert.equal(room.standings.length, count);
  assert.equal(new Set(room.standings.map(r => r.id)).size, count);
}

test('기본 켜짐, 방장만 불리언 설정, 대기실과 새 경기에서 부활전 상태 초기화', async t => {
  const game = await lobby(t, 10), { host, room, peers } = game;
  assert.equal(room.settings.revival, true);
  for (const revival of [null, 1, 'false', {}]) {
    host.send({ type: 'settings', revival, mutators: true });
    assert.match((await host.wait(ofType('error'))).message, /패자부활전/);
    assert.equal(room.settings.mutators, false);
  }
  peers[1].send({ type: 'settings', revival: false });
  assert.match((await peers[1].wait(ofType('error'))).message, /방장/);
  assert.equal(room.settings.revival, true);
  await play(game);
  assert.deepEqual((await advance(game)).nextRevival, { count: 2, quota: 1 });
  assert.equal((await play(game)).isRevival, true);
  await advance(game);
  host.send({ type: 'lobby' });
  const reset = (await host.wait(roomWhere(r => r.phase === 'lobby'))).room;
  assert.equal(reset.isRevival, false);
  assert.equal(reset.nextRevival, null);
  assert.equal(room.beforeRevival, null);
  assert.deepEqual(room.eliminationHistory, []);
  assert.ok(reset.players.every(p => !p.eliminated && !p.participating));
  await play(game);
  assert.deepEqual((await advance(game)).nextRevival, { count: 2, quota: 1 });
});

test('통과 방장 관전·응원, 주자와 관전자 재접속, 투표 보존·변경·시각 검사와 준결승 개표', async t => {
  const game = await lobby(t, 10, { mutators: true, characterMode: 'random' });
  const { room, peers } = game;
  const first = await play(game), before = await advance(game);
  const [a, b, c] = before.ballot.options;
  const vote = async (peer, startsAt, option) => {
    peer.send({ type: 'vote', startsAt, option });
    await barrier(peer);
  };
  await vote(peers[8], first.startsAt, a);
  await vote(peers[9], first.startsAt, b);
  const revival = await play(game);
  assert.equal(revival.round, 1);
  assert.equal(revival.isRevival, true);
  assert.equal(revival.rule, 'race');
  assert.equal(revival.isFinal, false);
  assert.ok(shortMaps.includes(revival.mapId) && revival.mapId !== first.mapId);
  assert.equal(revival.endsAt - revival.startsAt, 40_000);
  assert.equal(revival.mutator, null);
  assert.equal(revival.mutatorVoted, false);
  assert.equal(revival.ballot, null);
  assert.deepEqual(revival.players.map(p => p.character), first.players.map(p => p.character));
  assert.deepEqual(revival.players.filter(p => p.participating).map(p => p.id), peers.slice(8).map(p => p.id));
  assert.equal(canVote(room, room.roundPlayers[0]), false);
  assert.equal(canVote({ ...room, phase: 'countdown' }, room.roundPlayers[0]), false);
  await vote(peers[9], revival.startsAt, c);
  assert.deepEqual(room.ballot.votes, { 8: a, 9: b });
  for (const index of [0, 8]) {
    const snapshot = await reconnect(game, index);
    assert.equal(snapshot.isRevival, true);
    assert.equal(snapshot.startsAt, revival.startsAt);
    assert.equal(snapshot.ballot, null);
    assert.equal(snapshot.players[index].participating, index === 8);
  }
  const host = game.host, waiting = room.players.get(host.id), runner = room.roundPlayers[0];
  host.send({ type: 'view', watchId: runner.id });
  host.send({ type: 'input', z: 1 });
  host.send({ type: 'emote', startsAt: revival.startsAt, emote: 1 });
  peers[8].send({ type: 'input', z: 1 });
  await Promise.all([barrier(host), barrier(peers[8])]);
  assert.equal(waiting.socket.view.watchId, runner.id);
  assert.equal(waiting.racer, null);
  assert.equal(waiting.input.z, 0);
  assert.equal(runner.input.z, 1);
  assert.deepEqual((await peers[8].wait(ofType('emotes'))).list, [[0, 1]]);
  const ended = await advance(game);
  assert.deepEqual(ended.ballot.options, before.ballot.options);
  assert.deepEqual(ended.ballot.votes, { 9: b });
  assert.equal(ended.players[8].eliminated, false);
  assert.equal(ended.players[9].eliminated, true);
  await vote(peers[9], first.startsAt, a);
  await vote(peers[9], undefined, a);
  assert.deepEqual(room.ballot.votes, { 9: b });
  peers[8].send({ type: 'vote', startsAt: revival.startsAt, option: a });
  assert.match((await peers[8].wait(ofType('error'))).message, /투표/);
  await vote(peers[9], revival.startsAt, c);
  const semi = await play(game);
  assert.equal(semi.round, 2);
  assert.equal(semi.rule, 'survival');
  assert.equal(semi.quota, 5);
  assert.equal(semi.mutator, c);
  assert.equal(semi.mutatorVoted, true);
  assert.deepEqual(semi.ballot.votes, {});
  assert.equal(semi.endsAt - semi.startsAt, 60_000);
  room.endsAt = Date.now() - 1;
  assert.equal((await results(game)).nextRevival, null, '생존자가 많아도 다시 열지 않는다');
  assert.equal((await play(game)).round, 3);
});

test('탈락한 방장도 출발·진행 가능, 8명 중 2자리 경계 동점, 짧은 제한 시간과 미사용 맵 우선', async t => {
  const game = await lobby(t, 15), { room, host } = game;
  await play(game);
  const before = await advance(game, room.roundPlayers.slice(1, 8));
  assert.deepEqual(before.nextRevival, { count: 8, quota: 2 });
  room.settings.duration = 25;
  room.playedMaps = shortMaps.slice(0, -1);
  const revival = await play(game);
  assert.equal(revival.mapId, shortMaps.at(-1));
  assert.equal(revival.endsAt - revival.startsAt, 25_000);
  assert.equal(revival.quota, 2);
  assert.equal(room.roundPlayers[0].id, host.id);
  assert.equal(new Set(room.roundPlayers.map(p => p.racer.spawnX + ':' + p.racer.spawnZ)).size, 8);
  finish(room.roundPlayers[0], 1);
  await host.wait(roomWhere(r => r.phase === 'playing' && r.results.length === 1));
  finish(room.roundPlayers[1], 2);
  finish(room.roundPlayers[2], 2.0005);
  const ended = await results(game);
  assert.deepEqual(ended.results.filter(r => r.qualified).map(r => r.rank), [1, 2, 2]);
  assert.equal(ended.nextRevival, null);
  assert.equal(room.eliminationHistory.length, 5);
  assert.equal((await play(game)).quota, 5);
  assert.equal(room.roundPlayers.length, 10);
});

test('먼저 완주한 주자 퇴장 시 빈자리 충원, 2자리 중 한 명만 완주하면 한 명만 부활', async t => {
  const game = await lobby(t, 16), { room, peers } = game;
  await play(game);
  await advance(game, room.roundPlayers.slice(0, 8));
  await play(game);
  finish(room.roundPlayers[0], 1);
  await game.host.wait(roomWhere(r => r.phase === 'playing' && r.results.length === 1));
  await leave(peers[8]);
  finish(room.roundPlayers[1], 2);
  await game.host.wait(roomWhere(r => r.phase === 'playing' && r.results.some(p => p.id === peers[9].id)));
  room.endsAt = Date.now() - 1;
  const ended = await results(game);
  assert.deepEqual(ended.results.filter(p => p.qualified).map(p => p.id), [peers[9].id]);
  assert.equal(room.eliminationHistory.length, 7);
});

test('모든 주자가 퇴장해도 통과자만으로 준결승을 진행한다', async t => {
  const game = await lobby(t, 10);
  await play(game);
  await advance(game);
  await play(game);
  await Promise.all(game.peers.slice(8).map(leave));
  const ended = await results(game);
  assert.equal(ended.matchOver, false);
  assert.ok(ended.results.every(p => !p.qualified));
  assert.equal((await play(game)).quota, 5);
  assert.equal(game.room.roundPlayers.length, 8);
});

for (const [passed, revived] of [[5, 1], [4, 1], [1, 1], [1, 0], [0, 1], [0, 0]]) {
  test(`관전자 퇴장으로 통과자 ${passed}명, 부활자 ${revived}명일 때 합산해 다음 판 또는 종료 판정`, async t => {
    const game = await lobby(t, 10), { peers, room } = game;
    await play(game);
    await advance(game);
    await play(game);
    await Promise.all(peers.slice(passed, 8).map(leave));
    assert.equal(room.phase, 'playing');
    const ended = await advance(game, room.roundPlayers.slice(0, revived));
    const total = passed + revived;
    assert.equal(ended.matchOver, total <= 1);
    assert.equal(ended.winnerId, total === 1 ? peers[passed ? 0 : 8].id : null);
    if (ended.matchOver) checkStandings(ended, 10);
    else {
      const next = await play(game);
      assert.equal(next.isFinal, total <= 5);
      assert.equal(room.roundPlayers.length, total);
      assert.equal(next.quota, total <= 5 ? 1 : 4);
      checkStandings(await advance(game, room.roundPlayers.slice(0, 1)), 10);
    }
  });
}

for (const outcome of ['우승', '준결승 탈락', '결승 탈락']) {
  test(`12명, 1라운드 탈락자가 부활한 뒤 ${outcome}해도 최종 기록은 한 번만 남는다`, async t => {
    const game = await lobby(t, 12), { room, peers } = game;
    await play(game);
    await advance(game);
    assert.equal((await play(game)).rule, 'survival');
    assert.deepEqual((await advance(game)).nextRevival, { count: 6, quota: 1 });
    const revived = room.players.get(peers[10].id);
    const original = structuredClone(room.eliminationHistory.filter(p => p.id !== revived.id));
    await play(game);
    await advance(game, [revived]);
    assert.deepEqual(room.eliminationHistory, original);
    const semi = await play(game);
    assert.equal(semi.round, 3);
    assert.equal(semi.rule, 'race');
    assert.equal(semi.quota, 4);
    assert.equal(room.roundPlayers.length, 7);
    const others = room.roundPlayers.filter(p => p !== revived);
    await advance(game, outcome === '준결승 탈락' ? others.slice(0, 4) : [revived, ...others.slice(0, 3)]);
    assert.equal((await play(game)).isFinal, true);
    const final = await advance(game, [outcome === '우승' ? revived : others[0]]);
    assert.equal(final.matchOver, true);
    checkStandings(final, 12);
    const row = final.standings.find(r => r.id === revived.id);
    if (outcome === '우승') {
      assert.equal(row.status, 'winner');
      assert.equal(row.rank, 1);
      assert.equal(final.winnerId, revived.id);
    } else {
      assert.equal(row.status, 'eliminated');
      assert.equal(row.eliminationRound, outcome === '준결승 탈락' ? 3 : 4);
      assert.equal(row.rank, outcome === '준결승 탈락' ? 5 : 2);
    }
    for (const record of original) {
      const ranked = final.standings.find(r => r.id === record.id);
      assert.equal(ranked.eliminationRound, record.eliminationRound);
      assert.equal(ranked.roundRank, record.rank);
      assert.equal(ranked.time, record.time);
    }
  });
}

test('팀전에서 부활한 팀이 다시 뛰고 우승하면 생존 수와 최고 진출 라운드가 바뀐다', async t => {
  const game = await lobby(t, 10, { teams: 3 }), { room } = game;
  const players = [...room.players.values()];
  players.forEach((p, i) => { p.team = i < 8 ? i % 2 : 2; });
  await play(game);
  const before = await advance(game);
  assert.equal(before.teamStandings.find(r => r.team === 2).alive, 0);
  await play(game);
  const revived = await advance(game);
  assert.deepEqual(revived.teamStandings.find(r => r.team === 2), { team: 2, alive: 1, total: 2, winner: false, bestRound: 1 });
  await play(game);
  const semi = await advance(game, [...players.slice(0, 4), players[8]]);
  assert.equal(semi.teamStandings.find(r => r.team === 2).bestRound, 2);
  await play(game);
  const final = await advance(game, [players[8]]);
  checkStandings(final, 10);
  assert.deepEqual(final.teamStandings[0], { team: 2, alive: 1, total: 2, winner: true, bestRound: 3 });
});

test('통과자가 모두 같은 팀이면 부활전 없이 팀 우승', async t => {
  const game = await lobby(t, 10, { teams: 2 });
  [...game.room.players.values()].forEach((p, i) => { p.team = i < 8 ? 0 : 1; });
  await play(game);
  const final = await advance(game);
  assert.equal(final.matchOver, true);
  assert.equal(final.nextRevival, null);
  assert.equal(final.teamStandings[0].winner, true);
  assert.equal(final.standings.filter(r => r.status === 'winner').length, 8);
});

test('부활전에서 관전하던 팀의 전원 퇴장 뒤 부활한 팀까지 합쳐 승부를 계속한다', async t => {
  const game = await lobby(t, 10, { teams: 3 }), { peers, room } = game;
  [...room.players.values()].forEach((p, i) => { p.team = i < 7 ? 0 : i === 7 ? 1 : 2; });
  await play(game);
  await advance(game);
  await play(game);
  await leave(peers[7]);
  const revived = await advance(game);
  assert.equal(revived.matchOver, false);
  await play(game);
  const final = await advance(game, room.roundPlayers.slice(0, 5));
  assert.equal(final.matchOver, true);
  assert.deepEqual(final.teamStandings.find(r => r.team === 1), { team: 1, alive: 0, total: 1, bestRound: 1, winner: false });
  assert.equal(final.teamStandings[0].team, 0);
  checkStandings(final, 10);
});

test('생존에서 곧바로 5명만 남으면 결승, 결승과 재결승 동점 뒤에도 부활전 없음', async t => {
  t.mock.method(Math, 'random', () => 0);
  const game = await lobby(t, 10, { mapId: 'log-lake' }), { room } = game;
  await play(game);
  assert.equal((await advance(game, room.roundPlayers.slice(0, 5))).nextRevival, null);
  for (let i = 0; i < 2; i++) {
    const final = await play(game);
    assert.equal(final.isFinal, true);
    assert.equal(final.rule, 'race');
    room.roundPlayers.slice(0, 2).forEach(p => finish(p, 1));
    const tied = await results(game);
    assert.equal(tied.tieBreak, true);
    assert.equal(tied.nextRevival, null);
  }
  await play(game);
  assert.equal((await advance(game)).matchOver, true);
});

test('예고 뒤 탈락자가 나가 한 명만 남으면 건너뛰고 정규 판으로 간다', async t => {
  const game = await lobby(t, 10);
  await play(game);
  assert.ok((await advance(game)).nextRevival);
  await leave(game.peers[9]);
  await game.host.wait(roomWhere(r => r.phase === 'results' && r.players.length === 9 && !r.nextRevival));
  const semi = await play(game);
  assert.equal(semi.round, 2);
  assert.equal(semi.rule, 'survival');
  assert.equal(semi.isRevival, false);
});

test('예고 후 8명에서 7명으로 줄면 한 자리로 바꾸고, 미완주해도 앞선 표를 개표한다', async t => {
  const game = await lobby(t, 16, { mutators: true }), { room, peers, host } = game;
  await play(game);
  const first = await advance(game, room.roundPlayers.slice(0, 8));
  assert.deepEqual(first.nextRevival, { count: 8, quota: 2 });
  const option = first.ballot.options[0];
  peers[8].send({ type: 'vote', startsAt: first.startsAt, option });
  await barrier(peers[8]);
  await leave(peers[15]);
  await host.wait(roomWhere(r => r.nextRevival?.count === 7 && r.nextRevival.quota === 1));
  const history = structuredClone(room.eliminationHistory);
  room.playedMaps = [...shortMaps];
  const opened = await play(game);
  assert.equal(opened.quota, 1);
  assert.ok(shortMaps.includes(opened.mapId));
  const ended = await advance(game, []);
  assert.ok(ended.results.every(r => !r.qualified));
  assert.deepEqual(room.eliminationHistory, history);
  assert.deepEqual(ended.ballot.votes, { 8: option });
  assert.equal((await play(game)).mutator, option);
});

for (const returns of [false, true]) {
  test(returns ? '유일하게 부활한 다른 팀원이 결과 발표 중 나가면 남은 팀 우승' : '관전 중 한 팀만 남고 아무도 부활하지 못하면 그 팀 우승', async t => {
    const game = await lobby(t, 10, { teams: 2 }), { room, peers, host } = game;
    [...room.players.values()].forEach((p, i) => { p.team = i < 7 ? 0 : 1; });
    await play(game);
    await advance(game);
    await play(game);
    await leave(peers[7]);
    let ended = await advance(game, returns ? [room.roundPlayers[0]] : []);
    if (returns) {
      assert.equal(ended.matchOver, false);
      await leave(peers[8]);
      ended = (await host.wait(roomWhere(r => r.phase === 'results' && r.matchOver))).room;
    }
    assert.equal(ended.matchOver, true);
    assert.equal(ended.teamStandings[0].team, 0);
    assert.equal(ended.teamStandings[0].winner, true);
    assert.equal(ended.standings.filter(r => r.status === 'winner').length, 7);
    checkStandings(ended, 10);
  });
}

for (const matchMode of ['single', 'series']) {
  test(`${matchMode}에서는 탈락전 설정이 켜져 있어도 모든 참가자가 기존 규칙으로 뛴다`, async t => {
    const game = await lobby(t, 10, { matchMode }), { room } = game;
    await play(game);
    room.roundPlayers.slice(0, 8).forEach((p, i) => finish(p, i + 1));
    room.endsAt = Date.now() - 1;
    const ended = await results(game);
    assert.equal(ended.nextRevival, null);
    assert.equal(ended.isRevival, false);
    assert.equal(ended.scores.length, 10);
    assert.ok(ended.players.every(p => !p.eliminated));
    if (matchMode === 'series') {
      assert.equal((await play(game)).round, 2);
      assert.equal(room.roundPlayers.length, 10);
    }
  });
}

// 같은 명단으로 끈 경기와 켠 경기를 모두 진행합니다. 생존도 정원만큼만 남깁니다.
test('6~30명 전 구간의 정규 판 수와 준결승 정원', async t => {
  for (let count = 6; count <= 30; count++) await t.test(count + '명', async t => {
    const game = await lobby(t, count, { revival: false }), { room, host } = game;
    async function run(enabled) {
      const sizes = [];
      let revivals = 0;
      for (let step = 0; step < 8; step++) {
        const opened = await play(game), size = room.roundPlayers.length;
        const afterRevival = sizes.at(-1) < 0;
        if (opened.isRevival) {
          assert.ok(enabled);
          assert.equal(++revivals, 1);
          assert.equal(opened.round, sizes.length);
          assert.equal(opened.quota, size >= 8 ? 2 : 1);
          sizes.push(-opened.quota);
        } else {
          assert.equal(opened.round, sizes.length - revivals + 1);
          const normal = eliminationQuota(size, opened.round);
          assert.equal(opened.quota, opened.isFinal ? 1 : afterRevival ? Math.min(5, normal) : normal);
          sizes.push(size);
        }
        const ended = await advance(game);
        if (ended.matchOver) {
          assert.equal(opened.isFinal, true);
          assert.equal(revivals, Number(enabled && count >= 10));
          checkStandings(ended, count);
          return { rounds: ended.round, sizes };
        }
        const passed = ended.results.filter(r => r.qualified).length;
        const eligible = enabled && !revivals && passed > 5 && count - passed >= 2 && eliminationQuota(passed, ended.round + 1) <= 5;
        assert.equal(Boolean(ended.nextRevival), eligible);
      }
      assert.fail('경기가 끝나지 않았습니다.');
    }
    const off = await run(false);
    host.send({ type: 'lobby' });
    await host.wait(roomWhere(r => r.phase === 'lobby'));
    host.send({ type: 'settings', revival: true });
    await host.wait(roomWhere(r => r.settings.revival));
    const on = await run(true);
    assert.equal(on.rounds, off.rounds);
    if (count === 30) assert.deepEqual(on.sizes, [30, 24, 15, -2, 10, 5]);
    if (count === 12) assert.deepEqual(on.sizes, [12, 10, -1, 7, 4]);
    t.diagnostic(`정규 판 수 끔 ${off.rounds} / 켬 ${on.rounds} · ${on.sizes.map(n => n < 0 ? '부활 ' + -n : n).join(' → ')}`);
  });
});
