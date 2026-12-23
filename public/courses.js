// 맵의 동선과 규칙을 서버·화면에서 함께 사용합니다.
const palette = (floor, sky = '#8d9c8b', accent = '#b85c37') => ({ floor, sky, accent });
const map = (id, name, emoji, difficulty, description, tags, colors, rules = ['race'], final = false) => ({ id, name, emoji, difficulty, description, subtitle: tags.join(' · '), tags, colors, rules, final, maxPlayers: 30 });
export const MAPS = [
  map('jelly-garden', '젤리 정원', '🌷', 1, '번호 깃발을 지나세요. 스프링클러가 지나간 틈에 안쪽을 달리거나 바깥 울타리 뒤로 돌아가세요.', ['S자 산책길', '회전 스프링클러'], palette('#638364')),
  map('spin-city', '빙글빙글 시티', '🌀', 2, '레이스는 출구에 맞춰 뛰어요. 생존전은 30초에 가운데가 뚫리고 점프해도 밀려요!', ['원심력 원판', '회전봉'], palette('#5d7553'), ['race', 'survival'], true),
  map('cloud-hop', '구름 징검다리', '☁️', 2, '화살표 트램펄린이 바로 다음 섬으로 보내줘요. 방향을 맞춰 밟고 착지하세요.', ['공중 섬', '방향성 트램펄린'], palette('#799075')),
  map('ice-express', '아이스 익스프레스', '🧊', 2, '손을 떼도 쭉 미끄러져요. U자 코너 전에 반대 방향으로 브레이크를 잡으세요.', ['드리프트 빙판', '이동 장애물'], palette('#4c7a78', '#8b9d96')),
  map('neon-factory', '숲속 팩토리', '⚙️', 2, '직선마다 가운데 버튼이 있어요. 밟으면 1.5초 뒤 그 직선의 벨트가 4초간 뒤집혀요. 가장자리로 달리면 버튼을 피할 수 있어요.', ['직선마다 역회전 버튼', '압축기'], palette('#637665', '#697d72', '#c5a15a')),
  map('wind-valley', '바람 골짜기', '🌬️', 2, '지그재그 능선을 따라가요. 바람을 맞으면 바위 뒤에서 숨을 고르세요.', ['지그재그 능선', '돌풍'], palette('#8c835c', '#a4a18b')),
  map('door-festival', '문 열려라 축제', '🚪', 1, '가운데는 빠른 지름길이에요. 발판을 밟으면 회전문이 돌아요. 지름길이 막히면 옆 골목으로 달리세요.', ['발판 회전문', '세 갈래 길'], palette('#8c9369', '#a3a58b')),
  map('pendulum-port', '진자 항구', '⚓', 2, '옆으로 뻗은 부두와 왕복 뗏목을 건너요. 진자가 지나간 뒤 출발하세요.', ['가로 부두', '왕복 뗏목'], palette('#5a7c72', '#889d96')),
  map('blink-trail', '반짝 사라진 길', '✨', 3, '밟은 발판은 주황색으로 변한 뒤 사라져요. 레이스에서는 잠시 후 돌아와요.', ['밟으면 붕괴', '타일 광장'], palette('#637f68', '#596d60', '#c5a15a'), ['race', 'survival'], true),
  map('candy-climb', '도토리 전망대', '🍬', 2, '전망대를 감아 오르는 경사길이에요. 위층으로 올라가 정상에서 완주하세요.', ['입체 오르막', '나선 동선'], palette('#928468', '#a4a18d')),
  map('pinball-park', '핀볼 파크', '🎯', 2, '번호 깃발을 차례로 지나세요. 슬라이딩으로 젤리공을 세게 쳐서 상대를 날려 보내거나 굴러오는 공을 피해 달리세요.', ['슬라이딩 젤리공', '탄성 쿠션', '트램펄린'], palette('#638663', '#929f86', '#c5a15a')),
  map('chaos-crown', '왕관 대소동', '👑', 3, '정상 직전 초록 화살표가 켜지면 다리를 건너세요. 다리가 돌아가면 바깥 계단으로도 오를 수 있어요.', ['회전 다리', '바깥 계단'], palette('#6d7d58', '#7d8d7b'), ['race'], true),
  map('leaf-square', '낙엽 마당', '🍂', 2, '발판을 밟으면 1초 뒤 사라져요. 빈자리로 움직이며 마지막까지 버티세요.', ['생존', '발판 붕괴'], palette('#988357', '#929780', '#b85c37'), ['survival'], true),
  map('log-lake', '통나무 호수', '🪵', 2, '통나무 낙하 예고가 뜨면 어느 변에서 파도가 오는지 보세요. 파도를 점프로 넘거나 지나간 뗏목으로 옮기세요.', ['생존', '굴러오는 통나무', '낙하 파도'], palette('#658572', '#81968b'), ['survival'], true),
  map('storm-island', '폭풍 섬', '🌪️', 3, '섬 둘레를 도는 선풍기의 바람을 피해 옆으로 움직이세요. 바깥이 잠긴 뒤에도 가운데 발판이 주기적으로 물에 잠겨요.', ['공전하는 돌풍', '침수되는 발판'], palette('#778365', '#7a8a80', '#c5a15a'), ['survival'], true),
  map('tide-tiles', '물결 징검마당', '🌊', 2, '초록 발판을 골라 점프하세요. 주황색 발판은 1초 뒤 잠겨요.', ['생존', '주기적인 침수'], palette('#4f7f77', '#8b9d96', '#c5a15a'), ['survival'], true),
  map('rocket-road', '로켓 고속도로', '🚀', 2, '부스터는 약 네 배 멀리 날려요! 정면으로 밟아 다음 직선에 착지하고 펀치 경고를 피하세요.', ['장거리 부스터', '펀치 벽'], palette('#6f7a6a', '#9aa39a', '#d08a3a')),
  map('choco-swamp', '초코 진흙탕', '🍫', 3, '빠른 마른 길은 소용돌이 바로 옆을 지나고, 먼 쪽은 진흙이라 느려요. 진흙에서도 멈추지 말고 비스듬히 버티며 달리세요.', ['느린 진흙길', '빠른 소용돌이길'], palette('#6e7d5c', '#93998a', '#a0663c')),
  map('tiptoe-bridge', '진짜 발판 찾기', '🔍', 3, '똑같아 보여도 대부분 가짜 발판! 밟으면 바로 떨어져요. 앞사람이 지나간 길을 기억하세요.', ['가짜 발판', '기억력'], palette('#5f7b80', '#8fa0a3', '#c5a15a'), ['race'], true),
  map('sky-tower', '하늘 엘리베이터', '🛗', 2, '경사길로 돌아 올라가도 되고, 가운데 엘리베이터를 타면 지름길! 타이밍을 맞춰 올라타세요.', ['엘리베이터', '입체 지름길'], palette('#6a7f86', '#a7b4b6', '#c5a15a')),
  map('lava-rise', '용암 피라미드', '🌋', 3, '주황 경고가 뜨면 정상과 3단이 함께 잠겨요. 낮은 단은 용암이 차오르고, 뗏목은 범퍼를 피하며 3명까지만 버틸 수 있어요.', ['상층 동시 분화', '정원 3명 뗏목'], palette('#7c6d58', '#a08c7c', '#e0612f'), ['survival'], true),
  map('triple-drop', '3층 붕괴 탑', '🥞', 3, '밟은 발판은 사라지고 아래층으로 떨어져요. 위층은 화면에서 숨겨져 내 층이 보여요. 3층을 모두 잃으면 탈락!', ['생존', '3층 붕괴'], palette('#8a7f60', '#9b9f93', '#c5a15a'), ['survival'], true),
  map('whirlpool-bay', '소용돌이 만', '🐙', 3, '8초 안에 선착장을 떠나세요! 바깥으로 달려 소용돌이에 맞서고 낮게 도는 막대는 점프로 넘으세요. 바깥 고리는 40초부터 잠겨요.', ['8초 선착장', '강한 소용돌이'], palette('#4d7a7d', '#86a0a0', '#c5a15a'), ['survival']),
  map('punch-arena', '펀치 링', '🥊', 3, '사방에서 펀치가 튀어나와요! 모서리 부스터는 탈출용이지만 잘못 타면 밖으로 날아가요. 막판엔 바깥 줄이 잠겨요.', ['생존', '펀치 벽'], palette('#7a7460', '#9d9a8c', '#d0603f'), ['survival']),
  map('seesaw-trail', '시소 숲길', '⚖️', 2, '좌우 무게 차이가 남으면 계속 기울어요! 균형을 잡으면 현재 기울기를 유지해요.', ['좌우 시소', '균형 잡기'], palette('#6e8762', '#94a08b', '#c5a15a')),
  map('signal-square', '신호등 광장', '🚦', 2, '매번 바뀌는 색·모양의 발판으로! 이동 시간이 점점 짧아지고 나머지 바닥이 열려요.', ['생존', '색·모양 신호'], palette('#718477', '#97a398', '#c5a15a'), ['survival'], true),
  map('sumo-ring', '젤리 스모 링', '🤼', 3, '바깥 고리부터 무너져요! 슬라이딩으로 밀어내고 가운데를 지키세요.', ['생존', '슬라이딩 밀어내기', '고리 붕괴'], palette('#ff718b', '#8fbfc9', '#ffcf54'), ['survival'], true),
  map('rotating-maze', '회전 미로', '🧭', 2, '가장자리는 막혀 있어요. 큰 벽이 돌아가며 열리는 틈을 보고 통과하세요.', ['회전 벽', '타이밍 통로'], palette('#637a69', '#909d8e', '#bd9761')),
  map('snow-jumps', '눈꽃 점프대', '❄️', 3, '전진 입력 없이 내리막에서 미끄러져 다섯 번 연속 점프! 좌우로 조향하고 떨어지면 처음부터!', ['자연 가속', '연속 점프'], palette('#638b99', '#9bb0b7', '#c5a15a')),
];

