import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MAPS } from '../public/world.js';
import { startingSlots } from '../public/match.js';
import { CHARACTERS, COLORS } from '../public/catalog.js';
import { setup, client, roomWhere, ofType, prepareRoom, barrier, waitFor } from './helpers.js';

test('12인 탈락전: 1라운드 80% 통과, 탈락한 방장 재접속·관전·다음 판 시작, 마지막 한 명 우승',async t=>{
  const app=await setup(t),host=await client(app.url);
  host.send({type:'create',name:'관전 방장'}); const welcome=await host.wait(ofType('welcome'));
  assert.match(welcome.code,/^[0-9]{6}$/);
  const guests=[];
  for(let i=0;i<11;i++) { const p=await client(app.url); p.send({type:'join',code:welcome.code,name:'탈락전'+i}); Object.assign(p,await p.wait(ofType('welcome'))); guests.push(p); }
  host.send({type:'settings',matchMode:'elimination',mapId:'jelly-garden',duration:60});
  await host.wait(roomWhere(r=>r.settings.duration===60)); await prepareRoom(guests,host,12);
  host.send({type:'start'}); await host.wait(roomWhere(r=>r.phase==='playing'));
  const room=app.rooms.get(welcome.code); assert.equal(room.quota,10); assert.equal(room.mapId,'jelly-garden');
  guests.slice(0,10).forEach((p,i)=>Object.assign(room.players.get(p.id).racer,{finished:true,finishTime:10+i}));
  const r1=(await host.wait(roomWhere(r=>r.phase==='results'&&r.round===1))).room;
  assert.equal(r1.matchOver,false); assert.equal(r1.results.filter(r=>r.qualified).length,10); assert.equal(r1.players.find(p=>p.id===welcome.id).eliminated,true);
  host.socket.terminate(); const restored=await client(app.url); restored.send({type:'join',code:welcome.code,token:welcome.token});
  await restored.wait(ofType('welcome')); const rejoined=(await restored.wait(roomWhere(r=>r.phase==='results'))).room;
  assert.equal(rejoined.players.find(p=>p.id===welcome.id).eliminated,true);
  restored.send({type:'next'}); const r2=(await restored.wait(roomWhere(r=>r.phase==='playing'&&r.round===2))).room;
  assert.equal(r2.rule,'survival'); assert.notEqual(r2.mapId,'jelly-garden'); assert.equal(room.players.get(welcome.id).racer,null);
  restored.send({type:'input',z:1,jump:true}); await barrier(restored); assert.equal(room.players.get(welcome.id).input.z,0);
  room.roundPlayers.slice(3).forEach(p=>Object.assign(p.racer,{eliminated:true,eliminatedAt:10}));
  const r2end=(await restored.wait(roomWhere(r=>r.phase==='results'&&r.round===2))).room;
  assert.equal(r2end.results.filter(r=>r.qualified).length,3);
  restored.send({type:'next'}); await restored.wait(roomWhere(r=>r.phase==='playing'&&r.round===3)); assert.equal(room.isFinal,true);
  const champion=room.roundPlayers[0];
  if(room.rule==='race') Object.assign(champion.racer,{finished:true,finishTime:8});
  else room.roundPlayers.slice(1).forEach(p=>Object.assign(p.racer,{eliminated:true,eliminatedAt:8}));
  const final=(await restored.wait(roomWhere(r=>r.phase==='results'&&r.round===3))).room;
  assert.equal(final.matchOver,true); assert.equal(final.winnerId,champion.id); assert.equal(final.standings.length,12);
  restored.send({type:'next'}); assert.match((await restored.wait(ofType('error'))).message,/다음 라운드/);
  restored.send({type:'lobby'}); const lobby=(await restored.wait(roomWhere(r=>r.phase==='lobby'))).room;
  assert.ok(lobby.players.every(p=>!p.eliminated));
});

test('생존 결승 시간 동률은 레이스 재결승, 전원 미완주는 우승자 없음, 맵 호환 검증',async t=>{
  const app=await setup(t),host=await client(app.url); host.send({type:'create',name:'결승'}); const w=await host.wait(ofType('welcome'));
  const guest=await client(app.url); guest.send({type:'join',code:w.code,name:'친구'}); await guest.wait(ofType('welcome'));
  host.send({type:'settings',matchMode:'single',roundRule:'race',mapId:'leaf-square'}); assert.match((await host.wait(ofType('error'))).message,/사용할 수 없는/);
  host.send({type:'settings',mapId:'log-lake',duration:60}); await host.wait(roomWhere(r=>r.settings.mapId==='log-lake')); await prepareRoom([guest],host,2);
  host.send({type:'start'}); await host.wait(roomWhere(r=>r.phase==='playing'));
  const room=app.rooms.get(w.code); room.endsAt=Date.now()-1;
  const tied=(await host.wait(roomWhere(r=>r.phase==='results'))).room; assert.equal(tied.tieBreak,true); assert.equal(tied.matchOver,false);
  host.send({type:'next'}); await host.wait(roomWhere(r=>r.phase==='playing'&&r.round===2)); assert.equal(room.rule,'race');
  room.endsAt=Date.now()-1;
  const none=(await host.wait(roomWhere(r=>r.phase==='results'&&r.round===2))).room; assert.equal(none.winnerId,null); assert.equal(none.matchOver,true);
});

