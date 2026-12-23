// 이동·충돌은 서버에서 판정하고 같은 장애물 시간을 화면에 전달합니다.
import { BALL_STATE_KEYS, MAPS, createCourse, availableMaps, SIGNALS } from './courses.js';
export { MAPS, createCourse, availableMaps, SIGNALS };
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// 조작감과 판정에 쓰는 값입니다. 바꾸면 코스 완주 테스트를 함께 확인하세요.
export const PHYSICS = Object.freeze({
  runSpeed: 10, groundAcceleration: 16, airAcceleration: 5.5, springAcceleration: .8, springControl: .65,
  gravity: 25, jumpSpeed: 10.4, coyoteTime: .1, jumpBuffer: .12,
  diveSpeed: 18, diveLift: 5.5, diveAirLift: 1, diveCooldown: 1.2,
  iceDrag: .65, iceForce: 8, iceMaxSpeed: 11.5,
  boostPower: 19, boostLift: 4.5, mudSpeed: .45, mudJump: .75, punchKnockback: 20,
  bodyRadius: .54, bodySpacing: 1.3, bodyHeight: 1.65, maxPushImpulse: 9, pushFactor: .56,
  platformThickness: .8, supportMargin: .15, stepTolerance: .3, groundSnap: .1,
  cushionBase: 10, cushionGain: 1.05, cushionMax: 25, cushionMaxSpeed: 28, bumperKnockback: 15, hazardKnockback: 10,
  survivalGrace: 3, survivalFloor: -3, raceFloor: -11, respawnGhost: .85, respawnHitCooldown: .8,
  substep: 1 / 90, maxDelta: .06, collisionPasses: 3,
  // 돌발 규칙용 값입니다. 평소에는 꺼져 있습니다.
  iceEverywhere: false, diveKnockback: 16,
});
// 돌발 규칙이 걸린 판은 코스가 자기 물리 값을 들고 있습니다.
export const physicsOf = course => course?.physics || PHYSICS;
const STABLE = Object.freeze({ active: true, remaining: Infinity, warning: false });
const SLIDING = new Set(['bumper', 'log', 'slider']);
const ROUND_HAZARDS = new Set(['bumper', 'pendulum', 'cushion', 'roller']);

export function signalState(timeSeconds, seed = 0) {
  let time=Math.max(0,timeSeconds-6),cycle=0,wait=3,random=seed>>>0,group=random%4;
  while(time>=wait+2.5) {
    time-=wait+2.5;cycle++;wait=Math.max(1,3-cycle*.25);
    random=(Math.imul(random,1664525)+1013904223)>>>0;
    group=(group+1+random%3)%4;
  }
  return { group, remaining:Math.max(0,wait-time)+Math.max(0,6-timeSeconds), open:timeSeconds>=6 && time>=wait && time<wait+2 };
}

// openAt은 늦게 열리는 발판, sinkAt은 후반에 사라지는 발판입니다. 발판이 원래 하던 움직임과 함께 적용합니다.
export function platformTiming(platform, timeSeconds, collapsed = {}, seed = 0) {
  if (platform.openAt > timeSeconds) return { active: false, remaining: platform.openAt - timeSeconds, warning: false };
  const timing = cycleTiming(platform, timeSeconds, collapsed, seed);
  if (platform.sinkAt === undefined || platform.type === 'sink') return timing;
  const remaining = platform.sinkAt - timeSeconds;
  if (remaining <= 0) return { active: false, remaining, warning: false };
  return timing.active && remaining < Math.min(2, timing.remaining) ? { active: true, remaining, warning: true } : timing;
}

function cycleTiming(platform, timeSeconds, collapsed, seed) {
  if(platform.type==='signal') {
    const signal=signalState(timeSeconds,seed),safe=platform.signalGroup===signal.group;
    return {active:safe || !signal.open,remaining:signal.remaining,warning:!safe && timeSeconds>=6 && signal.remaining>0 && signal.remaining<=1};
  }
  if (platform.type === 'collapse') {
    const touched = collapsed[platform.id];
    if (touched === undefined) return STABLE;
    const elapsed = timeSeconds - touched, delay = platform.delay ?? 1;
    const active = elapsed < delay || (platform.recover > 0 && elapsed >= delay + platform.recover);
    return { active, remaining: Math.max(0, delay - elapsed), warning: active && elapsed < delay };
  }
  if (platform.type === 'sink') {
    const remaining = platform.sinkAt - timeSeconds;
    return { active: remaining > 0, remaining, warning: remaining > 0 && remaining <= (platform.warningDuration ?? 2) };
  }
  if (platform.type !== 'disappear') return STABLE;
  const period = platform.period, warmup = platform.warmup || 0, warningDuration = platform.warningDuration ?? 1;
  const cycle = time => {
    const phase = ((time + (platform.phase || 0)) % period + period) % period;
    const active = phase < period * 0.7;
    return { active, remaining: (active ? period * 0.7 : period) - phase };
  };
  // 준비 시간이 끝나는 순간 잠길 발판도 미리 경고합니다.
  if (timeSeconds < warmup) {
    const until = warmup - timeSeconds, next = cycle(warmup);
    const remaining = next.active ? until + next.remaining : until;
    return { active: true, remaining, warning: remaining <= warningDuration };
  }
  const { active, remaining } = cycle(timeSeconds);
  return { active, remaining, warning: active && remaining <= warningDuration };
}

export function platformActive(platform, timeSeconds, collapsed, seed = 0) {
  return platformTiming(platform, timeSeconds, collapsed, seed).active;
}

export function floodLevel(course, t) {
  const f = course.flood;
  return f ? Math.min(f.max, f.from + Math.max(0, t - f.start) * f.rate) : -Infinity;
}

const LOG_WAVE_SPEED = 7.5, LOG_WAVE_OFFSET = 14, LOG_WAVE_WARNING = 1.5;
const LOG_WAVE_TILT_TIME = .8, LOG_WAVE_TILT = .2, LOG_WAVE_PUSH = 260;
const LOG_DROP_FALL = .55, LOG_DROP_SINK = .45;
// 1.35와 1.05의 각속도가 함께 두 번 위상을 되찾는 주기에 맞춰, 파도의 최대 기울기와 평행 통나무의 통과를 엇갈리게 합니다.
const LOG_WAVE_CYCLE = 4 * Math.PI / .15;
const LOG_DROPS = [
  [7.75, -1, 0], [19.45, 0, 1], [31.1, 0, -1], [42.6, 1, 0],
  [54.6, -1, 0], [67.4, 0, -1], [79.05, 0, 1],
];

export function logWavePose(lake, timeSeconds) {
  const time = Math.max(0, Math.fround(timeSeconds)) % LOG_WAVE_CYCLE;
  for (const [dropAt, dx, dz] of LOG_DROPS) {
    const age = time - dropAt;
    if (age < -LOG_WAVE_WARNING) break;
    if (age >= 2 * LOG_WAVE_OFFSET / LOG_WAVE_SPEED) continue;
    const warning = age < 0, travel = Math.max(0, age) * LOG_WAVE_SPEED;
    const falling = clamp(1 + age / LOG_DROP_FALL, 0, 1);
    const dropX = lake.x - dx * LOG_WAVE_OFFSET, dropZ = lake.z - dz * LOG_WAVE_OFFSET;
    return {
      x: dropX + dx * travel, z: dropZ + dz * travel, dx, dz, dropX, dropZ, warning,
      logVisible: age < LOG_DROP_SINK,
      logY: lake.waterY + 1.15 + 11 * (1 - falling * falling) - 3 * clamp(age / LOG_DROP_SINK, 0, 1),
    };
  }
  return null;
}

export function logWaveTilt(tile, wave) {
  if (!wave || wave.warning) return 0;
  const width = wave.dx ? tile.w : tile.d;
  const penetration = (wave.x - tile.x) * wave.dx + (wave.z - tile.z) * wave.dz + width / 2;
  const phase = penetration / (LOG_WAVE_SPEED * LOG_WAVE_TILT_TIME);
  return phase > 0 && phase < 1 ? LOG_WAVE_TILT * Math.sin(Math.PI * phase) ** 2 : 0;
}