export const SIGNALS = [
  { name:'빨강', symbol:'●', color:'#bb6857' }, { name:'노랑', symbol:'▲', color:'#c5a44d' },
  { name:'파랑', symbol:'■', color:'#548aa3' }, { name:'초록', symbol:'★', color:'#668b63' },
];

// 탈락전과 누적 점수전은 레이스와 생존을 번갈아 하므로 첫 판 맵을 모두에서 고릅니다.
export const availableMaps = (mode, rule = 'race') => MAPS.filter(m => mode !== 'single' || m.rules.includes(rule));

// shortcut: 발판 상태 채널을 빌려 씁니다. 장치가 늘면 전용 채널로 분리합니다.
export const BALL_STATE_KEYS = Object.freeze({ x: 'p60000', z: 'p60001', vx: 'p60002', vz: 'p60003', returnAt: 'p60004' });

// 문·고리·파도처럼 좌우 어느 쪽이든 같거나 방향이 판정에 묶인 맵, 스스로 길을 새로 만드는 맵은 뒤집지 않습니다.
const NO_MIRROR = new Set(['door-festival', 'sumo-ring', 'log-lake', 'signal-square', 'leaf-square', 'tide-tiles', 'tiptoe-bridge']);
const seededRandom = seed => { let state = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) >>> 0; return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296; };

// 레이스 장치를 모두 같은 시간만큼 앞당깁니다. 장치끼리의 간격은 그대로라 검증한 난이도를 지킵니다.
function shiftHazards(c, seconds) {
  for (const o of c.obstacles) {
    o.phase += ['crusher', 'puncher', 'maze-wall', 'roller'].includes(o.type) ? seconds : seconds * o.speed;
    if (o.flip) o.flipPhase = (o.flipPhase || 0) + seconds;
  }
  for (const t of c.platforms) if (t.type === 'moving') t.phase = (t.phase || 0) + seconds * t.speed;
}