test('같은 방의 다음 경기는 직전 결승 맵을 피하고 단일 후보는 다시 사용할 수 있다', async t => {
  t.mock.method(Math, 'random', () => 0);
  const app = await setup(t, { limits: { actionBurst: 100 } }), host = await client(app.url);
  host.send({ type: 'create', name: '결승 맵 순환' });
  const welcome = await host.wait(ofType('welcome'));
  const room = app.rooms.get(welcome.code);
  const firstFinal = MAPS.find(m => m.final && m.rules.includes('race')).id;
  let previousFinal = null;
  for (let match = 0; match < 3; match++) {
    host.messages.length = 0;
    if (match === 2) {
      host.send({ type: 'settings', mapId: previousFinal });
      await host.wait(roomWhere(r => r.settings.mapId === previousFinal));
    }
    host.send({ type: 'start' });
    await host.wait(roomWhere(r => r.phase === 'playing' && r.round === 1));
    assert.equal(room.isFinal, true);
    assert.equal(room.rule, 'race');
    if (match === 0) assert.equal(room.mapId, firstFinal);
    if (match === 1) assert.notEqual(room.mapId, previousFinal, '이전 경기의 결승 맵은 후보에서 제외한다');
    if (match === 2) assert.equal(room.mapId, previousFinal, '후보가 하나라면 직전 결승 맵도 허용한다');
    assert.equal(room.lastFinalMapId, room.mapId, '결승 시작 시 기록한다');
    assert.deepEqual(room.playedMaps, [room.mapId]);
    previousFinal = room.mapId;
    room.endsAt = Date.now() - 1;
    await host.wait(roomWhere(r => r.phase === 'results'));
    host.messages.length = 0;
    host.send({ type: 'lobby' });
    await host.wait(roomWhere(r => r.phase === 'lobby' && r.round === 0));
    assert.deepEqual(room.playedMaps, []);
    assert.equal(room.lastFinalMapId, previousFinal, '경기 초기화 뒤에도 방의 직전 결승 기록은 유지한다');
  }
});