const CROWN_LINK = 5, CROWN_SIDE_LINK = 2, CROWN_WARNING = 1.5, CROWN_TURN = 1.5;
const CROWN_SIDE_AT = CROWN_LINK + CROWN_WARNING + CROWN_TURN;
const CROWN_CYCLE = CROWN_SIDE_AT + CROWN_SIDE_LINK + CROWN_WARNING + CROWN_TURN;
const RAFT_WARNING = .75, RAFT_SINK = .12, RAFT_MAX_SPEED = .18, RAFT_RISE = .22;
export const RAFT_MAX_DEPTH = .95;

export function crownBridgeState(timeSeconds, turn = 1) {
  const time = Math.max(0, Math.fround(timeSeconds)) % CROWN_CYCLE;
  const toSummit = time < CROWN_SIDE_AT;
  const phase = toSummit ? time : time - CROWN_SIDE_AT;
  const link = toSummit ? CROWN_LINK : CROWN_SIDE_LINK, turnAt = link + CROWN_WARNING;
  const warning = phase >= link && phase < turnAt, turning = phase >= turnAt;
  const q = turning ? (phase - turnAt) / CROWN_TURN : 0;
  const shake = warning ? (phase - CROWN_LINK) / CROWN_WARNING : 0;
  const offset = Math.PI / 2 * q * q * (3 - 2 * q) + .025 * Math.sin(Math.PI * shake) * Math.sin(6 * Math.PI * shake);
  return { rotation: turn * (toSummit ? 0 - offset : offset - Math.PI / 2), toSummit, warning, turning, remaining: Math.max(0, turnAt - phase) };
}

export function raftState(raft, collapsed = {}) {
  const depth = collapsed[raft.id] ?? 0, count = collapsed[raft.loadKey] ?? 0;
  return { depth, count, overloaded: count > raft.capacity };
}

function floatHeight(platform, time, course, depth) {
  return Math.max(platform.y, floodLevel(course, Math.fround(time)) + platform.clearance - depth);
}

// 후반에 빨라지는 원판입니다. rampAt부터 6초에 걸쳐 rampTo배가 되며 회전 각도는 끊기지 않습니다.
function turntableSpin({ speed, rampAt = Infinity, rampTo = 1 }, time) {
  const since = Math.max(0, time - rampAt), easing = Math.min(since, 6), gain = (rampTo - 1) * speed;
  return { angle: time * speed + gain * (easing * easing / 12 + Math.max(0, since - 6)), speed: speed + gain * easing / 6 };
}

// 원본 발판의 두 시각을 비교해 탑승자의 이동과 화면 예측에 같은 회전량을 씁니다.
export function platformTurn(platform, time, dt) {
  if (platform.type === 'rotating') return platform.rampAt
    ? turntableSpin(platform, time).angle - turntableSpin(platform, time - dt).angle : platform.speed * dt;
  return platformPose(platform, time).rotation - platformPose(platform, time - dt).rotation;
}

export function overHole(disc, player, time) {
  return disc?.hole && time >= disc.hole.sinkAt && Math.hypot(player.x - disc.x, player.z - disc.z) < disc.hole.radius;
}

// 바깥으로 미는 힘은 각 단계가 시작될 때부터 4초에 걸쳐 높입니다.
function discFling(disc, time) {
  let force = disc.fling;
  for (const [at, target] of disc.flingStages) {
    if (time <= at) break;
    force += (target - force) * Math.min(1, (time - at) / 4);
  }
  return force;
}

// flip초마다 방향이 바뀌는 바람입니다. 바뀌기 1.2초 전에 알립니다.
export function fanGust(fan, time) {
  if (!fan.flip) return { sign: 1, warning: false };
  const at = time + (fan.flipPhase || 0);
  return { sign: Math.floor(at / fan.flip) % 2 ? -1 : 1, warning: at % fan.flip >= fan.flip - 1.2 };
}

export function platformPose(platform, timeSeconds, state = {}, course = {}) {
  if (platform.type === 'float') return { ...platform, y: floatHeight(platform, timeSeconds, course, state[platform.id] ?? 0) };
  if (platform.type === 'crown-bridge') return { ...platform, ...crownBridgeState(timeSeconds, platform.turn) };
  if(platform.type==='seesaw') return {...platform,rise:platform.w*Math.tan(state[platform.id]||0),run:platform.w};
  if (platform.type === 'rotating') {
    const { angle, speed } = turntableSpin(platform, timeSeconds);
    const pose = { ...platform, rotation: (platform.rotation || 0) + angle, speed };
    if (platform.hole) {
      const timing = platformTiming(platform.hole, timeSeconds);
      pose.innerRadius = timing.active ? 0 : platform.hole.radius;
      pose.warning = timing.warning;
      pose.fling = discFling(platform, timeSeconds);
    }
    return pose;
  }
  if (platform.type !== 'moving') return platform;
  const pose = { ...platform };
  pose[platform.axis] += Math.sin(timeSeconds * platform.speed + (platform.phase || 0)) * platform.range;
  return pose;
}

const platformIndex = new WeakMap();
function platformById(course, id) {
  let index = platformIndex.get(course.platforms);
  if (!index) { index = new Map(course.platforms.map(p => [p.id, p])); platformIndex.set(course.platforms, index); }
  return index.get(id);
}

const BELT_WARNING = 1.5;
const BELT_REVERSED = 4;
export const BELT_COOLDOWN = 10;
const BELT_IDLE = Object.freeze({ warning: false, reversed: false, cooldown: 0 });
const DOOR_WARNING = 1.5, DOOR_TURN = 1.5, DOOR_COOLDOWN = 6;
export const DOOR_LOCKOUT = DOOR_WARNING + DOOR_TURN + DOOR_COOLDOWN;
const QUARTER_TURN = Math.PI / 2;
export const SPRINKLER_LEAD = .45;

export function beltReversal(platform, timeSeconds, collapsed) {
  const startedAt = collapsed?.[platform.reverseBy ?? platform.id];
  if (startedAt === undefined || timeSeconds === undefined) return BELT_IDLE;
  // 경고와 역회전 경계는 바이너리 패킷과 동일한 시각 정밀도로 비교합니다.
  const time = Math.fround(timeSeconds), start = Math.fround(startedAt);
  const reverseAt = Math.fround(start + BELT_WARNING), end = Math.fround(start + BELT_WARNING + BELT_REVERSED);
  return {
    warning: time >= start && time < reverseAt,
    reversed: time >= reverseAt && time < end,
    cooldown: timeSeconds < startedAt ? 0 : Math.max(0, BELT_COOLDOWN - (timeSeconds - startedAt)),
  };
}

export function turnDoorState(door, timeSeconds, collapsed) {
  const turns = collapsed?.[door.pivotId] ?? 0;
  const [front, back] = door.switchIds;
  const startedAt = Math.max(collapsed?.[front] ?? -Infinity, collapsed?.[back] ?? -Infinity);
  const time = Math.fround(timeSeconds);
  if (!turns || !Number.isFinite(startedAt)) return { rotation: turns % 2 ? 0 : QUARTER_TURN, warning: false, speed: 0, direction: 0, cooldown: 0 };
  const movingAt = Math.fround(startedAt + DOOR_WARNING);
  const stoppedAt = Math.fround(startedAt + DOOR_WARNING + DOOR_TURN);
  const q = clamp((time - movingAt) / (stoppedAt - movingAt), 0, 1);
  const direction = turns % 2 ? -1 : 1;
  return {
    rotation: (turns % 2 ? 0 : QUARTER_TURN) - direction * (1 - q * q * (3 - 2 * q)) * QUARTER_TURN,
    warning: time >= startedAt && time < movingAt,
    speed: direction * 6 * q * (1 - q) * QUARTER_TURN / DOOR_TURN,
    direction,
    cooldown: Math.max(0, Math.fround(startedAt + DOOR_LOCKOUT) - time),
  };
}