// 코스를 좌우로 뒤집습니다. 왕복·회전·미는 방향까지 함께 바꿔 거울에 비친 것과 같게 움직입니다.
export function mirrorCourse(c) {
  const seen = new Set(), flip = point => { if (point && !seen.has(point)) { seen.add(point); point.x = -point.x || 0; } };
  const negate = (item, ...keys) => { for (const key of keys) if (item[key]) item[key] = -item[key]; };
  for (const t of c.platforms) {
    flip(t); negate(t, 'rotation', 'pushX', 'dirX');
    if (t.type === 'crown-bridge') t.turn = -1;
    if (t.type === 'rotating' || (t.type === 'conveyor' && t.axis === 'x')) negate(t, 'speed');
    if (t.type === 'moving' && t.axis === 'x') t.phase = (t.phase || 0) + Math.PI;
  }
  for (const o of c.obstacles) {
    flip(o); negate(o, 'rotation', 'dirX');
    if (o.type === 'spinner' || o.type === 'sprinkler' || o.orbitRadius) negate(o, 'speed', 'phase');
    else if (['bumper', 'log', 'slider', 'pendulum'].includes(o.type) && o.axis === 'x') o.phase += Math.PI;
    if (o.type === 'sprinkler') o.phase += Math.PI; // 물줄기는 한쪽으로만 뻗으므로 반 바퀴 더 돌립니다.
    if (o.type === 'puncher' && o.axis === 'x') negate(o, 'dir');
    if (o.type === 'fan' && o.axis === 'x') negate(o, 'force');
    if (o.type === 'maze-wall') o.turn = -1;
    if (o.type === 'vortex') o.swirl = -(o.swirl ?? o.force * .4);
  }
  for (const point of [...c.path, ...c.checkpoints, ...(c.waypoints || []), ...(c.bridgeWaypoints || []), c.finish, c.ball?.home]) flip(point);
  if (c.ball) c.collapsed[BALL_STATE_KEYS.x] = c.ball.home.x;
  c.mirrored = true;
}