test('30명 방, 권한, 옵션, 재접속, 서버 경기 종료와 방장 이전', async (t) => {
  const app = await setup(t);
  const host = await client(app.url);
  host.send({ type: 'create', name: '  방장  ', character: CHARACTERS[0].id, color: COLORS[0].id });
  const welcome = await host.wait(ofType('welcome'));
  const initial = await host.wait(roomWhere((room) => room.players.length === 1));
  assert.equal(initial.room.players[0].name, '방장');
  assert.equal(initial.room.hostId, welcome.id);
  assert.equal(JSON.stringify(initial.room).includes(welcome.token), false, '재접속 비밀은 다른 참가자에게 노출하지 않는다.');
  host.send({ type: 'settings', characterMode: 'random' });
  await host.wait(roomWhere((room) => room.settings.characterMode === 'random'));

  const guests = await Promise.all(Array.from({ length: 29 }, async (_, i) => {
    const guest = await client(app.url);
    guest.send({ type: 'join', code: welcome.code.toLowerCase(), name: `참가자${i + 1}`, character: CHARACTERS[i % CHARACTERS.length].id, color: COLORS[0].id });
    const joined = await guest.wait(ofType('welcome'));
    return { ...guest, ...joined };
  }));
  const full = await host.wait(roomWhere((room) => room.players.length === 30));
  assert.equal(new Set(full.room.players.map((p) => p.id)).size, 30);
  assert.equal(new Set(full.room.players.map((p) => p.character)).size, 30, '랜덤 모드에 차례로 들어온 30명도 중복 없이 배정한다.');
  const extra = await client(app.url);
  extra.send({ type: 'join', code: welcome.code, name: '31번째' });
  assert.match((await extra.wait(ofType('error'))).message, /30명/);

  const guest = guests[0];
  guest.send({ type: 'settings', mapId: MAPS[0].id });
  assert.match((await guest.wait(ofType('error'))).message, /방장/);
  guest.send({ type: 'start' });
  assert.match((await guest.wait(ofType('error'))).message, /방장/);
  host.send({ type: 'settings', mapId: 'missing-map', duration: 10 });
  assert.match((await host.wait(ofType('error'))).message, /맵/);
  assert.equal(app.rooms.get(welcome.code).settings.duration, 60, '잘못된 설정은 부분 적용하지 않는다.');
  host.send({ type: 'settings', mapId: MAPS[1].id, characterMode: 'random', duration: 120 });
  const randomized = await host.wait(roomWhere((room) => room.settings.characterMode === 'random' && room.settings.mapId === MAPS[1].id && room.settings.duration === 60));
  assert.equal(randomized.room.settings.mapId, MAPS[1].id);
  assert.equal(randomized.room.settings.duration, 60, '이전 버전 클라이언트의 시간 설정도 무시한다.');
  assert.equal(new Set(randomized.room.players.map((p) => p.character)).size, 30, '무작위 배정은 30개 캐릭터를 중복 없이 나눈다.');
  const assigned = randomized.room.players.find((p) => p.id === guest.id).character;
  guest.send({ type: 'customize', character: CHARACTERS.find((c) => c.id !== assigned).id, color: COLORS[1].id });
  const recolored = await guest.wait(roomWhere((room) => room.players.find((p) => p.id === guest.id)?.color === COLORS[1].id));
  assert.equal(recolored.room.players.find((p) => p.id === guest.id).character, assigned);

  for (const color of COLORS.slice(8)) {
    guest.send({ type: 'customize', color: color.id });
    const updated = await host.wait(roomWhere(room => room.players.find(p => p.id === guest.id)?.color === color.id));
    assert.equal(updated.room.players.find(p => p.id === guest.id).character, assigned, '추가 색상도 다른 참가자에게 전달되며 배정된 캐릭터는 유지한다.');
  }

  await prepareRoom(guests, host, app.rooms.get(welcome.code).players.size);
  host.send({ type: 'start' });
  const countdown = await host.wait(roomWhere((room) => room.phase === 'countdown'));
  assert.equal(countdown.room.mapId, MAPS[1].id);
  assert.equal(countdown.room.endsAt - countdown.room.startsAt, 60_000);
  await host.wait(roomWhere((room) => room.phase === 'playing'));
  const state = await host.wait((m) => m.type === 'state' && m.time > 0);
  assert.equal(state.players.length, 30);
  assert.ok(state.players.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)));
  extra.send({ type: 'join', code: welcome.code, name: '늦은 참가자' });
  assert.match((await extra.wait(ofType('error'))).message, /진행 중/);
  host.send({ type: 'settings', mapId: MAPS[2].id });
  assert.match((await host.wait(ofType('error'))).message, /대기실/);
  guest.send({ type: 'input', x: 999999, z: 'invalid', jump: 'true', dive: true, y: 9999, finished: true });
  await barrier(guest);
  const authoritative = app.rooms.get(welcome.code).players.get(guest.id);
  assert.deepEqual(authoritative.input, { x: 1, z: 0, jump: false, dive: true });
  assert.equal(authoritative.racer.finished, false, '클라이언트가 승리나 위치를 선언할 수 없다.');

  guest.socket.terminate();
  await host.wait(roomWhere((room) => room.players.find((p) => p.id === guest.id)?.connected === false));
  const restored = await client(app.url);
  restored.send({ type: 'join', code: welcome.code, token: guest.token, name: '이름 바꾸기 시도' });
  const reconnected = await restored.wait(ofType('welcome'));
  assert.equal(reconnected.id, guest.id);
  const restoredRoom = await restored.wait(roomWhere((room) => room.players.find((p) => p.id === guest.id)?.connected));
  assert.equal(restoredRoom.room.players.find((p) => p.id === guest.id).name, '참가자1');
  await restored.wait(ofType('state'));
  app.rooms.get(welcome.code).endsAt = Date.now() - 1;
  const results = await host.wait(roomWhere((room) => room.phase === 'results'));
  assert.equal(results.room.results.length, 30);
  assert.ok(results.room.results.every((row) => row.status === 'dnf' && row.time === null));

  host.send({ type: 'lobby' });
  await host.wait(roomWhere((room) => room.phase === 'lobby' && room.mapId === null && room.settings.characterMode === 'random'));
  host.send({ type: 'leave' });
  await host.wait(ofType('left'));
  const migrated = await restored.wait(roomWhere((room) => room.hostId === guest.id));
  assert.equal(migrated.room.players.length, 29);
  restored.send({ type: 'settings', characterMode: 'choice' });
  await restored.wait(roomWhere((room) => room.settings.characterMode === 'choice'));
  restored.send({ type: 'customize', character: CHARACTERS[2].id, color: COLORS[3].id });
  const chosen = await restored.wait(roomWhere((room) => room.players.find((p) => p.id === guest.id)?.character === CHARACTERS[2].id && room.players.find((p) => p.id === guest.id)?.color === COLORS[3].id));
  assert.equal(chosen.room.phase, 'lobby');
});