// 낮은 물줄기와 펜스의 회전된 상자가 만나는 선분 위치입니다. 1이면 끝까지 뻗습니다.
export function sprinklerShieldFraction(sprinkler, x, z, y = sprinkler.y + .23) {
  const wall = sprinkler.shield, cos = Math.cos(wall.rotation), sin = Math.sin(wall.rotation);
  const dx = sprinkler.x - wall.x, dz = sprinkler.z - wall.z;
  const rayX = x - sprinkler.x, rayZ = z - sprinkler.z, originY = sprinkler.y + .23;
  let near = 0, far = 1;
  for (const [start, ray, half] of [
    [dx * cos - dz * sin, rayX * cos - rayZ * sin, wall.w / 2],
    [dx * sin + dz * cos, rayX * sin + rayZ * cos, wall.d / 2],
    [originY - wall.y - wall.h / 2, y - originY, wall.h / 2],
  ]) {
    if (Math.abs(ray) < 1e-9) {
      if (Math.abs(start) > half) return 1;
      continue;
    }
    const a = (-half - start) / ray, b = (half - start) / ray;
    near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
    if (near > far) return 1;
  }
  return near;
}

// 물줄기가 울타리에 막혀 실제로 닿는 길이입니다. 화면과 밀림 판정이 같은 값을 씁니다.
export const sprinklerReach = (sprinkler, rotation) =>
  sprinkler.w * sprinklerShieldFraction(sprinkler, sprinkler.x + sprinkler.w * Math.cos(rotation), sprinkler.z - sprinkler.w * Math.sin(rotation));

// 물리 이동과 바닥 화살표가 같은 월드 방향을 사용합니다.
export function conveyorVelocity(platform, timeSeconds, collapsed) {
  const speed = platform.reverseBy && beltReversal(platform, timeSeconds, collapsed).reversed ? -platform.speed : platform.speed;
  return { x: platform.axis === 'x' ? speed : 0, z: platform.axis === 'x' ? 0 : speed };
}

// 가속 패드는 패드 방향으로 낮게 튕겨 보내고, 옆 방향 속도는 일부만 남깁니다.
function boost(player, pad, P) {
  const power = pad.power || P.boostPower, dx = pad.dirX || 0, dz = pad.dirZ ?? 1;
  const along = player.vx * dx + player.vz * dz;
  player.vx = (player.vx - along * dx) * .3 + dx * power;
  player.vz = (player.vz - along * dz) * .3 + dz * power;
  player.vy = pad.lift ?? P.boostLift; player.bounceCooldown = .6;
  spring(player, pad, 3, P);
}

function spring(player, source, kind, P = PHYSICS) {
  player.springCount = ((player.springCount || 0) + 1) & 65535;
  player.springSource = source.id;
  player.springKind = kind;
  player.springControl = P.springControl;
  player.grounded = false; player.coyoteTime = 0; player.jumpBuffer = 0;
}

export function obstaclePose(obstacle, timeSeconds, course) {
  let { x, z } = obstacle;
  let y = obstacle.y || 0;
  if (obstacle.float && course) y = floatHeight(obstacle, timeSeconds, course, course.collapsed?.[obstacle.raftId] ?? 0);
  let rotation = obstacle.rotation || 0;
  const angle = timeSeconds * (obstacle.speed || 0) + (obstacle.phase || 0);
  if (obstacle.orbitRadius) {
    x += Math.sin(angle) * obstacle.orbitRadius;
    z += Math.cos(angle) * obstacle.orbitRadius;
    rotation = angle + Math.PI;
  }
  if (obstacle.type === 'spinner') rotation = angle;
  if (obstacle.type === 'sprinkler') rotation = Math.fround(timeSeconds) * obstacle.speed + obstacle.phase;
  if (obstacle.type === 'turn-door') return { x, y, z, active: true, ...turnDoorState(obstacle, timeSeconds, course?.collapsed) };
  if(obstacle.type==='maze-wall') {
    const time=timeSeconds+obstacle.phase,phase=time%obstacle.period,q=clamp((phase-obstacle.period+2)/2,0,1);
    rotation=(Math.floor(time/obstacle.period)+q*q*(3-2*q))*Math.PI/2*(obstacle.turn||1);
  }
  if (obstacle.type === 'gate') y += (Math.sin(angle) + 1) * obstacle.range / 2;
  if (obstacle.type === 'pendulum') { if (obstacle.axis === 'z') z += Math.sin(angle) * obstacle.range; else x += Math.sin(angle) * obstacle.range; y += Math.abs(Math.sin(angle)) * 1.8; }
  if (SLIDING.has(obstacle.type) && obstacle.range) {
    if (obstacle.axis === 'z') z += Math.sin(angle) * obstacle.range;
    else x += Math.sin(angle) * obstacle.range;
  }
  let warning = false;
  if(obstacle.type==='maze-wall') { const phase=(timeSeconds+obstacle.phase)%obstacle.period; warning=phase>=obstacle.period-3 && phase<obstacle.period-2; }
  if (obstacle.type === 'fan') warning = fanGust(obstacle, timeSeconds).warning;
  if (obstacle.type === 'roller') {
    // 위에서 아래로 굴러 내려온 뒤 다시 위에서 출발합니다. 경사 구간에서는 바닥 높이를 따라갑니다.
    const q = ((timeSeconds + obstacle.phase) % obstacle.period) / obstacle.period, along = q * obstacle.length;
    x += obstacle.dirX * along; z += obstacle.dirZ * along;
    y += obstacle.rise * clamp((along - obstacle.flat) / obstacle.run, 0, 1);
    return { x, y, z, rotation: Math.atan2(obstacle.dirX, obstacle.dirZ), active: q < .96, warning, extension: 0, along };
  }
  let extension = 0;
  if (obstacle.type === 'puncher') {
    const q = ((timeSeconds + (obstacle.phase || 0)) % obstacle.period + obstacle.period) % obstacle.period;
    warning = q >= obstacle.period - 1.6 && q < obstacle.period - .6;
    extension = q < obstacle.period - .6 ? 0 : q < obstacle.period - .45 ? (q - obstacle.period + .6) / .15 : q < obstacle.period - .15 ? 1 : (obstacle.period - q) / .15;
    if (obstacle.axis === 'z') z += extension * obstacle.range * obstacle.dir;
    else x += extension * obstacle.range * obstacle.dir;
  }
  if (obstacle.type === 'crusher') {
    const phase = ((timeSeconds + obstacle.phase) % obstacle.period + obstacle.period) % obstacle.period;
    warning = phase >= obstacle.period - 1;
    y += phase < 1 ? 0 : phase < 1.6 ? (phase - 1) / .6 * obstacle.range : obstacle.range;
  }
  const platform = obstacle.platformId && course && platformById(course, obstacle.platformId);
  const active = !platform || platformActive(platform, timeSeconds, course.collapsed, course.seed);
  return { x, y, z, rotation, active, warning, extension };
}

// 한 줄은 6칸입니다. 인원이 모자란 줄은 가운데에 모아 세워 좌우 치우침을 없앱니다.
export function createRacer(index = 0, total = 30, spawnY = 0) {
  const slot = clamp(Math.floor(Number(index) || 0), 0, 29);
  const count = clamp(Math.floor(Number(total) || 30), slot + 1, 30);
  const row = Math.floor(slot / 6), inRow = Math.min(6, count - row * 6);
  const x = (slot % 6 - (inRow - 1) / 2) * 2.4;
  const z = 2 + row * 2.1;
  return { x, y: spawnY, z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, touched: false, checkpoint: -1, progress: 0, finished: false, eliminated: false, fallCount: 0, hits: 0, spawnX: x, spawnZ: z, jumpHeld: false, diveHeld: false, diveCooldown: 0, hitCooldown: 0, bounceCooldown: 0, bumpTime: 0, ghostTime: 0, coyoteTime: 0, jumpBuffer: 0, jumpCount: 0, landCount: 0, supportId: null, surface: 0, springControl: 0, springCount: 0 };
}