// 시드 0은 맵 도감과 검증에 쓰는 기본 배치입니다.
export function createCourse(mapId, rule = 'race', seed = 0) {
  const info = MAPS.find(m => m.id === mapId) || MAPS[0];
  rule = info.rules.includes(rule) ? rule : info.rules[0];
  const c = { ...info, rule, seed, platforms: [], obstacles: [], checkpoints: [], path: [], collapsed: {} };
  const random = seededRandom(seed);
  let platformId = 0;
  const p = (x, z, w, d, y = 0, extra = {}) => { const item = { id: 'p' + platformId++, x, z, w, d, y, type: 'normal', rotation: 0, ...extra }; c.platforms.push(item); return item; };
  const o = (type, x, z, w, d, h, extra = {}) => {
    const item = { id: 'o' + c.obstacles.length, type, x, z, w, d, h, y: 0, speed: 1, phase: 0, range: 0, axis: 'x', ...extra };
    c.obstacles.push(item); return item;
  };
  const spin = (x, z, width, speed = 1.1, y = .25) => o('spinner', x, z, width, .65, .65, { speed, y });
  const bumper = (x, z, extra = {}) => o('bumper', x, z, 2.5, 2.5, 2.2, extra);
  const cushion = (x, z, size = 3.6) => o('cushion', x, z, size, size, 2.6);
  const trampoline = (x, z, w, d, extra = {}) => p(x, z, w, d, .04, { type: 'trampoline', force: 17, ...extra });
  const turntable = (x, z, size, speed) => p(x, z, size, size, .04, { type: 'rotating', speed });
  const log = (x, z, width, axis = 'z', range = 12, phase = 0) => o('log', x, z, width, 1.2, 1, { axis, range, speed: .85, phase });
  const fan = (x, z, w, d, force, axis = 'x') => o('fan', x, z, w, d, 6, { force, axis, speed: 1.4 });
  // 펀치 벽은 발판 밖 받침에서 dir 방향으로 range만큼 튀어나옵니다.
  const puncher = (x, z, axis, dir, range, phase = 0, y = 0, period = 2.8, force = 20) => o('puncher', x, z, 3, 3, 2.4, { axis, dir, range, phase, period, y, force });
  const vortex = (x, z, size, force, y = 0) => o('vortex', x, z, size, size, 3, { force, y, speed: 1 });
  const booster = (x, z, dirX, dirZ, y = 0, size = 4) => p(x, z, size, size, y + .04, { type: 'boost', dirX, dirZ, power: 19 });
  const mud = (x, z, w, d, y = 0) => p(x, z, w, d, y + .03, { type: 'mud' });
  const lift = (x, z, size, low, high, speed = .9, phase = 0) => p(x, z, size, size, (low + high) / 2, { type: 'moving', axis: 'y', range: (high - low) / 2, speed, phase });
  const point = ([x, z, y = 0]) => ({ x, z, y });
  // a에서 b로 굴러가는 도토리·눈덩이입니다. lane은 길 가운데에서 옆으로 비킨 거리입니다.
  const roller = (a, b, lane, period, phase = 0, extra = {}) => {
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz), dirX = dx / length, dirZ = dz / length, flat = extra.flat ?? 5;
    return o('roller', a.x - dirZ * lane, a.z + dirX * lane, 1.9, 1.9, 1.3, { y: a.y, dirX, dirZ, length, flat, run: length - flat * 2, rise: b.y - a.y, period, phase, speed: 0, ...extra });
  };
  // 뒤처진 사람을 돕는 부스터입니다. 선두가 지나간 뒤 깃발 바로 앞에 열립니다.
  const lateBoost = (openAt, segments, power = 28, lift) => {
    for (const i of segments) {
      const a = c.path[i], b = c.path[i + 1], length = Math.hypot(b.x - a.x, b.z - a.z), dirX = (b.x - a.x) / length, dirZ = (b.z - a.z) / length;
      p(a.x + dirX * 3.4, a.z + dirZ * 3.4, 3.2, 3.2, a.y + .05, { type: 'boost', dirX, dirZ, power, lift, openAt });
    }
  };
  const bridge = (a, b, width = 10, extra = {}) => {
    const dx = b.x - a.x, dz = b.z - a.z, run = Math.hypot(dx, dz) - (a.y !== b.y ? width : 0);
    return p((a.x + b.x) / 2, (a.z + b.z) / 2, width, run + .8, (a.y + b.y) / 2, { rotation: Math.atan2(dx, dz), rise: b.y - a.y, run, ...extra });
  };
  const route = (nodes, width = 10, extra = {}) => {
    c.path = nodes.map(point);
    for (let i = 1; i < c.path.length; i++) bridge(c.path[i - 1], c.path[i], width, extra);
    for (const node of c.path) p(node.x, node.z, width, width, node.y, extra);
  };
  if (rule === 'survival') {
    const collapse = ['leaf-square', 'blink-trail'].includes(info.id);
    const custom = ['lava-rise', 'triple-drop', 'whirlpool-bay', 'punch-arena', 'sumo-ring'].includes(info.id);
    const size = custom ? 0 : collapse || info.id === 'signal-square' ? 6 : 5;
    for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
      const edge = Math.min(row, col, size - 1 - row, size - 1 - col);
      const tile = p((col - (size - 1) / 2) * 4.8, 6 + (row - (size - 1) / 2) * 4.8, 4.8, 4.8);
      if (collapse) Object.assign(tile, { type: 'collapse', delay: 1, recover: 0 });
      if (info.id === 'log-lake') tile.type = 'log-raft';
      if (info.id === 'tide-tiles') Object.assign(tile, { type: 'disappear', period: 6, phase: (col + row) % 3 * 1.8, warmup: 5 });
      // 후반에는 네 모서리, 이어서 바깥 줄이 완전히 사라져 가운데 아홉 칸만 남습니다.
      if (['log-lake', 'tide-tiles'].includes(info.id) && edge === 0) tile.sinkAt = (row % 4 === 0 && col % 4 === 0) ? 30 : 40;
      if (info.id === 'storm-island') {
        if (edge === 0) Object.assign(tile, { type: 'sink', sinkAt: 18 });
        else if (row === 2 && col === 2) Object.assign(tile, { type: 'disappear', warmup: 21, period: 10, phase: 6, warningDuration: 1.5 });
        else if ((row - 2) * (col - 2) > 0) Object.assign(tile, { type: 'sink', sinkAt: 36 });
      }
      if (info.id === 'signal-square') {
        const signalGroup=(row % 2) * 2 + col % 2;
        Object.assign(tile, { type:'signal', signalGroup, color:SIGNALS[signalGroup].color });
      }
    }
    if (info.id === 'spin-city') {
      c.platforms = [];
      const hole = { type: 'sink', radius: 7, sinkAt: 30, warningDuration: 3 };
      Object.assign(turntable(0, 6, 29, 1.1), {
        hole, fling: 9, rampAt: hole.sinkAt, rampTo: 1.5, flingStages: [[40, 9.25], [50, 9.5]],
      });
      spin(0, 6, 22, .85); spin(0, 6, 19, -.7, 2.1);
      bumper(0, 6, { axis: 'x', range: 8, speed: 1.35 });
    }
    if (info.id === 'log-lake') {
      log(0, 6, 23, 'z', 14); c.obstacles.at(-1).speed = 1.35;
      o('log', 0, 6, 1.2, 23, 1, { axis: 'x', range: 14, speed: 1.05, phase: 1.9 });
      c.logWave = { x:0, z:6, halfSpan:size * 4.8 / 2, waterY:-3.925 };
    }
    if (info.id === 'storm-island') {
      o('fan', 0, 6, 8, 36, 6, { force: 135, axis: 'z', orbitRadius: 20, speed: Math.PI / 6 });
      o('slider', 0, 6, 1, 8, 2, { range: 10, speed: .6 });
    }
    if (info.id === 'tide-tiles') spin(0, 6, 17, .6);
    if (info.id === 'signal-square') spin(0, 6, 22, .55);
    if (info.id === 'lava-rise') {
      // 출발 줄은 가장 낮은 바깥 단에 있고, 가운데로 갈수록 1.5씩 높아집니다.
      const eruption = { type: 'disappear', warmup: 20, period: 12, warningDuration: 1.8 };
      p(0, 27, 52, 52); p(0, 27, 32, 32, 1.5);
      const third = p(0, 27, 20, 20, 3, eruption), summit = p(0, 27, 8, 8, 4.5, eruption);
      const raftRoutes = [[0, 9, 'z', 0], [0, 45, 'z', 2], [-18, 27, 'x', 1], [18, 27, 'x', 3]];
      c.rafts = raftRoutes.map(([x, z, axis, phase], index) => {
        const raft = p(x, z, x ? 16 : 8, x ? 8 : 16, 0, {type:'float', clearance:.65, capacity:3, loadKey:'p' + (60100 + index)});
        // 탑승 인원도 기존 발판 델타를 사용해 원거리에서도 정확히 표시합니다.
        c.collapsed[raft.id] = c.collapsed[raft.loadKey] = 0;
        // 좁은 방향의 양쪽을 엇갈려 훑어 같은 자리에 계속 머물 수 없게 합니다.
        for (const side of [-1, 1]) {
          const offset = side * 2.1;
          bumper(x + (axis === 'z' ? offset : 0), z + (axis === 'x' ? offset : 0),
            { axis, w: 3.5, d: 3.5, range: 7, speed: .7, phase: phase + (side === 1 ? Math.PI : 0), float: true, clearance: raft.clearance, raftId: raft.id });
        }
        return raft;
      });
      // 3단은 분화가 끝날 때마다 수면 위로 돌아옵니다.
      c.flood = { start: 6, rate: .12, from: -1, max: 2.8, color: '#e0612f' };
      o('wall', 0, 27, 1.6, 1.6, 3, { y: 4.5, platformId: summit.id });
      spin(0, 27, 9, 1.25, 4.75).platformId = summit.id;
      for (const [z, phase] of [[19.5, 0], [34.5, 2]]) bumper(0, z, { axis: 'x', range: 7, speed: 1.1, y: 3, phase, platformId: third.id });
      for (const [x, z] of [[0, 14], [0, 40]]) bumper(x, z, { axis: 'x', range: 10, speed: -.9, y: 1.5, phase: 1 });
    }
    if (info.id === 'triple-drop') {
      // 위층에서 떨어지면 아래층 발판이 받아 줍니다. 아래층일수록 넓고 구멍 위치가 다릅니다.
      c.spawnY = 12;
      for (const [y, count, skip, color] of [[12, 6, '', '#9a8a5c'], [6, 6, '0,0 0,5 5,0 5,5 1,3 4,2', '#6f8f69'], [0, 7, '3,3 1,1 1,5 5,1 5,5', '#5f8191']]) {
        const holes = new Set(skip.split(' '));
        for (let row = 0; row < count; row++) for (let col = 0; col < count; col++) if (!holes.has(row + ',' + col))
          p((col - (count - 1) / 2) * 4.8, 6 + (row - (count - 1) / 2) * 4.8, 4.8, 4.8, y, { type: 'collapse', delay: .55, recover: 0, color });
      }
    }
    if (info.id === 'whirlpool-bay') {
      // 선착장에서 출발해 8초 안에 소용돌이 만으로 건너가야 합니다.
      for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) p((col - 1) * 4.8, .8 + row * 4.8, 4.8, 4.8, 0, { type: 'sink', sinkAt: 8 });
      // 바깥 고리는 40초부터 차례로 잠겨 막판에는 소용돌이 가까이에서 버텨야 합니다.
      for (let row = 0; row < 7; row++) for (let col = 0; col < 7; col++) {
        const ring = Math.max(Math.abs(row - 3), Math.abs(col - 3));
        if (ring > 1) p((col - 3) * 4.8, 29.6 + (row - 3) * 4.8, 4.8, 4.8, 0, ring === 3 ? { type: 'sink', sinkAt: 40 + (row + col) % 3 * 3 } : {});
      }
      vortex(0, 29.6, 38, 85); spin(0, 29.6, 42, .7, .25);
    }
    if (info.id === 'punch-arena') {
      for (let row = 0; row < 6; row++) for (let col = 0; col < 6; col++) {
        const edge = Math.min(row, col, 5 - row, 5 - col) === 0;
        p((col - 2.5) * 4.8, 6 + (row - 2.5) * 4.8, 4.8, 4.8, 0, edge ? { type: 'sink', sinkAt: 28 + (row + col) % 3 * 3 } : {});
      }
      // 한 변에 다섯 줄씩 4칸 간격으로 깔아 바깥 줄이 잠긴 뒤 남는 4×4 링에는 모서리를 포함해 피난처가 없습니다.
      for (const [i, side] of [-1, 1].entries()) for (const [j, offset] of [-8, -4, 0, 4, 8].entries()) {
        const range = offset === 0 ? 15 : Math.abs(offset) === 4 ? 13 : 11;
        puncher(side * 16, 6 + offset, 'x', -side, range, i * 1.3 + j * .87, 0, 2.6, 28);
        puncher(offset, 6 + side * 16, 'z', -side, range, i * 1.3 + j * .87 + .43, 0, 2.6, 28);
      }
      for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) booster(x * 7.2, 6 + z * 7.2, -x * Math.SQRT1_2, -z * Math.SQRT1_2, 0, 3.6);
    }
    if (info.id === 'sumo-ring') {
      p(0, 6, 12, 12, 0, { shape: 'ring', innerRadius: 0, arc: Math.PI * 2, color: '#ffcf54' });
      for (let ring = 1; ring <= 3; ring++) {
        const innerRadius = 6 + (ring - 1) * 4, radius = innerRadius + (ring === 3 ? 5 : 4), arc = Math.PI / 6;
        for (let segment = 0; segment < 12; segment++) p(0, 6, radius * 2, radius * 2, 0, {
          shape: 'ring', innerRadius, arc, rotation: -segment * arc,
          type: 'sink', sinkAt: 45 - ring * 9, warningDuration: 1.5,
          color: ['#61dfba', '#aa85f5', '#ff718b'][ring - 1],
        });
      }
    }
    c.path = [{ x: 0, z: 6, y: 0 }];
    c.finish = null;
  } else {
    p(0, 6, 22, 16);
    switch (info.id) {
      case 'seesaw-trail': {
        c.spawnY=2; c.platforms[0].y=2;
        c.path=[[0,6,2],[0,34,2],[24,34,2],[24,62,2],[0,62,2],[0,90,2]].map(point);
        for(let i=1;i<c.path.length;i++) {
          const a=c.path[i-1],b=c.path[i],dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz)-12;
          p((a.x+b.x)/2,(a.z+b.z)/2,10,d,2,{type:'seesaw',rotation:Math.atan2(dx,dz),run:d});
          // 진행 방향의 중심축을 따라 움직여 축 위 대기를 막습니다.
          if(i%2===0) o('slider',(a.x+b.x)/2,(a.z+b.z)/2,dx?5:1,dx?1:5,2,{y:2,axis:dx?'x':'z',range:3,speed:1.3,phase:i});
        }
        for(const n of c.path) p(n.x,n.z,12,12,n.y);
        break;
      }
      case 'rotating-maze':
        p(0,42,44,56); p(0,77,14,14);
        c.path=[[0,6],[0,26],[-14,44],[14,62],[0,84]].map(point);
        for(const [i,[x,z]] of [[-9,32],[9,32],[-9,52],[9,52]].entries())
          o('maze-wall',x,z,16,.9,3.6,{period:6,phase:i*1.5});
        for(const x of [-22,22]) o('wall',x,42,1,56,3);
        for(const z of [32,52]) for(const x of [-19.75,19.75]) o('wall',x,z,4.5,2,3.6);
        bumper(0,42,{axis:'x',range:15,speed:.9}); bumper(0,62,{axis:'x',range:15,speed:-1.1,phase:1});
        break;
      case 'snow-jumps':
        c.spawnY=14; Object.assign(c.platforms[0],{y:14.04,type:'ice',rise:-.2,run:16}); c.sliding=true; c.floorY=-5;
        p(0,27,18,26,9.5,{type:'ice',rise:-9,run:26});
        p(0,45,18,10,5,{type:'ice'});
        c.path=[[0,6,14],[0,45,5],[0,66,3.8],[3,86,2.6],[1,104,1.4],[-2,120,.2],[-3,136,-1]].map(point);
        for(const n of c.path.slice(2,-1)) p(n.x,n.z,14,12,n.y,{type:'ice'});
        p(-3,136,18,18,-1,{type:'ice'});
        break;
      case 'jelly-garden': {
        route([[0,6],[0,28],[24,28],[24,52],[-4,52],[-4,76],[18,76]], 12);
        cushion(-3,20,3.2); bumper(5,27); spin(24,40,11,.8);
        o('slider',9,52,1,9,2.2,{axis:'z',range:3.5,speed:1.3});
        o('slider',7,76,1.1,9,2.2,{axis:'z',range:5,speed:1.1});
        const [, turn1, turn2, turn3, turn4, turn5, finish] = c.path;
        c.waypoints = [turn1, turn2, turn3, point([13,47.5]), point([5.5,47.5]), turn4, turn5, point([3.5,80.8]), point([10.5,80.8]), finish];
        const shield = o('wall', -5.7, 50.3, 6.4, .42, .85, { rotation: Math.PI / 4, fence: true });
        // 회전봉에 닿기 전에 착지해 다시 조향할 수 있도록 낮게 튕깁니다.
        lateBoost(22,[0,2],32,.5);
        o('sprinkler', -4, 52, 10, 1.15, .8, { speed: Math.PI / 4, force: 16, shield });
        break;
      }
      case 'spin-city':
        route([[0,6],[0,32],[26,32],[26,6],[26,-18],[0,-18]], 12);
        spin(0,25,11); Object.assign(turntable(14,32,14,-2.3),{fling:9}); Object.assign(turntable(26,15,14,2),{fling:9}); spin(26,-10,11,-1.2); spin(8,-18,11,.7);
        lateBoost(20,[0,3]);
        break;
      case 'cloud-hop': {
        c.path = [[0,6],[0,22],[12,34],[26,34],[26,52],[10,64],[-5,64]].map(point);
        for (let i=1;i<c.path.length;i++) { const n=c.path[i]; p(n.x,n.z,12,12); }
        p(18.5,43,7,7,0,{type:'moving',axis:'x',range:7.5,speed:1.2,phase:0});
        trampoline(26,56,7,5,{pushX:-6,pushZ:6});
        for (let i = 1; i < c.path.length - 1; i++) bridge(c.path[i], c.path[i + 1], 3, { openAt: 20, color: '#d9c98f' });
        trampoline(0,25,4,3,{force:12,pushX:13,pushZ:9}); trampoline(26,37,4,3,{force:12,pushZ:20});
        break;
      }
      case 'ice-express':
        route([[0,6],[0,48],[28,48],[28,12],[52,12]], 15, {type:'ice'});
        log(0,33,15,'z',11); bumper(14,48,{axis:'x',range:8,speed:1.1}); log(28,31,15,'z',12,2); bumper(46,12);
        // 금 간 얼음: 앞사람이 밟으면 잠시 뒤 깨지므로 뒷사람은 옆 칸으로 돌아갑니다.
        c.platforms = c.platforms.filter(t => !(t.x === 40 && t.z === 12));
        p(33.4,12,5.2,15,0,{type:'ice'}); p(43,12,4,15,0,{type:'ice'});
        for (const z of [7,12,17]) p(38.5,z,5,5,0,{type:'collapse',ice:true,delay:.9,recover:3,color:'#bfe3ea'});
        roller(point([28,48]),point([0,48]),4.6,4.2,0,{flat:0,snow:true}); roller(point([28,48]),point([0,48]),-4.6,4.2,2.1,{flat:0,snow:true});
        lateBoost(22,[0]);
        break;
      case 'neon-factory': {
        c.path = [[0,6],[0,44],[32,44],[32,9]].map(point);
        // 벨트 사이 경계는 맞닿게 하고, 코너·깃발 받침에는 힘을 주지 않습니다.
        const belts = [
          [[0,17.5,12,7,'z',7], [0,26,12,10,'x',-7], [0,34.5,12,7,'z',-7]],
          [[11,44,10,12,'x',7], [21,44,10,12,'x',-7]],
          [[32,33.5,12,9,'z',-7], [32,25.5,12,7,'x',7], [32,18.5,12,7,'z',7]],
        ].map(straight => straight.map(([x,z,w,d,axis,speed]) => p(x,z,w,d,0,{type:'conveyor',axis,speed})));
        for (const n of c.path) p(n.x,n.z,12,12,n.y);
        const buttons = [[0,15,8,2], [8,44,2,8], [32,36.5,8,2]].map(([x,z,w,d]) => p(x,z,w,d,.04,{type:'button'}));
        for (const [i, straight] of belts.entries()) for (const belt of straight) belt.reverseBy = buttons[i].id;
        p(16,36.5,20,3,0,{color:'#799073'});
        p(24.5,26.5,3,23,0,{color:'#799073'});
        for(const [x,z,phase] of [[0,24,0],[15,44,1],[32,23,2]]) o('crusher',x,z,8,4,2.5,{period:4.5,phase,range:5});
        o('slider',16,36.5,1.2,1.5,1.8,{axis:'z',range:1.1,speed:1.7});
        break;
      }
      case 'wind-valley':
        route([[0,6],[0,24],[23,40],[-2,57],[22,75],[-1,91]],8);
        // 바람은 6초마다 반대로 붑니다. 세 구간의 바뀌는 때를 엇갈리게 둡니다.
        fan(12,33,18,16,110); fan(11,49,20,15,-125); fan(9,66,19,14,120);
        c.obstacles.forEach((gust, i) => Object.assign(gust, { flip: 6, flipPhase: i * 2 }));
        spin(0,17,7,1); bumper(10.5,83,{axis:'z',range:2.6,speed:1.5});
        lateBoost(22,[1],20,2);
        for(const [x,z] of [[18,37],[3,53],[16,71]]) o('wall',x,z,2,3,2.5);
        break;
      case 'door-festival': {
        route([[0,6],[0,24]],12);
        const start=point([0,24]), join=point([0,58]);
        for(const side of [-1,1]) {
          const a=point([side*18,32]), b=point([side*18,51]);
          bridge(start,a,10); bridge(a,b,10); bridge(b,join,10);
          o('gate',side*18,41,10,1.2,3,{range:5,speed:1.5,phase:side===1?Math.PI:0});
        }
        bridge(start, join, 10, { color: '#9ca96e' });
        p(-11.5, 41.75, 13, 11.5, 0, { color: '#9ca96e' });
        const pivot = p(-4.8, 42, 1.8, 1.8);
        const switches = [30, 54].map(z => p(2.5, z, 3.2, 3.2, .04, { type: 'door-switch' }));
        // 짧은 골목 쪽 날개는 왼쪽 오르내리는 문까지 닿지 않습니다.
        c.door = o('turn-door', pivot.x, pivot.z, 16.6, .9, 4.8, { offset: 2.5, pivotId: pivot.id, switchIds: switches.map(pad => pad.id) });
        c.collapsed[pivot.id] = 0;
        p(0,58,14,14); bridge(join,point([0,78]),12);
        c.path.push(join,point([0,78]));
        c.waypoints = [start, point([-18,32]), point([-18,51]), join, c.path.at(-1)];
        o('slider',0,70,7,1,2.3,{axis:'x',range:7});
        break;
      }
      case 'pendulum-port':
        route([[0,6],[0,26],[24,26],[24,50],[48,50]],9);
        // 마지막 수로는 왕복하는 뗏목으로 건넙니다.
        c.platforms = c.platforms.filter(t => !(t.x===36 && t.z===50));
        p(36,50,12,8,0,{type:'moving',axis:'x',range:8,speed:.8});
        o('pendulum',0,19,3,3,2.3,{range:6,speed:1.4}); o('pendulum',15,26,3,3,2.3,{axis:'z',range:6,speed:1.2}); o('pendulum',24,41,3.5,3.5,2.4,{range:6,speed:1.1});
        bridge(c.path[3], c.path[4], 2.6, { openAt: 20, color: '#d9c98f' });
        break;
      case 'blink-trail':
        c.path=[[0,6],[0,24],[24,24],[24,48],[0,48]].map(point);
        for(let row=0;row<10;row++) for(let col=0;col<7;col++) p(col*4.8-2.4,10+row*4.8,4.8,4.8,0,{type:'collapse',delay:.85,recover:4});
        for(const n of c.path) p(n.x,n.z,8,8,0);
        break;
      case 'candy-climb':
        route([[0,6],[0,30],[22,30,2],[22,8,4],[42,8,6],[42,38,8],[12,38,10],[12,14,12]],10);
        o('slider',22,18,8,1,1.3,{y:3,axis:'x',range:5}); spin(42,25,9,.85,7.3); spin(20,38,8,-.8,9.7);
        for (const [i, lane, period, phase] of [[1,2.6,3.6,0],[1,-2.6,3.6,1.8],[3,2.6,3.4,.6],[3,-2.6,3.4,2.3],[6,2.6,3.8,1],[6,-2.6,3.8,2.9]]) roller(c.path[i + 1], c.path[i], lane, period, phase);
        bumper(0,18,{axis:'x',range:3,speed:1.4});
        lateBoost(24,[5]);
        break;
      case 'pinball-park': {
        const yard = p(13,32,52,60);
        c.path=[[0,6],[-7,40],[30,55],[32,17],[10,32]].map(point);
        for(const [x,z] of [[4,20],[13,19],[4,37],[19,43],[30,35],[22,25],[-4,52]]) cushion(x,z);
        trampoline(-6,31,6,6,{pushZ:9}); trampoline(21,53,6,6,{pushX:9}); spin(10,32,9,1.1);
        const home = { x: 8, z: 45.8 };
        c.ball = { home, radius: 1.7, yard };
        const keys = BALL_STATE_KEYS;
        Object.assign(c.collapsed, { [keys.x]: home.x, [keys.z]: home.z, [keys.vx]: 0, [keys.vz]: 0, [keys.returnAt]: -1 });
        break;
      }
      case 'chaos-crown': {
        route([[0,6],[0,32],[30,32],[30,0],[52,0,2],[52,52,4],[23,52,6]],10);
        const finish = point([23,20,8]);
        c.path.push(finish);
        spin(0,25,9); o('gate',30,14,10,1,3,{range:5,speed:1.2}); fan(52,30,10,17,-105); spin(40,52,9,-1.1,5.3);
        bumper(15,32,{axis:'z',range:3.2,speed:1.3}); bumper(52,14,{axis:'x',range:3.2,speed:1.4,y:2.4}); bumper(52,43,{axis:'x',range:3.2,speed:-1.4,y:3.8});
        lateBoost(28,[1,3],24,3);
        p(23,44.5,10,5,7,{rotation:Math.PI,rise:2,run:5});
        const landing = p(23,41,10,2,8);
        c.crownBridge = p(23,32.5,4.6,15,8,{type:'crown-bridge',color:'#668b79',fallY:1.5});
        const side = {color:'#a78b66'};
        // 좌우로 돌면 동쪽 대기 발판에서 서쪽 계단 상단으로 건널 수 있습니다.
        p(32.65,35,4.3,10,8,side);
        p(31.4,42,6.8,4,8,side);
        p(13.5,50.375,9,7.25,6,side);
        for (const [z, y] of [[44.5,6.5],[40,7],[35.5,7.5]]) p(12,z,6.2,4.5,y,side);
        p(12.2,25.625,6.6,15.25,8,side);
        p(16.75,21.5,2.5,7,8,side);
        const approach = c.path.slice(1,-1);
        c.waypoints = [...approach, point([12,50,6]), point([12,22,8]), finish];
        c.bridgeWaypoints = [...approach, landing, finish];
        break;
      }
      case 'rocket-road':
        route([[0,6],[0,46],[34,46],[34,96],[0,96],[0,126]],11);
        for(const [x,z,dx,dz] of [[0,18,0,1],[5,46,1,0],[34,60,0,1],[29,96,-1,0],[0,100,0,1]]) Object.assign(booster(x,z,dx,dz),{power:46,lift:9});
        // 직선 양쪽 받침에서 번갈아 튀어나오는 펀치 벽입니다.
        for(const [i,z] of [58,66,74,82,90].entries()) puncher(i%2?27:41,z,'x',i%2?1:-1,7,i*.45,0,2.3);
        o('crusher',17,96,8,4,2.5,{period:4.2,phase:1,range:5}); o('crusher',0,38,8,4,2.5,{period:3.6,phase:2,range:5});
        o('slider',24,46,1,7,2.2,{axis:'z',range:3.5,speed:1.4});
        o('slider',0,118,1,8,2.2,{axis:'x',range:4,speed:1.6});
        break;
      case 'choco-swamp':
        route([[0,6],[0,40],[-28,40],[-28,80],[0,80],[0,104]],14);
        // 소용돌이 반대편은 진흙으로 덮고, 진흙 안쪽까지 흡입 범위를 겹칩니다.
        mud(-1.75,24,10.5,18); mud(-14,41.75,12,10.5); mud(-29.75,60,10.5,20); mud(-14,78.25,12,10.5); mud(-1.75,92,10.5,12);
        vortex(10,24,30,58); vortex(-14,30,30,58); vortex(-18,60,30,58); vortex(-14,90,30,58); vortex(10,92,28,56);
        o('log',0,24,12,1.2,1,{axis:'z',range:8,speed:1.1}); o('log',-14,80,1.2,7,1,{axis:'x',range:6,speed:1.1,phase:1});
        break;
      case 'tiptoe-bridge': {
        // 진짜 길은 정해져 있고 나머지는 밟는 순간 떨어지는 가짜입니다. 3초 뒤 다시 숨습니다.
        const fields=[[16.4,'0,3 1,3 1,2 1,1 2,1 3,1 3,2 4,2 4,3 4,4 5,4 6,4 6,5 7,5','0,5 6,2'],
          [66.8,'0,1 1,1 1,2 2,2 2,3 3,3 3,4 3,5 4,5 5,5 5,4 6,4 6,3 7,3','1,5 5,2']];
        // 진짜 길은 판마다 새로 뽑습니다. 줄마다 옆으로 0~2칸 옮기고, 막다른 진짜 발판도 둘 둡니다.
        if (seed) for (const [i, field] of fields.entries()) {
          let cells, sideways;
          do {
            let col = i ? 1 + Math.floor(random() * 5) : 3; cells = ['0,' + col]; sideways = 0;
            for (let row = 1; row < 8; row++) {
              cells.push(row + ',' + col);
              const goal = Math.max(0, Math.min(6, col + Math.floor(random() * 5) - 2));
              while (col !== goal) { col += Math.sign(goal - col); sideways++; cells.push(row + ',' + col); }
            }
          } while (sideways < 5 || sideways > 8);
          field[1] = cells.join(' ');
          field[2] = [0, 6].map(row => row + ',' + Math.floor(random() * 7)).join(' ');
        }
        const cell=(z0,[row,col],dz=0)=>({x:(col-3)*4.8,z:z0+row*4.8+dz,y:0});
        c.waypoints=[];
        for(const [i,[z0,path,decoys]] of fields.entries()) {
          const cells=path.split(' ').map(k=>k.split(',').map(Number)), real=new Set([...path.split(' '),...decoys.split(' ')]);
          for(let row=0;row<8;row++) for(let col=0;col<7;col++)
            p((col-3)*4.8,z0+row*4.8,4.8,4.8,0,real.has(row+','+col)?{}:{type:'collapse',fake:true,delay:0,recover:3});
          // 자동 주행 검증용 경로: 진짜 발판 중심만 밟고 섬으로 나갑니다.
          if(i) c.waypoints.push({x:cell(z0,cells[0]).x,z:61,y:0});
          c.waypoints.push(...cells.map(k=>cell(z0,k)),cell(z0,cells.at(-1),5.5),i?{x:0,z:108.8,y:0}:{x:0,z:58.4,y:0});
        }
        p(0,58.4,34,12); p(0,108.8,34,12);
        c.path=[[0,6],[0,58.4],[0,108.8]].map(point);
        o('slider',0,58.4,1,6,2.2,{axis:'x',range:11,speed:.9});
        break;
      }
      case 'sky-tower':
        // 경사길 전체가 기본 동선이고, 두 엘리베이터는 같은 깃발 사이를 잇는 지름길입니다.
        route([[0,6],[0,30],[24,30,2],[24,54,4],[0,54,6],[-24,54,8],[-24,78,10],[0,78,12],[0,104,12]],10);
        c.waypoints=c.path.slice(1);
        c.path=[[0,6],[0,30],[0,54,6],[0,104,12]].map(point);
        lift(0,42,8,0,6); p(0,36.5,6,3); p(0,47.5,6,3,6);
        lift(0,66,8,6,12,.9,Math.PI); p(0,60.5,6,3,6); p(0,71.5,6,3,12);
        spin(24,54,9,-1.3,4.25); spin(-24,54,9,1.4,8.25); spin(0,94,9,1.3,12.25);
        o('slider',12,30,1,9,2.2,{y:1,axis:'z',range:3,speed:1.2}); o('slider',12,54,1,9,2.2,{y:5,axis:'z',range:3,speed:1.2,phase:1.5});
        booster(0,84,0,1,12);
        break;
    }
    c.checkpoints = c.path.slice(1,-1).map((n,i)=>({...n,radius:info.id==='pinball-park'?4:5,index:i}));
    if(c.sliding) c.checkpoints=[];
    c.finish = { ...c.path.at(-1), radius: 4 };
    // 공통 직선 구간 없이 각 맵의 동선에서 바로 완주합니다.
    p(c.finish.x,c.finish.z,10,10,c.finish.y);
  }
  if (seed) {
    // 생존 맵의 장치는 시작 3초 보호와 후반 변화에 맞춰 둔 시각이라 앞당기지 않습니다.
    if (rule === 'race') shiftHazards(c, Math.floor(random() * 200) / 10);
    if (!NO_MIRROR.has(info.id) && random() < .5) mirrorCourse(c);
  }
  const xs=c.platforms.map(t=>Math.abs(t.x)+Math.max(t.w,t.d)/2+(t.range||0));
  const zs=c.platforms.flatMap(t=>[t.z-Math.max(t.w,t.d)/2-(t.range||0),t.z+Math.max(t.w,t.d)/2+(t.range||0)]);
  c.bounds={x:Math.max(...xs)+20,minZ:Math.min(...zs)-20,maxZ:Math.max(...zs)+20};
  // 화면에서 한 번씩 알리는 맵 변화입니다. [시각, 문구]
  const openAt = c.platforms.find(t => t.openAt)?.openAt, disc = c.platforms.find(t => t.hole);
  c.events = [];
  if (openAt) c.events.push([openAt, c.platforms.some(t => t.openAt && t.type === 'boost') ? '🚀 역전 부스터가 열렸어요!' : '🌉 구름 다리가 열렸어요!']);
  if (disc) {
    c.events.push([disc.hole.sinkAt - disc.hole.warningDuration, '⚠️ 가운데가 뚫려요!'],
      [disc.rampAt, '🌀 점프해도 밀려요!']);
    for (const [at] of disc.flingStages) c.events.push([at - 3, '🌀 곧 더 세게 밀려요!']);
  }
  if (rule === 'survival' && ['log-lake', 'tide-tiles'].includes(info.id)) c.events.push([28, '🌊 모서리가 곧 사라져요!'], [38, '🌊 바깥 줄이 곧 사라져요!']);
  c.length=Math.max(...zs); c.finishZ=c.finish?.z ?? null;
  c.tip=info.id==='sumo-ring'?info.description:c.sliding?'속도를 유지하며 5번 점프 · 떨어지면 출발점부터 다시!':info.id==='signal-square'?'무작위 색·모양으로 이동 · 대기 3초→1초 · 나머지 바닥은 열려요!':rule==='survival'?'떨어지면 탈락 · 주황색 경고를 보고 이동해요.':'번호 깃발을 순서대로 · 떨어지면 마지막 깃발에서 다시!';
  if (disc) c.tip = '주황색 가운데를 피해요! 30초부터 점프해도 밀려요.';
  return c;
}