test('경기 도중 탈퇴 기록, 재접속 유예, 같은 토큰 연결 교체와 연속 완주 순위', async (t) => {
  const app = await setup(t);
  const host = await client(app.url);
  host.send({ type: 'create', name: '완주 방장' });
  const welcome = await host.wait(ofType('welcome'));
  const runners = [];
  for (const name of ['재접속 참가자', '중도 퇴장']) {
    const runner = await client(app.url);
    runner.send({ type: 'join', code: welcome.code, name });
    runners.push({ ...runner, ...await runner.wait(ofType('welcome')) });
  }
  const [returning, leaver] = runners;
  host.send({ type: 'settings', matchMode:'single', mapId: MAPS[0].id });
  await host.wait(roomWhere((room) => room.settings.mapId === MAPS[0].id));
  await prepareRoom(runners, host, app.rooms.get(welcome.code).players.size);
  host.send({ type: 'start' });
  await host.wait(roomWhere((room) => room.phase === 'playing'));
  assert.equal(app.rooms.get(welcome.code).endsAt - app.rooms.get(welcome.code).startsAt, 60_000, '단판도 1분이다.');
  leaver.send({ type: 'leave' });
  await leaver.wait(ofType('left'));
  returning.socket.terminate();
  await host.wait(roomWhere((room) => room.players.find((p) => p.id === returning.id)?.connected === false));
  const active = app.rooms.get(welcome.code);
  const first = active.players.get(welcome.id).racer;
  Object.assign(first, { ...active.course.finish, checkpoint:active.course.checkpoints.length-1, vx: 0, vy: 0, vz: 0, grounded: true });
  const firstFinish = await host.wait(roomWhere((room) => room.results.some((row) => row.id === welcome.id && row.status === 'finished')));
  assert.equal(firstFinish.room.phase, 'playing', '재접속 유예 중인 참가자가 있으면 조기에 결과를 확정하지 않는다.');
  assert.equal(firstFinish.room.results[0].rank, 1, '먼저 탈퇴한 DNF를 완주 순위에 포함하지 않는다.');
  assert.equal(firstFinish.room.results.find((row) => row.id === leaver.id).status, 'dnf');
  const restored = await client(app.url);
  restored.send({ type: 'join', code: welcome.code, token: returning.token });
  assert.equal((await restored.wait(ofType('welcome'))).id, returning.id);
  const replacement = await client(app.url);
  const replacedClose = once(restored.socket, 'close');
  replacement.send({ type: 'join', code: welcome.code, token: returning.token });
  assert.equal((await replacement.wait(ofType('welcome'))).id, returning.id);
  assert.equal((await restored.wait(ofType('error'))).code, 'SESSION_REPLACED');
  assert.equal((await replacedClose)[0], 4001);
  assert.equal(active.players.size, 2, '연결 교체가 중복 참가자를 만들지 않는다.');
  const invalid = await client(app.url);
  invalid.send({ type: 'join', code: welcome.code, token: 'expired', name: '만료된 자리' });
  assert.equal((await invalid.wait(ofType('error'))).code, 'SESSION_EXPIRED');
  const second = active.players.get(returning.id).racer;
  Object.assign(second, { ...active.course.finish, checkpoint:active.course.checkpoints.length-1, vx: 0, vy: 0, vz: 0, grounded: true });
  const final = await replacement.wait(roomWhere((room) => room.phase === 'results'));
  assert.equal(final.room.results.length, 3, '출발한 세 명 모두 결과에 한 번씩 남는다.');
  assert.deepEqual(final.room.scores.map(row => row.score), [4, 2, 0], '중도 퇴장 후에도 출발 인원 3명을 기준으로 보너스를 계산한다.');
  assert.equal(new Set(final.room.results.map((row) => row.id)).size, 3);
  assert.deepEqual(final.room.results.map((row) => [row.id, row.rank, row.status]), [
    [welcome.id, 1, 'finished'], [returning.id, 2, 'finished'], [leaver.id, null, 'dnf'],
  ]);
});

test('정적 파일 경계, 잘못된 메시지, 초과 크기, 연결 종료 정리', async (t) => {
  const app = await setup(t, { reconnectGraceMs: 100 });
  const home = await fetch(app.url);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  const response = await fetch(app.url + '/world.js');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/javascript/);
  for (const path of ['/server.js', '/package.json', '/%2e%2e%5cserver.js', '/vendor/three/../../server.js', '/vendor/three/../package.json', '/%00']) {
    assert.equal((await fetch(app.url + path)).status, 404, path);
  }
  assert.equal((await fetch(app.url + '/vendor/three/three.module.js')).status, 200);
  assert.equal((await fetch(app.url, { method: 'POST' })).status, 405);
  const bad = await client(app.url);
  bad.socket.send('{bad');
  assert.match((await bad.wait(ofType('error'))).message, /형식/);
  bad.send(null);
  assert.match((await bad.wait(ofType('error'))).message, /형식/);
  bad.send({ type: 'create', name: '   ' });
  assert.match((await bad.wait(ofType('error'))).message, /이름/);
  bad.send({ type: 'create', name: '한'.repeat(30) });
  const joined = await bad.wait(ofType('welcome'));
  const created = await bad.wait(roomWhere((room) => room.code === joined.code));
  assert.equal([...created.room.players[0].name].length, 16);
  bad.send({ type: '__proto__' });
  assert.match((await bad.wait(ofType('error'))).message, /지원하지/);
  const closed = once(bad.socket, 'close');
  bad.socket.send('x'.repeat(3_000));
  assert.equal((await closed)[0], 1009);
  await waitFor(() => app.rooms.size === 0, '재접속 유예 이후 빈 방 정리');
  assert.equal(app.rooms.size, 0, '재접속 유예 이후 빈 방을 정리한다.');
  const health = await client(app.url);
  health.send({ type: 'create', name: '정상 사용자' });
  await health.wait(ofType('welcome'));
  health.send({ type: 'leave' });
  health.send({ type: 'input', z: 1 });
  await health.wait(ofType('left'));
  health.send({ type: 'create', name: '퇴장 뒤 재입장' });
  await health.wait(ofType('welcome'));
  assert.equal(health.messages.some(m => m.type === 'error'), false, '퇴장 뒤 도착한 이동 입력은 불필요한 안내를 띄우지 않는다.');
});