export function supportAt(course, x, z, timeSeconds, ceiling = Infinity) {
  const margin = PHYSICS.supportMargin;
  const fixedTileSeams = course.id === 'tide-tiles' || course.id === 'signal-square';
  let best = null, bestY = -Infinity, nearest = Infinity;
  for (const platform of course.platforms) {
    const p = platformPose(platform, timeSeconds, course.collapsed, course), rotation = p.rotation || 0;
    const cos = rotation ? Math.cos(rotation) : 1, sin = rotation ? Math.sin(rotation) : 0;
    const dx = x - p.x, dz = z - p.z, lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
    if (p.hole && Math.hypot(dx, dz) < p.innerRadius) continue;
    const inside = p.shape === 'ring'
      ? Math.hypot(lx, lz) >= Math.max(0, p.innerRadius - margin) && Math.hypot(lx, lz) < p.w / 2 + margin && ((Math.atan2(lz, lx) + Math.PI * 2) % (Math.PI * 2)) <= p.arc + 1e-9
      : p.type === 'rotating' ? Math.hypot(lx / (p.w / 2 + margin), lz / (p.d / 2 + margin)) < 1 : Math.abs(lx) < p.w / 2 + margin && Math.abs(lz) < p.d / 2 + margin;
    if (!inside) continue;
    const y = p.y + (p.rise ? clamp((p.type==='seesaw'?lx:lz) / p.run, -.5, .5) * p.rise : 0);
    if (y > ceiling) continue;
    if (fixedTileSeams) {
      // 이음새에서 양옆 발판이 번갈아 받쳐 주지 않도록 침수 여부와 관계없이 한 칸을 고릅니다.
      const distance = dx * dx + dz * dz;
      if (distance >= nearest) continue;
      nearest = distance; best = p; bestY = y;
      continue;
    }
    // 같은 높이면 나중에 만든 발판(깃발 받침 등)을 우선합니다.
    if (y >= bestY && platformActive(p, timeSeconds, course.collapsed, course.seed)) { best = p; bestY = y; }
  }
  if (fixedTileSeams && best && !platformActive(best, timeSeconds, course.collapsed, course.seed)) return null;
  return best && { ...best, y: bestY };
}

// 가짜 발판은 착지 점프보다 먼저 없애고, 낮게 스치는 경우도 붕괴시킵니다.
function triggerFakeTile(player, platform, course, timeSeconds) {
  if (!platform?.fake || player.y > platform.y + .6) return false;
  course.collapsed[platform.id] = timeSeconds;
  player.grounded = false; player.touched = false; player.coyoteTime = 0; player.supportId = null;
  return true;
}

export function stepPlayer(player, input = {}, course, timeSeconds, delta, settle = true) {
  if (player.finished || player.eliminated) return;
  const P = physicsOf(course);
  const dt = clamp(Number(delta) || 1 / 30, 0.001, P.maxDelta);
  let ix = clamp(Number(input.x) || 0, -1, 1);
  let iz = clamp(Number(input.z) || 0, -1, 1);
  const magnitude = Math.hypot(ix, iz);
  if (magnitude > 1) { ix /= magnitude; iz /= magnitude; }
  const jump = !!input.jump && !player.jumpHeld;
  const dive = !!input.dive && !player.diveHeld;
  player.jumpHeld = !!input.jump; player.diveHeld = !!input.dive;
  // 이번 단계에 발판을 밟았는지 기록합니다. 착지 직후 예약 점프로 떠도 붕괴·깃발 판정에 사용합니다.
  player.touched = false;
  const disc = course.platforms[0];
  // 개방 순간 중앙에 있으면 예약 점프나 범퍼로 다시 튀어 오르지 않고 구멍으로 떨어집니다.
  if (overHole(disc, player, timeSeconds) && (timeSeconds - dt < disc.hole.sinkAt || player.grounded)) player.dropping = true;
  if (player.dropping) {
    player.grounded = false; player.supportId = null; player.coyoteTime = player.jumpBuffer = 0;
    player.vx = player.vz = 0; player.vy = Math.min(0, player.vy) - P.gravity * dt;
    player.y += player.vy * dt;
    if (settle) settlePlayer(player, course, timeSeconds);
    return;
  }
  for (const key of ['diveCooldown', 'diveTime', 'hitCooldown', 'bounceCooldown', 'bumpTime', 'ghostTime', 'springControl']) player[key] = Math.max(0, (player[key] || 0) - dt);
  if (player.grounded && player.supportId) {
    const platform = platformById(course, player.supportId);
    if (platform?.type === 'moving' || platform?.type === 'float') {
      const before = platformPose(platform, Math.max(0, timeSeconds - dt), course.collapsed, course), after = platformPose(platform, timeSeconds, course.collapsed, course);
      player.x += after.x - before.x; player.y += after.y - before.y; player.z += after.z - before.z;
    }
    if (platform?.type === 'rotating' || platform?.type === 'crown-bridge') {
      const angle = platformTurn(platform, timeSeconds, dt);
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const dx = player.x - platform.x, dz = player.z - platform.z;
      player.x = platform.x + dx * cos + dz * sin;
      player.z = platform.z - dx * sin + dz * cos;
    }
  }
  let floor = supportAt(course, player.x, player.z, timeSeconds, player.y + 0.08);
  if (triggerFakeTile(player, floor, course, timeSeconds)) floor = null;
  player.grounded = !!floor && Math.abs(player.y - floor.y) < P.groundSnap && player.vy === 0;
  if (player.grounded) player.supportId = floor.id;
  player.coyoteTime = player.grounded ? P.coyoteTime : Math.max(0, (player.coyoteTime || 0) - dt);
  player.jumpBuffer = jump ? P.jumpBuffer : Math.max(0, (player.jumpBuffer || 0) - dt);
  const ice = player.grounded && (floor.type === 'ice' || floor.ice || P.iceEverywhere);
  const sliding=course.sliding && (ice || !player.grounded);
  player.surface = player.grounded ? ({ ice: 1, conveyor: 2, rotating: 3, trampoline: 4, boost: 5, mud: 6 }[floor.type] || (ice ? 1 : 0)) : 0;
  const mud = player.grounded && floor.type === 'mud';
  const runSpeed = mud ? P.runSpeed * P.mudSpeed : P.runSpeed, jumpSpeed = mud ? P.jumpSpeed * P.mudJump : P.jumpSpeed;
  const acceleration = player.grounded ? P.groundAcceleration : player.springControl > 0 ? P.springAcceleration : P.airAcceleration;
  const smoothing = 1 - Math.exp(-acceleration * dt);
  if (ice || sliding) {
    // 진행 관성을 유지한 채 힘을 더하므로 코너에서 실제로 옆으로 미끄러집니다.
    const drag = Math.exp(-(sliding ? .12 : P.iceDrag) * dt);
    player.vx = player.vx * drag + ix * P.iceForce * dt;
    player.vz = player.vz * drag + iz * P.iceForce * dt;
    if(sliding && ice && floor.rise) {
      const force=-P.gravity*floor.rise/Math.hypot(floor.run,floor.rise);
      player.vx+=Math.sin(floor.rotation)*force*dt; player.vz+=Math.cos(floor.rotation)*force*dt;
    }
    const speed = Math.hypot(player.vx, player.vz);
    const maxSpeed=sliding?24:P.iceMaxSpeed;
    if (speed > maxSpeed) { player.vx *= maxSpeed / speed; player.vz *= maxSpeed / speed; }
  } else {
    player.vx += (ix * runSpeed - player.vx) * smoothing;
    player.vz += (iz * runSpeed - player.vz) * smoothing;
  }
  const openDisc = disc?.hole && timeSeconds >= disc.hole.sinkAt;
  if (openDisc) {
    // 착지하면 공중 시간을 줄이고, 장애물에 맞아 튕긴 동안은 더하지 않습니다.
    const change = player.grounded ? -dt : player.hitCooldown > 0 ? 0 : dt;
    player.discAirTime = clamp((player.discAirTime || 0) + change, 0, 2);
  }
  if(player.grounded && floor.type==='rotating' && floor.fling) {
    player.vx+=(player.x-floor.x)*floor.fling*dt; player.vz+=(player.z-floor.z)*floor.fling*dt;
  } else if (!player.grounded && openDisc) {
    // 한 번의 회피 점프는 그대로 두고, 연달아 뛰면 지상 힘의 25%에서 65%까지 밀어냅니다.
    const airFactor = .25 + .4 * Math.max(0, player.discAirTime - 1);
    const push = discFling(disc, timeSeconds) * airFactor * dt;
    player.vx += (player.x - disc.x) * push; player.vz += (player.z - disc.z) * push;
  }
  if (magnitude > 0.1) player.yaw = Math.atan2(ix, iz);
  if (player.grounded && floor.type === 'boost' && player.bounceCooldown <= 0) boost(player, floor, P);
  else if (player.jumpBuffer > 0 && player.coyoteTime > 0) {
    player.vy = jumpSpeed; player.grounded = false; player.coyoteTime = 0; player.jumpBuffer = 0; player.jumpCount++;
  }
  if (dive && player.diveCooldown <= 0) {
    const direction = magnitude > 0.1 ? Math.atan2(ix, iz) : player.yaw;
    player.vx = Math.sin(direction) * P.diveSpeed; player.vz = Math.cos(direction) * P.diveSpeed;
    player.vy = player.grounded ? P.diveLift : Math.min(player.vy, P.diveAirLift);
    player.grounded = false; player.diveCooldown = P.diveCooldown;
    player.diveTime=.45; player.diveHits=new Set();
    player.coyoteTime = 0; player.jumpBuffer = 0;
  }
  let driftX = 0; let driftZ = 0;
  if (player.grounded && floor.type === 'conveyor') {
    const belt = conveyorVelocity(floor, timeSeconds, course.collapsed); driftX = belt.x; driftZ = belt.z;
  }
  if(player.grounded && floor.type==='seesaw') {
    driftX=-Math.cos(floor.rotation)*floor.rise/floor.run*12;
    driftZ=Math.sin(floor.rotation)*floor.rise/floor.run*12;
  }
  const sheltered = course.rule === 'survival' && timeSeconds < P.survivalGrace;
  if (!sheltered && player.grounded && floor.type === 'log-raft') {
    const wave = logWavePose(course.logWave, timeSeconds);
    const tilt = logWaveTilt(floor, wave);
    if (tilt) {
      player.vx += wave.dx * tilt * LOG_WAVE_PUSH * dt;
      player.vz += wave.dz * tilt * LOG_WAVE_PUSH * dt;
    }
  }
  for (const obstacle of course.obstacles) {
    if (sheltered) break;
    if (obstacle.type === 'sprinkler') {
      pushBySprinkler(player, obstacle, course, timeSeconds, dt, P);
      continue;
    }
    if (obstacle.type === 'vortex') {
      // 소용돌이는 가운데로 끌어당기며 함께 돌립니다. 바깥으로 달리면 빠져나올 수 있습니다.
      const dx = obstacle.x - player.x, dz = obstacle.z - player.z, distance = Math.hypot(dx, dz), radius = obstacle.w / 2;
      if (distance > .05 && distance < radius && player.y < (obstacle.y || 0) + obstacle.h) {
        const pull = obstacle.force * (.55 + .45 * (1 - distance / radius)), swirl = obstacle.swirl ?? obstacle.force * .4;
        player.vx += (dx / distance * pull - dz / distance * swirl) * dt;
        player.vz += (dz / distance * pull + dx / distance * swirl) * dt;
      }
      continue;
    }
    if (obstacle.type !== 'fan') continue;
    if (player.y >= obstacle.h) continue;
    const force = fanGust(obstacle, timeSeconds).sign * obstacle.force * (0.7 + 0.3 * Math.sign(obstacle.speed) * Math.sin(timeSeconds * obstacle.speed + obstacle.phase));
    if (obstacle.orbitRadius) {
      const pose = obstaclePose(obstacle, timeSeconds), dx = player.x - pose.x, dz = player.z - pose.z;
      const sin = Math.sin(pose.rotation), cos = Math.cos(pose.rotation);
      const side = dx * cos - dz * sin, forward = dx * sin + dz * cos;
      if (Math.abs(side) < obstacle.w / 2 && forward > 0 && forward < obstacle.d) {
        player.vx += sin * force * dt; player.vz += cos * force * dt;
      }
    } else if (Math.abs(player.x - obstacle.x) < obstacle.w / 2 && Math.abs(player.z - obstacle.z) < obstacle.d / 2) {
      if (obstacle.axis === 'x') player.vx += force * dt;
      else player.vz += force * dt;
    }
  }
  const previousY = player.y;
  const wasAirborne = !player.grounded;
  player.x += (player.vx + driftX) * dt; player.z += (player.vz + driftZ) * dt;
  player.vy -= P.gravity * dt; player.y += player.vy * dt;

  // 위에서 내려오는 착지만 인정하므로 계단은 점프해서 올라야 합니다.
  let landing = supportAt(course, player.x, player.z, timeSeconds, previousY + 0.1);
  if (triggerFakeTile(player, landing, course, timeSeconds)) landing = null;
  if(!wasAirborne && landing && landing.id===floor?.id && (sliding || floor.type==='seesaw')) player.y=Math.min(player.y,landing.y);
  player.grounded = false;
  if (landing && player.vy <= 0 && player.y <= landing.y && previousY >= landing.y - 0.1) {
    player.y = landing.y; player.vy = 0; player.grounded = true; player.touched = true; player.supportId = landing.id;
    if (wasAirborne) player.landCount++;
    if (landing.type === 'trampoline' && player.bounceCooldown <= 0) {
      player.vy = landing.force || 17;
      player.vx += landing.pushX || 0; player.vz += landing.pushZ || 0;
      player.bounceCooldown = .75;
      spring(player, landing, 2, P);
    } else if (landing.type === 'boost' && player.bounceCooldown <= 0) boost(player, landing, P);
    else if (player.jumpBuffer > 0) {
      player.vy = P.jumpSpeed; player.grounded = false; player.coyoteTime = 0; player.jumpBuffer = 0; player.jumpCount++;
    }
  }

  resolveCourseContacts(player, course, timeSeconds);
  if (settle) settlePlayer(player, course, timeSeconds);
}

function pushBySprinkler(player, sprinkler, course, time, dt, P) {
  if (player.y >= sprinkler.y + sprinkler.h || player.y + P.bodyHeight <= sprinkler.y) return;
  const dx = player.x - sprinkler.x, dz = player.z - sprinkler.z;
  if (dx * dx + dz * dz > (sprinkler.w + P.bodyRadius) ** 2) return;
  const { rotation } = obstaclePose(sprinkler, time);
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  const along = dx * cos - dz * sin, side = dx * sin + dz * cos;
  if (along < .4 || Math.abs(side) > sprinkler.d / 2 + P.bodyRadius || along > sprinklerReach(sprinkler, rotation)) return;
  const sign = Math.sign(sprinkler.speed), tx = -sin * sign, tz = -cos * sign;
  // 밀리는 쪽에 바닥 여유가 줄어들면 물의 힘과 띄움을 줄입니다.
  const safe = distance => supportAt(course, player.x + tx * distance, player.z + tz * distance, time, player.y + .12);
  const strength = safe(1.45) ? 1 : safe(.7) ? .25 : 0;
  player.vx += tx * sprinkler.force * strength * dt;
  player.vz += tz * sprinkler.force * strength * dt;
  if (strength === 1 && player.grounded) {
    player.vy = .95; player.grounded = false; player.coyoteTime = 0;
  }
}