test('3판 누적 점수전: 라운드 전환 권한, 맵 중복 방지, 점수 누적과 초기화', async (t) => {
  const app = await setup(t);
  const host = await client(app.url); host.send({ type: 'create', name: '방장' });
  const welcome = await host.wait(ofType('welcome'));
  const guest = await client(app.url); guest.send({ type: 'join', code: welcome.code, name: '친구' });
  const joined = await guest.wait(ofType('welcome'));
  host.send({ type: 'settings', matchMode: 'series', rounds: 3, mapId: 'jelly-garden' });
  await host.wait(roomWhere((r) => r.settings.matchMode === 'series'));
  host.send({ type: 'settings', rounds: 4 });
  assert.match((await host.wait(ofType('error'))).message, /3판/);
  await prepareRoom([guest], host, app.rooms.get(welcome.code).players.size);
  host.send({ type: 'start' });
  const maps = new Set();
  for (let round = 1; round <= 3; round++) {
    await host.wait(roomWhere((r) => r.phase === 'playing' && r.round === round));
    const active = app.rooms.get(welcome.code); maps.add(active.mapId);
    if (round === 1) assert.equal(active.mapId, 'jelly-garden');
    else assert.notEqual(active.mapId, 'jelly-garden', '선택 맵은 첫 판만 사용한다');
    assert.equal(active.course.seed, active.startsAt >>> 0);
    assert.equal(active.endsAt - active.startsAt, 60_000, '누적 점수전의 매 라운드도 1분이다.');
    assert.equal(active.rule, round === 2 ? 'survival' : 'race', '레이스와 생존을 번갈아 한다');
    const finisher = active.players.get(round === 1 ? welcome.id : joined.id);
    if (round === 2) Object.assign(active.players.get(welcome.id).racer, { eliminated: true, eliminatedAt: 10 });
    else {
      Object.assign(finisher.racer, { ...active.course.finish, checkpoint:active.course.checkpoints.length-1, vy: 0 });
      await host.wait(roomWhere((r) => r.round === round && r.results.some((row) => row.status === 'finished')));
      active.endsAt = Date.now() - 1;
    }
    const result = await host.wait(roomWhere((r) => r.phase === 'results' && r.round === round));
    assert.ok(Number.isFinite(result.room.resultsAt));
    assert.equal(result.room.scores.find((r) => r.id === welcome.id).score, round === 1 ? 3 : 4, '생존에서 진 사람도 순위 점수를 받는다');
    assert.equal(result.room.scores.find((r) => r.id === joined.id).score, (round - 1) * 3);
    guest.send({ type: 'next' }); assert.match((await guest.wait(ofType('error'))).message, /방장/);
    if (round < 3) host.send({ type: 'next' });
  }
  assert.equal(maps.size, 3);
  assert.equal(app.rooms.get(welcome.code).scores[0].id, joined.id, '누적 점수로 역전 우승한다');
  host.send({ type: 'next' }); assert.match((await host.wait(ofType('error'))).message, /다음 라운드/);
  host.send({ type: 'lobby' });
  const lobby = await host.wait(roomWhere((r) => r.phase === 'lobby' && r.round === 0 && r.scores.length === 0 && r.settings.matchMode === 'series'));
  assert.equal(lobby.room.settings.matchMode, 'series');
});

test('실제 WebSocket 경기에서도 플레이어 충돌이 서버 상태에 반영된다', async (t) => {
  const app = await setup(t);
  const host = await client(app.url); host.send({ type: 'create', name: '밀기' });
  const welcome = await host.wait(ofType('welcome'));
  const guest = await client(app.url); guest.send({ type: 'join', code: welcome.code, name: '막기' });
  const joined = await guest.wait(ofType('welcome'));
  host.send({ type: 'settings', mapId: 'jelly-garden' });
  await host.wait(roomWhere((r) => r.settings.mapId === 'jelly-garden'));
  await prepareRoom([guest], host, app.rooms.get(welcome.code).players.size);
  host.send({ type: 'start' }); await host.wait(roomWhere((r) => r.phase === 'playing'));
  const room = app.rooms.get(welcome.code);
  Object.assign(room.players.get(welcome.id).racer, { x: 0, z: 20 });
  Object.assign(room.players.get(joined.id).racer, { x: 0, z: 22 });
  host.send({ type: 'input', z: 1 }); guest.send({ type: 'input', z: -1 });
  // 고정 시간 대신 두 사람이 실제로 부딪힌 상태 패킷을 기다립니다.
  const packet = await host.wait((m) => m.type === 'state' && m.players.filter((p) => p.bumpTime > 0).length === 2);
  const a = packet.players.find((p) => p.id === welcome.id), b = packet.players.find((p) => p.id === joined.id);
  assert.ok(b.z - a.z >= 1.28, '접속한 참가자끼리 서로 관통하지 않는다');
  assert.ok(a.bumpTime > 0 && b.bumpTime > 0, '충돌 피드백도 양쪽에 전달한다');
});

test('준비 확인은 서버에서 강제하며 옵션·캐릭터 변경과 재접속은 재확인이 필요하다', async (t) => {
  const app = await setup(t);
  const host = await client(app.url); host.send({ type: 'create', name: '준비 방장' });
  const welcome = await host.wait(ofType('welcome'));
  const guest = await client(app.url); guest.send({ type: 'join', code: welcome.code, name: '준비 친구' });
  const joined = await guest.wait(ofType('welcome'));
  const active = app.rooms.get(welcome.code);
  host.send({ type: 'start' });
  assert.match((await host.wait(ofType('error'))).message, /1명이 준비/);
  guest.send({ type: 'ready', ready: 'true' });
  assert.match((await guest.wait(ofType('error'))).message, /준비 상태/);
  assert.equal(active.players.get(joined.id).ready, false);
  await prepareRoom([guest], host, 2);
  host.messages.length = 0;
  host.send({ type: 'settings', mapId: active.settings.mapId });
  await host.wait(roomWhere(r => r.players.some(p => p.id === joined.id && p.ready)));
  host.send({ type: 'settings', mapId: 'blink-trail' });
  await host.wait(roomWhere(r => r.settings.mapId === 'blink-trail' && r.players.every(p => !p.ready)));
  await prepareRoom([guest], host, 2);
  host.messages.length = 0;
  guest.send({ type: 'customize', color: COLORS[2].id });
  await host.wait(roomWhere(r => r.players.some(p => p.id === joined.id && p.color === COLORS[2].id && !p.ready)));
  await prepareRoom([guest], host, 2);
  host.messages.length = 0;
  guest.socket.terminate();
  await host.wait(roomWhere(r => r.players.some(p => p.id === joined.id && !p.connected && !p.ready)));
  host.send({ type: 'start' });
  assert.match((await host.wait(ofType('error'))).message, /준비/);
  const restored = await client(app.url);
  restored.send({ type: 'join', code: welcome.code, token: joined.token });
  await restored.wait(ofType('welcome'));
  assert.equal(active.players.get(joined.id).ready, false);
  await prepareRoom([restored], host, 2);
  host.send({ type: 'start' });
  await host.wait(roomWhere(r => r.phase === 'playing'));
  restored.send({ type: 'ready', ready: false });
  assert.match((await restored.wait(ofType('error'))).message, /대기실/);
  active.endsAt = Date.now() - 1;
  await host.wait(roomWhere(r => r.phase === 'results'));
  host.messages.length = 0;
  host.send({ type: 'lobby' });
  await host.wait(roomWhere(r => r.phase === 'lobby' && r.round === 0 && r.players.every(p => !p.ready)));
});

test('캐릭터 선택 상태와 준비 구분, 방장 강퇴 권한, 끊긴 참가자 정리', async (t) => {
  const app = await setup(t);
  const host = await client(app.url); host.send({ type: 'create', name: '방장' });
  const opened = await host.wait(ofType('welcome'));
  const guest = await client(app.url); guest.send({ type: 'join', code: opened.code, name: '친구' });
  const joined = await guest.wait(ofType('welcome'));
  guest.send({ type: 'ready', ready: true });
  await host.wait(roomWhere(r => r.players.some(p => p.id === joined.id && p.ready)));
  guest.send({ type: 'choosing', choosing: true });
  await host.wait(roomWhere(r => r.players.some(p => p.id === joined.id && p.choosing && !p.ready)));
  guest.send({ type: 'ready', ready: true });
  assert.match((await guest.wait(ofType('error'))).message, /선택/);
  host.send({ type: 'start' }); assert.match((await host.wait(ofType('error'))).message, /준비/);
  guest.send({ type: 'choosing', choosing: false });
  await host.wait(roomWhere(r => r.players.some(p => p.id === joined.id && p.choosing === false && !p.ready)));
  guest.send({ type: 'kick', playerId: opened.id }); assert.match((await guest.wait(ofType('error'))).message, /방장/);
  host.send({ type: 'kick', playerId: opened.id }); assert.match((await host.wait(ofType('error'))).message, /참가자/);
  host.send({ type: 'kick', playerId: joined.id }); await guest.wait(ofType('kicked'));
  await host.wait(roomWhere(r => r.players.length === 1));
  guest.send({ type: 'join', code: opened.code, token: joined.token });
  assert.equal((await guest.wait(ofType('error'))).code, 'SESSION_EXPIRED');
  guest.send({ type: 'join', code: opened.code, name: '방장' });
  const duplicate = await guest.wait(ofType('welcome'));
  guest.socket.terminate();
  await host.wait(roomWhere(r => r.players.some(p => p.id === duplicate.id && !p.connected)));
  host.send({ type: 'kick', playerId: duplicate.id });
  await host.wait(roomWhere(r => r.players.length === 1));
  host.send({ type: 'choosing', choosing: true });
  await host.wait(roomWhere(r => r.players[0].choosing));
  host.send({ type: 'start' }); assert.match((await host.wait(ofType('error'))).message, /준비/);
  host.send({ type: 'choosing', choosing: false }); host.send({ type: 'start' });
  await host.wait(roomWhere(r => r.phase === 'playing'));
  host.send({ type: 'kick', playerId: 'missing' }); assert.match((await host.wait(ofType('error'))).message, /대기실/);
});