// 벽·장애물에서 밀어낸 적이 있으면 true를 돌려줍니다.
function resolveCourseContacts(player, course, timeSeconds, hazards = true) {
  if (player.dropping) return false;
  const P = physicsOf(course);
  let moved = false;
  // 높은 발판의 옆면 충돌도 처리해 계단 내부로 뚫고 들어가지 않게 합니다.
  for (const platform of course.platforms) {
    const p = platformPose(platform, timeSeconds, course.collapsed, course);
    if (p.shape === 'ring' || p.innerRadius || p.rise || p.y <= player.y + P.stepTolerance || p.y - P.platformThickness >= player.y + P.bodyHeight || !platformActive(p, timeSeconds, course.collapsed, course.seed)) continue;
    if (resolveBox(player, p.x, p.z, p.w, p.d, p.rotation || 0, p.type === 'rotating', P.bodyRadius)) moved = true;
  }
  if (course.rule === 'survival' && timeSeconds < P.survivalGrace) return moved;
  for (const obstacle of course.obstacles) {
    if (obstacle.type === 'fan' || obstacle.type === 'vortex' || obstacle.type === 'sprinkler') continue;
    const pose = obstaclePose(obstacle, timeSeconds, course);
    if (!pose.active || player.y >= pose.y + obstacle.h || player.y + P.bodyHeight <= pose.y) continue;
    if (obstacle.type === 'turn-door') {
      const cos = Math.cos(pose.rotation), sin = Math.sin(pose.rotation);
      const arm = (player.x - pose.x) * cos - (player.z - pose.z) * sin;
      const beforeX = player.x, beforeZ = player.z;
      const footing = !!pose.speed && supportAt(course, beforeX, beforeZ, timeSeconds, player.y + .12);
      const hit = resolveBox(player, pose.x + obstacle.offset * cos, pose.z - obstacle.offset * sin,
        obstacle.w, obstacle.d, pose.rotation, false, P.bodyRadius, !!pose.speed);
      // 도는 날개가 바닥 밖으로 쓸어내려 하면 밀지 않고 날개가 지나가게 둡니다.
      if (hit && footing && !supportAt(course, player.x, player.z, timeSeconds, player.y + .12)) {
        player.x = beforeX; player.z = beforeZ;
        continue;
      }
      if (hit) {
        moved = true;
        if (hazards && pose.speed) {
          const push = Math.min(4, -pose.speed * arm * (sin * hit.x + cos * hit.z));
          const extra = Math.max(0, push - (player.vx * hit.x + player.vz * hit.z));
          player.vx += hit.x * extra; player.vz += hit.z * extra;
          // 밀려가는 앞쪽에 바닥이 없으면 관성으로 미끄러져 떨어지지 않게 멈춥니다.
          if (!supportAt(course, player.x + player.vx * .25, player.z + player.vz * .25, timeSeconds, player.y + .12)) { player.vx = 0; player.vz = 0; }
        }
      }
      continue;
    }
    const incomingX = player.vx, incomingZ = player.vz;
    const hit = resolveBox(player, pose.x, pose.z, obstacle.w, obstacle.d, pose.rotation, ROUND_HAZARDS.has(obstacle.type), P.bodyRadius);
    if (hit) moved = true;
    if (hazards && hit && obstacle.type === 'cushion' && player.hitCooldown <= 0) {
      const closing = Math.max(0, -incomingX * hit.x - incomingZ * hit.z);
      const rebound = Math.min(P.cushionMax, P.cushionBase + closing * P.cushionGain);
      player.vx += hit.x * rebound; player.vz += hit.z * rebound;
      const speed = Math.hypot(player.vx, player.vz);
      if (speed > P.cushionMaxSpeed) { player.vx *= P.cushionMaxSpeed / speed; player.vz *= P.cushionMaxSpeed / speed; }
      player.vy = Math.min(9, 5 + closing * .2); player.hitCooldown = .55;
      spring(player, obstacle, 1, P);
      continue;
    }
    // 펀치 벽은 튀어나오는 순간에만 세게 날리고, 들어가 있을 때는 평범한 벽입니다.
    const punching = obstacle.type === 'puncher' && pose.extension > .3;
    if (hazards && hit && !['wall','gate','maze-wall'].includes(obstacle.type) && (obstacle.type !== 'puncher' || punching) && player.hitCooldown <= 0) {
      const knockback = punching ? obstacle.force || P.punchKnockback : obstacle.type === 'bumper' ? P.bumperKnockback : P.hazardKnockback;
      player.vx += hit.x * knockback;
      player.vz += hit.z * knockback;
      // 구멍 위에서 회전봉과 범퍼가 번갈아 맞으며 공중에 계속 떠 있는 일을 막습니다.
      if (!overHole(course.platforms[0], player, timeSeconds)) player.vy = Math.max(player.vy, punching ? 6 : 4.5);
      player.grounded = false; player.hitCooldown = 0.3;
      player.coyoteTime = 0;
      // 펀치에 맞으면 쿠션처럼 공중 조작을 줄여 실제로 멀리 날아갑니다.
      if (punching) spring(player, obstacle, 1, P);
    }
  }
  return moved;
}

function settlePlayer(player, course, timeSeconds) {
  const P = physicsOf(course);
  let floor = supportAt(course, player.x, player.z, timeSeconds, player.y + .12);
  if (triggerFakeTile(player, floor, course, timeSeconds)) floor = null;
  if (player.grounded && !floor) player.grounded = false;
  // 착지와 동시에 예약 점프로 떠오른 경우도 발판을 밟은 것으로 봅니다.
  const footing = player.grounded || player.touched;
  if (footing && floor?.type === 'collapse' && (course.rule !== 'survival' || timeSeconds >= P.survivalGrace)) {
    course.collapsed ||= {};
    const previous = course.collapsed[floor.id];
    if (previous === undefined || (floor.recover > 0 && timeSeconds >= previous + floor.delay + floor.recover)) course.collapsed[floor.id] = timeSeconds;
  }
  if (course.rule !== 'survival') {
    const next = course.checkpoints[player.checkpoint + 1];
    if (footing && next && Math.hypot(player.x-next.x,player.z-next.z) <= (next.radius || 5) && Math.abs(player.y-next.y)<.6) player.checkpoint++;
    const target = course.checkpoints[player.checkpoint + 1] || course.finish;
    // 첫 깃발 전에는 모두 같은 출발점에서 잰 진행도로 실시간 순위를 비교합니다.
    const previous = course.checkpoints[player.checkpoint] || course.path?.[0] || { x:player.spawnX, z:player.spawnZ };
    if (target) {
      const length = Math.max(1, Math.hypot(target.x-previous.x,target.z-previous.z));
      const along = ((player.x-previous.x)*(target.x-previous.x)+(player.z-previous.z)*(target.z-previous.z))/(length*length);
      player.progress = (player.checkpoint+1+clamp(along,0,.99))/(course.checkpoints.length+1);
    }
    const f = course.finish;
    if (f && footing && player.checkpoint === course.checkpoints.length-1 && Math.hypot(player.x-f.x,player.z-f.z)<=f.radius && Math.abs(player.y-f.y)<.6) {
      player.finished = true; player.finishTime = timeSeconds; player.progress = 1; player.vx = 0; player.vz = 0;
    }
  }
  const bounds=course.bounds || {x:70,minZ:-30,maxZ:course.length+30};
  // 정상에서 추락한 주자가 바로 아래의 초반 구간에 갇히기 전에 마지막 깃발로 보냅니다.
  const lastFlag = course.crownBridge && course.checkpoints.at(-1);
  const summitFall = lastFlag && player.checkpoint === lastFlag.index;
  const floorY = course.rule==='survival' ? Math.max(course.floorY ?? P.survivalFloor, floodLevel(course, timeSeconds)) :
    summitFall ? course.crownBridge.fallY : course.floorY ?? P.raceFloor;
  if (player.y < floorY || Math.abs(player.x)>bounds.x || player.z<bounds.minZ || player.z>bounds.maxZ) {
    if (course.rule === 'survival') { player.eliminated=true; player.eliminatedAt=timeSeconds; player.vx=0; player.vz=0; return; }
    const point = course.checkpoints[player.checkpoint] || { x: player.spawnX, y: course.spawnY || 0, z: player.spawnZ };
    player.x = point.x; player.y = point.y + .15; player.z = point.z;
    player.vx = 0; player.vy = 0; player.vz = 0; player.grounded = false; player.supportId = null;
    player.surface = 0; player.springControl = 0; player.diveTime=0;
    player.fallCount++; player.hitCooldown = P.respawnHitCooldown; player.ghostTime = P.respawnGhost;
    player.coyoteTime = 0; player.jumpBuffer = 0;
  }
}

const BALL_DRAG = 1.25, BALL_FAST_DRAG = .6, BALL_MAX_SPEED = 32, BALL_STOP_SPEED = .08;
const BALL_REBOUND = .9, BALL_MIN_REBOUND = 6, BALL_DIVE_IMPULSE = 30, BALL_RUN_FORCE = 2.4;
const BALL_HIT_SPEED = 5, BALL_HIT_IMPULSE = 14, BALL_HIT_LIFT = 8;
const BALL_FALL_DELAY = 1.5, BALL_STUCK_TIME = 12, BALL_STUCK_DISTANCE = 2, BALL_STUCK_WARNING = 1;
const BALL_EDGE_GAP = 3, BALL_OBSTACLE_GAP = 1;
const ballStateEntries = Object.entries(BALL_STATE_KEYS);

export function jellyBallState(course) {
  const { x, z, vx, vz, returnAt } = BALL_STATE_KEYS;
  const state = course.collapsed, { home } = course.ball;
  return { x: state[x] ?? home.x, z: state[z] ?? home.z, vx: state[vx] ?? 0, vz: state[vz] ?? 0, returnAt: state[returnAt] ?? -1 };
}

export function ballInYard({ yard }, x, z) {
  return Math.abs(x - yard.x) <= yard.w / 2 && Math.abs(z - yard.z) <= yard.d / 2;
}

function ballNearTrap(ball, course, time) {
  const { yard, radius } = course.ball;
  const edgeX = yard.w / 2 - Math.abs(ball.x - yard.x);
  const edgeZ = yard.d / 2 - Math.abs(ball.z - yard.z);
  if (Math.min(edgeX, edgeZ) - radius <= BALL_EDGE_GAP) return true;
  return course.obstacles.some(obstacle => {
    if (obstacle.type !== 'cushion' && obstacle.type !== 'bumper') return false;
    const pose = obstaclePose(obstacle, time, course);
    if (pose.y >= radius * 2 || pose.y + obstacle.h <= 0) return false;
    return Math.hypot(ball.x - pose.x, ball.z - pose.z) - obstacle.w / 2 - radius <= BALL_OBSTACLE_GAP;
  });
}

function ballPlayerContact(ball, player, radius, P) {
  if (player.finished || player.eliminated || player.ghostTime > 0) return null;
  // 젤리공 위나 아래를 지나는 참가자에겐 닿는 높이의 단면만 적용합니다.
  const height = Math.max(player.y - radius, radius - player.y - P.bodyHeight, 0);
  if (height >= radius) return null;
  const reach = Math.sqrt(radius * radius - height * height) + P.bodyRadius;
  const dx = player.x - ball.x, dz = player.z - ball.z, distance = Math.hypot(dx, dz);
  if (distance >= reach) return null;
  return { nx: distance ? dx / distance : 1, nz: distance ? dz / distance : 0, overlap: reach - distance };
}

function stepJellyBall(players, course, time, dt, P) {
  const device = course.ball, { home, radius } = device;
  // 서브스텝 정밀도와 끼임 판정은 서버에만 둡니다.
  const ball = course._ballSimulation ??= { ...jellyBallState(course), stillSince: time };
  ball.anchorX ??= ball.x;
  ball.anchorZ ??= ball.z;
  if (ball.returnAt >= 0) {
    if (time >= ball.returnAt) Object.assign(ball, {
      ...home, vx: 0, vz: 0, returnAt: -1, anchorX: home.x, anchorZ: home.z, stillSince: time,
    });
  } else {
    const drag = Math.exp(-(Math.hypot(ball.vx, ball.vz) >= BALL_HIT_SPEED ? BALL_FAST_DRAG : BALL_DRAG) * dt);
    ball.vx *= drag; ball.vz *= drag;
    ball.x += ball.vx * dt; ball.z += ball.vz * dt;
    if (ballInYard(device, ball.x, ball.z)) {
      for (const obstacle of course.obstacles) {
        if (obstacle.type !== 'cushion' && obstacle.type !== 'bumper') continue;
        const pose = obstaclePose(obstacle, time, course);
        if (pose.y >= radius * 2 || pose.y + obstacle.h <= 0) continue;
        const vx = ball.vx, vz = ball.vz;
        const hit = resolveBox(ball, pose.x, pose.z, obstacle.w, obstacle.d, pose.rotation, true, radius);
        if (!hit) continue;
        const before = obstacle.range ? obstaclePose(obstacle, time - dt, course) : pose;
        const obstacleSpeed = ((pose.x - before.x) * hit.x + (pose.z - before.z) * hit.z) / dt;
        const inward = obstacleSpeed - (vx * hit.x + vz * hit.z);
        if (inward > 0) {
          const rebound = obstacleSpeed + Math.max(BALL_MIN_REBOUND, inward * BALL_REBOUND);
          const correction = rebound - (ball.vx * hit.x + ball.vz * hit.z);
          ball.vx += hit.x * correction; ball.vz += hit.z * correction;
        }
      }
      const incomingSpeed = Math.hypot(ball.vx, ball.vz);
      let impulseX = 0, impulseZ = 0;
      for (const player of players) {
        const contact = ballPlayerContact(ball, player, radius, P);
        if (!contact) continue;
        const { nx, nz } = contact;
        const playerInward = -(player.vx * nx + player.vz * nz);
        const ballOutward = ball.vx * nx + ball.vz * nz;
        const closing = ballOutward + playerInward;
        const speed = Math.hypot(player.vx, player.vz);
        let pushX = 0, pushZ = 0;
        if (player.diveTime > 0 && speed > 0 && playerInward > speed * .5) {
          if (!player.diveHits.has(device)) {
            player.diveHits.add(device);
            pushX = player.vx / speed * BALL_DIVE_IMPULSE;
            pushZ = player.vz / speed * BALL_DIVE_IMPULSE;
          }
        } else if (player.diveTime <= 0 && closing > 0 && playerInward > 0) {
          const push = Math.min(closing, playerInward) * BALL_RUN_FORCE * dt;
          pushX = -nx * push; pushZ = -nz * push;
        }
        // 정수로 합산해 같은 접촉들의 배열 순서가 달라도 결과가 정확히 같습니다.
        impulseX += Math.round(pushX * 1e6); impulseZ += Math.round(pushZ * 1e6);
        if (incomingSpeed >= BALL_HIT_SPEED && closing >= BALL_HIT_SPEED && ballOutward > 0 && player.hitCooldown <= 0) {
          player.vx += ball.vx / incomingSpeed * BALL_HIT_IMPULSE; player.vz += ball.vz / incomingSpeed * BALL_HIT_IMPULSE;
          player.vy = Math.max(player.vy, BALL_HIT_LIFT); player.grounded = false; player.coyoteTime = 0;
          player.springControl = P.springControl;
          player.hitCooldown = .35; player.bumpTime = .3;
        }
      }
      ball.vx += impulseX / 1e6; ball.vz += impulseZ / 1e6;
      const speed = Math.hypot(ball.vx, ball.vz);
      if (speed > BALL_MAX_SPEED) {
        ball.vx *= BALL_MAX_SPEED / speed; ball.vz *= BALL_MAX_SPEED / speed;
      } else if (speed < BALL_STOP_SPEED) ball.vx = ball.vz = 0;
    }
    if (!ballInYard(device, ball.x, ball.z)) ball.returnAt = time + BALL_FALL_DELAY;
    else if (Math.hypot(ball.x - home.x, ball.z - home.z) < BALL_STUCK_DISTANCE ||
             Math.hypot(ball.x - ball.anchorX, ball.z - ball.anchorZ) >= BALL_STUCK_DISTANCE) {
      ball.anchorX = ball.x; ball.anchorZ = ball.z; ball.stillSince = time;
    } else if (time - ball.stillSince >= BALL_STUCK_TIME && ballNearTrap(ball, course, time)) {
      ball.returnAt = time + BALL_STUCK_WARNING;
    }
    if (ball.returnAt >= 0) ball.vx = ball.vz = 0;
  }
  for (const [field, key] of ballStateEntries) {
    const rounded = Math.round(ball[field] * 100);
    course.collapsed[key] = rounded === 0 ? 0 : rounded / 100;
  }
  return ballInYard(device, ball.x, ball.z) ? ball : null;
}