test('한 틱 안에서 눌렀다 뗀 점프도 한 번 실행하고 계속 누르기는 반복하지 않는다', async (t) => {
  const app = await setup(t);
  const host = await client(app.url); host.send({ type: 'create', name: '빠른 점프' });
  const welcome = await host.wait(ofType('welcome'));
  // 무작위 결승 맵(예: 회전 원판 위 y=.04)에 따라 결과가 달라지지 않도록 평평한 출발대에서 확인합니다.
  host.send({ type: 'settings', matchMode: 'single', mapId: 'jelly-garden' });
  await host.wait(roomWhere(r => r.settings.mapId === 'jelly-garden'));
  host.send({ type: 'start' }); await host.wait(roomWhere(r => r.phase === 'playing'));
  host.send({ type: 'input', jump: true }); host.send({ type: 'input', jump: false });
  await host.wait(m => m.type === 'state' && m.players[0].jumpCount === 1 && m.players[0].y > 0);
  const player = app.rooms.get(welcome.code).players.get(welcome.id);
  assert.equal(player.input.jump, false);
  const landed = () => player.racer.y === 0 && player.racer.grounded;
  await waitFor(landed, '첫 점프 착지');
  host.send({ type: 'input', jump: true });
  const keepHeld = setInterval(() => host.send({ type: 'input', jump: true }), 100);
  t.after(() => clearInterval(keepHeld));
  await waitFor(() => player.racer.jumpCount === 2, '두 번째 점프');
  await waitFor(landed, '두 번째 점프 착지');
  // 착지한 뒤에도 계속 누르고 있어 봅니다. 떼었다 누르지 않으면 다시 뛰지 않아야 합니다.
  const heldSince = Date.now();
  await waitFor(() => Date.now() - heldSince >= 400, '누르고 있기');
  clearInterval(keepHeld);
  assert.equal(player.racer.jumpCount, 2);
  assert.equal(player.racer.y, 0);
});

async function survivalRoom(t, matchMode, count, teams = 0) {
  const app = await setup(t), host = await client(app.url);
  host.send({ type: 'create', name: '생존 출발' });
  const { code } = await host.wait(ofType('welcome')), guests = [];
  for (let i = 1; i < count; i++) {
    const guest = await client(app.url);
    guest.send({ type: 'join', code, name: '친구' + i }); await guest.wait(ofType('welcome')); guests.push(guest);
  }
  host.send({ type: 'settings', matchMode, mapId: 'log-lake', teams });
  await host.wait(roomWhere(r => r.settings.mapId === 'log-lake'));
  await prepareRoom(guests, host, count);
  return { host, guests, room: app.rooms.get(code) };
}

for (const mode of ['series', 'elimination']) {
  const name = mode === 'series' ? '점수전' : '탈락전';
  test(`${name} 생존 판에서 이미 떨어진 시각과 순위를 보존하고 생존자의 퇴장만 새로 기록한다`, async t => {
    t.mock.method(Math, 'random', () => 0);
    const { host, guests, room: active } = await survivalRoom(t, mode, 4, mode === 'series' ? 2 : 0);
    host.send({ type: 'start' });
    await host.wait(roomWhere(r => r.phase === 'playing'));
    const [, first, second, live] = active.roundPlayers;
    Object.assign(first.racer, { eliminated: true, eliminatedAt: 0 });
    Object.assign(second.racer, { eliminated: true, eliminatedAt: .001 });
    await host.wait(roomWhere(r => r.phase === 'playing' && r.results.length === 2));
    guests[0].send({ type: 'leave' }); await guests[0].wait(ofType('left'));
    guests[2].send({ type: 'leave' }); await guests[2].wait(ofType('left'));
    const { room } = await host.wait(roomWhere(r => r.phase === 'results'));
    assert.equal(first.racer.eliminatedAt, 0);
    assert.ok(live.racer.eliminatedAt > second.racer.eliminatedAt);
    assert.deepEqual(room.results.slice(1).map(r => r.id), [live.id, second.id, first.id]);
    if (mode === 'series') {
      assert.equal(room.scores.find(r => r.id === first.id).score, 1);
      assert.deepEqual(room.teamStandings.map(r => [r.team, r.score]), [[second.team, 7], [first.team, 5]]);
    } else {
      assert.equal(room.standings.find(r => r.id === first.id).rank, 4);
    }
  });

  test(`${name} 첫 맵이 생존 전용이면 생존 → 레이스 → 생존 순서로 진행한다`, async t => {
    const { host, room } = await survivalRoom(t, mode, 10);
    for (const [i, rule] of ['survival', 'race', 'survival'].entries()) {
      // 2라운드 뒤 부활전을 거쳐도 정규 판은 생존 → 레이스 → 생존으로 이어집니다.
      if (mode === 'elimination' && i === 2) {
        host.send({ type: 'next' });
        await host.wait(roomWhere(r => r.phase === 'playing' && r.isRevival && r.round === 2));
        room.endsAt = Date.now() - 1;
        await host.wait(roomWhere(r => r.phase === 'results' && r.isRevival));
      }
      host.send({ type: i ? 'next' : 'start' });
      const { room: opened } = await host.wait(roomWhere(r => r.phase === 'playing' && r.round === i + 1));
      assert.equal(opened.isFinal, false);
      assert.equal(opened.rule, rule);
      assert.equal(room.course.rule, rule);
      if (i === 1) room.roundPlayers.slice(0, 6).forEach((p, j) => Object.assign(p.racer, { finished: true, finishTime: 10 + j }));
      room.endsAt = Date.now() - 1;
      await host.wait(roomWhere(r => r.phase === 'results' && r.round === i + 1));
    }
  });
}