// 모든 참가자를 먼저 이동시킨 뒤 같은 시점에서 몸통 충돌과 완주를 판정합니다.
export function stepPlayers(players, inputs, course, timeSeconds, delta) {
  const P = physicsOf(course);
  const dt = clamp(Number(delta) || 1 / 30, 0.001, P.maxDelta);
  const steps = Math.ceil(dt / P.substep);
  for (let step = 0; step < steps; step++) {
    const time = timeSeconds - dt + (step + 1) * dt / steps;
    for(const board of course.platforms) if(board.type==='seesaw') {
      const passengers=players.filter(p=>p.grounded && p.supportId===board.id && !p.finished && !p.eliminated);
      const localX=p=>(p.x-board.x)*Math.cos(board.rotation)-(p.z-board.z)*Math.sin(board.rotation);
      const torque=passengers.reduce((sum,p)=>sum+localX(p),0);
      const before=course.collapsed[board.id]||0,step=dt/steps;
      const next=passengers.length?before+(Math.abs(torque)<.05?0:clamp(-torque/board.w*.8,-.45,.45))*step:before+clamp(-before,-.15*step,.15*step);
      // 0.001 단위로 맞춰 값이 그대로면 상태 패킷에 다시 싣지 않고, 빈 시소는 정확히 수평에서 멈춥니다.
      const after=Math.round(clamp(next,-.35,.35)*1000)/1000;
      // 시소 기울기도 기존 발판 상태 패킷으로 보내 물리와 화면을 일치시킵니다.
      course.collapsed[board.id]=after;
      for(const p of passengers) p.y+=localX(p)*(Math.tan(after)-Math.tan(before));
    }
    // 생존전 시작 보호 시간에는 몸이 겹치지 않게만 하고 밀쳐내는 충격은 주지 않습니다.
    const sheltered = course.rule === 'survival' && time < P.survivalGrace;
    players.forEach((p, i) => stepPlayer(p, inputs[i], course, time, dt / steps, false));
    const ball = course.ball && stepJellyBall(players, course, time, dt / steps, P);
    // ponytail: 최대 30명이므로 쌍 비교로 충분. 인원 제한을 크게 늘리면 공간 분할한다.
    for (let pass = 0; pass < P.collisionPasses; pass++) {
      let overlapped = false;
      for (let i = 0; i < players.length; i++) {
        const a = players[i];
        if (a.finished || a.eliminated || a.dropping || a.ghostTime > 0 || a.y < -2) continue;
        for (let j = i + 1; j < players.length; j++) {
          const b = players[j];
          if (b.finished || b.eliminated || b.dropping || b.ghostTime > 0 || b.y < -2 || Math.abs(a.y - b.y) >= P.bodyHeight) continue;
          const dx = b.x - a.x, dz = b.z - a.z;
          const distance = Math.hypot(dx, dz), overlap = P.bodySpacing - distance;
          if (overlap <= 0) continue;
          overlapped = true;
          const angle = (i * 17 + j * 7) * 2.39996;
          const nx = distance > 0.0001 ? dx / distance : Math.cos(angle);
          const nz = distance > 0.0001 ? dz / distance : Math.sin(angle);
          if(!sheltered) for(const [attacker,target,sign] of [[a,b,1],[b,a,-1]]) {
            const speed=Math.hypot(attacker.vx,attacker.vz)||1,x=attacker.vx/speed,z=attacker.vz/speed;
            if(attacker.diveTime>0 && !attacker.diveHits.has(target) && (x*nx+z*nz)*sign>.5) {
              attacker.diveHits.add(target); attacker.hits++; target.vx+=x*P.diveKnockback; target.vz+=z*P.diveKnockback;
              target.vy=Math.max(target.vy,3); target.grounded=false; target.bumpTime=.3;
            }
          }
          a.x -= nx * overlap / 2; a.z -= nz * overlap / 2;
          b.x += nx * overlap / 2; b.z += nz * overlap / 2;
          const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
          if (closing > 0 && !sheltered) {
            const impulse = Math.min(P.maxPushImpulse, closing * P.pushFactor);
            a.vx -= nx * impulse; a.vz -= nz * impulse;
            b.vx += nx * impulse; b.vz += nz * impulse;
            if (closing > 2) { a.bumpTime = 0.22; b.bumpTime = 0.22; }
          }
        }
      }
      // 몸싸움으로 벽 안에 밀려 들어가지 않도록 환경 충돌을 다시 적용합니다.
      let moved = false;
      for (const p of players) if (!p.finished && !p.eliminated && resolveCourseContacts(p, course, time, false)) moved = true;
      if (ball) for (const p of players) {
        const contact = ballPlayerContact(ball, p, course.ball.radius, P);
        if (contact) {
          p.x += contact.nx * contact.overlap; p.z += contact.nz * contact.overlap;
          moved = true;
        }
      }
      // 몸도 벽도 아무도 밀어내지 않았다면 남은 반복도 같은 결과이므로 건너뜁니다.
      if (!overlapped && !moved) break;
    }
    for (const p of players) if (!p.finished && !p.eliminated) settlePlayer(p, course, time);
    stepButtons(players, course, time);
    if (course.rafts) stepRafts(players, course, time, dt / steps, P, sheltered);
  }
}

function stepRafts(players, course, time, dt, P, sheltered) {
  const motion = course._raftMotion ??= {};
  const water = floodLevel(course, Math.fround(time));
  for (const raft of course.rafts) {
    const before = course.collapsed[raft.id];
    const height = floatHeight(raft, time, course, before);
    const riders = players.filter(p => {
      if (p.eliminated || p.finished) return false;
      if (!p.grounded && p.supportId === raft.id) return true;
      if (p.grounded ? p.supportId !== raft.id : course.rafts.some(other => other.id === p.supportId)) return false;
      const snap = p.grounded ? P.groundSnap : P.stepTolerance;
      if (Math.abs(p.y - height) > snap) return false;
      return supportAt(course, p.x, p.z, time, p.y + snap)?.id === raft.id;
    });
    const state = motion[raft.id] ??= { depth: before, warningLeft: RAFT_WARNING };
    const excess = riders.length - raft.capacity;
    if (!sheltered && excess > 0) {
      const sinkingTime = Math.max(0, dt - state.warningLeft);
      state.warningLeft = Math.max(0, state.warningLeft - dt);
      const depthLimit = clamp(water + raft.clearance - raft.y, 0, RAFT_MAX_DEPTH);
      state.depth = Math.min(depthLimit, state.depth + Math.min(RAFT_MAX_SPEED, excess * RAFT_SINK) * sinkingTime);
    } else {
      state.warningLeft = RAFT_WARNING;
      state.depth = Math.max(0, state.depth - RAFT_RISE * dt);
    }
    const after = Math.fround(Math.round(state.depth * 100) / 100);
    course.collapsed[raft.id] = after;
    let count = riders.length;
    const heightChange = floatHeight(raft, time, course, after) - height;
    if (heightChange) for (const p of riders) {
      if (!p.grounded) continue;
      p.y += heightChange;
      if (p.y < floodLevel(course, time)) {
        settlePlayer(p, course, time);
        if (p.eliminated) count--;
      }
    }
    course.collapsed[raft.loadKey] = count;
  }
}

function stepButtons(players, course, time) {
  for (const button of course.platforms) {
    const door = button.type === 'door-switch' ? course.door : null;
    if (!door && button.type !== 'button') continue;
    // 착지와 같은 순간 예약 점프로 뜬 사람(touched)도 밟은 것으로 봅니다.
    const occupied = players.some(p => (p.grounded || p.touched) && p.supportId === button.id && !p.finished && !p.eliminated
      && supportAt(course, p.x, p.z, time, p.y + .12)?.id === button.id);
    const occupancy = course._buttonOccupied ??= {};
    const pressed = occupied && !occupancy[button.id];
    occupancy[button.id] = occupied;
    if (!pressed) continue;
    const { cooldown } = door ? turnDoorState(door, time, course.collapsed) : beltReversal(button, time, course.collapsed);
    if (cooldown > 0) continue;
    course.collapsed[button.id] = door ? Math.fround(time) : time;
    if (door) course.collapsed[door.pivotId] = (course.collapsed[door.pivotId] ?? 0) + 1;
  }
}

function resolveBox(player, x, z, w, d, rotation, circular, radius = PHYSICS.bodyRadius, pushAlongFace = false) {
  const cos = rotation ? Math.cos(rotation) : 1; const sin = rotation ? Math.sin(rotation) : 0;
  const dx = player.x - x; const dz = player.z - z;
  const lx = dx * cos - dz * sin; const lz = dx * sin + dz * cos;
  let nx; let nz; let penetration;
  if (circular) {
    const distance = Math.hypot(dx, dz);
    penetration = w / 2 + radius - distance;
    if (penetration <= 0) return null;
    nx = distance > 0.001 ? dx / distance : 1; nz = distance > 0.001 ? dz / distance : 0;
  } else {
    const overlapX = w / 2 + radius - Math.abs(lx); const overlapZ = d / 2 + radius - Math.abs(lz);
    if (overlapX <= 0 || overlapZ <= 0) return null;
    if (!pushAlongFace && overlapX < overlapZ) { nx = Math.sign(lx) || 1; nz = 0; penetration = overlapX; }
    else { nx = 0; nz = Math.sign(lz) || -1; penetration = overlapZ; }
    const worldX = nx * cos + nz * sin; nz = -nx * sin + nz * cos; nx = worldX;
  }
  player.x += nx * penetration; player.z += nz * penetration;
  const inward = player.vx * nx + player.vz * nz;
  if (inward < 0) { player.vx -= inward * nx; player.vz -= inward * nz; }
  return { x: nx, z: nz };
}