test('서버의 다음 레이스는 누적 하위권을 앞줄에 배치하고 공동 생존자는 추첨한다',async t=>{
 t.mock.method(Math,'random',()=>0);
 for(const mode of ['series','elimination']) {
  const app=await setup(t),host=await client(app.url);
  host.send({type:'create',name:'출발 배치 검증'});const welcome=await host.wait(ofType('welcome'));
  const guests=[],total=mode==='series'?7:8;
  for(let i=1;i<total;i++){const p=await client(app.url);p.send({type:'join',code:welcome.code,name:'참가자'+i});await p.wait(ofType('welcome'));guests.push(p);}
  host.send({type:'settings',matchMode:mode,mapId:'jelly-garden'});
  await host.wait(roomWhere(r=>r.settings.matchMode===mode&&r.settings.mapId==='jelly-garden'));
  await prepareRoom(guests,host,total);host.send({type:'start'});
  await host.wait(roomWhere(r=>r.phase==='playing'));
  const room=app.rooms.get(welcome.code),original=[...room.players.values()];
  assert.equal(new Set(original.map(p=>p.racer.spawnX+':'+p.racer.spawnZ)).size,total);
  original.slice(0,7).forEach((p,i)=>Object.assign(p.racer,{finished:true,finishTime:10+i}));
  const first=(await host.wait(roomWhere(r=>r.phase==='results'&&r.round===1))).room;
  if(mode==='elimination') {
   const slots=startingSlots(original.slice(0,7),{mode,rule:'race',round:2,results:first.results});
   assert.equal(slots.get(original[6].id),6,'순위가 다르면 최하위 통과자가 앞줄');
  }
  host.send({type:'next'});
  await host.wait(roomWhere(r=>r.phase==='playing'&&r.round===2));
  assert.equal(room.rule,'survival');
  room.endsAt=Date.now()-1;
  const second=(await host.wait(roomWhere(r=>r.phase==='results'&&r.round===2))).room;
  assert.equal(second.results.length,7);
  assert.ok(second.results.every(r=>r.qualified&&r.rank===1));
  host.send({type:'next'});
  await host.wait(roomWhere(r=>r.phase==='playing'&&r.round===3));
  assert.equal(room.rule,'race');
  // 난수가 0이면 공동 1위 일곱 명을 섞은 뒤 두 번째 참가자가 맨 앞입니다.
  const front=mode==='series'?original[6]:original[1];
  assert.equal(front.racer.spawnZ,4.1,'누적 최하위 또는 공동 생존자 중 추첨된 1명이 가장 앞줄');
  original.slice(0,7).filter(p=>p!==front).forEach(p=>assert.equal(p.racer.spawnZ,2));
  assert.deepEqual(room.roundPlayers.map(p=>p.id),original.slice(0,7).map(p=>p.id),'경기 명단 순서는 보존');
  if(mode==='elimination')original.slice(7).forEach(p=>assert.equal(p.racer,null));
 }
});

test('새 통신과 이전 통신의 혼합 접속·관전 대상·탭 복귀를 지원한다',async t=>{
 const app=await setup(t),host=await client(app.url),guest=await client(app.url,false);host.send({type:'create',name:'새 화면'});const w=await host.wait(ofType('welcome'));
 guest.send({type:'join',code:w.code,name:'이전 화면'});const g=await guest.wait(ofType('welcome'));host.send({type:'settings',matchMode:'single',mapId:'jelly-garden'});await host.wait(roomWhere(r=>r.settings.matchMode==='single'));await prepareRoom([guest],host,2);host.send({type:'start'});await host.wait(roomWhere(r=>r.phase==='playing'));
 const room=app.rooms.get(w.code);const legacy=await guest.wait(ofType('state'));assert.equal(legacy.players.length,2);assert.ok('spawnX' in legacy.players[0]);
 host.send({type:'view',watchId:g.id,hidden:true});await barrier(host);assert.equal(room.players.get(w.id).socket.view.watchId,null,'경기 중에는 임의의 타인 중심 시야를 요청할 수 없다');
 Object.assign(room.players.get(w.id).racer,{finished:true,finishTime:1});await host.wait(m=>m.type==='state'&&m.players.find(p=>p.id===w.id)?.finished);
 host.send({type:'view',watchId:g.id,hidden:false});await barrier(host);assert.equal(room.players.get(w.id).socket.view.watchId,g.id);
 assert.ok((await host.wait(m=>m.type==='state'&&m.players.find(p=>p.id===w.id)?.finished)).players.some(p=>p.id===g.id));
});
