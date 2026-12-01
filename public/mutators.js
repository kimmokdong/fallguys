// 돌발 규칙: 방장이 켜면 라운드마다 하나를 뽑아 그 판의 물리 값만 바꿉니다. 모든 참가자에게 똑같이 적용됩니다.
import { PHYSICS } from './world.js';

export const MUTATORS = [
  { id: 'lowgrav', name: '저중력', icon: '🌙', tip: '점프가 높고 멀리 가요. 공중에서 방향키를 놓으면 덜 날아가요.', physics: { gravity: 15 } },
  { id: 'ice', name: '꽁꽁 빙판', icon: '🧊', tip: '모든 바닥이 미끄러워요. 미리 방향을 틀어요.', physics: { iceEverywhere: true } },
  { id: 'turbo', name: '터보', icon: '⚡', tip: '모두 1.3배 빠르게 달려요.', physics: { runSpeed: 13, iceForce: 10.4, iceMaxSpeed: 15 } },
  { id: 'giant', name: '거대 젤리', icon: '🐘', tip: '몸이 커져서 길이 좁아요. 몸싸움도 세져요.', physics: { bodyRadius: .8, bodySpacing: 1.9, maxPushImpulse: 12, diveKnockback: 20 }, scale: 1.45 },
];

// 자동 주행 검증에서 완주하지 못한 조합입니다. tests/mutators.test.js가 이 표를 지킵니다.
export const MUTATOR_EXCLUDED = {
  // 가속과 점프 간격을 정밀하게 맞춘 맵은 돌발 규칙을 걸지 않습니다.
  'snow-jumps': ['lowgrav', 'ice', 'turbo', 'giant'],
  // 원심력 원판·돌풍·탄성 기믹 위의 빙판은 버틸 수 없어 뺍니다.
  'spin-city': ['ice'], 'wind-valley': ['ice'], 'pinball-park': ['ice'], 'chaos-crown': ['ice'],
};

const physicsCache = new Map();
export function mutatorPhysics(id) {
  const mutator = MUTATORS.find(item => item.id === id);
  if (!mutator) return null;
  if (!physicsCache.has(id)) physicsCache.set(id, Object.freeze({ ...PHYSICS, ...mutator.physics }));
  return physicsCache.get(id);
}

export const mutatorScale = id => MUTATORS.find(item => item.id === id)?.scale || 1;

export function allowedMutators(mapId) {
  const excluded = MUTATOR_EXCLUDED[mapId] || [];
  return MUTATORS.filter(item => !excluded.includes(item.id));
}

// 직전 판과 같은 규칙은 피합니다. 걸 수 있는 규칙이 없으면 null(평소 규칙)입니다.
export function pickMutator(mapId, previous = null, random = Math.random) {
  const allowed = allowedMutators(mapId), fresh = allowed.filter(item => item.id !== previous), pool = fresh.length ? fresh : allowed;
  return pool.length ? pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))].id : null;
}

// 룰렛 화면: 점점 느려지다가 뽑힌 규칙에서 멈춥니다. 같은 시각이면 모든 참가자가 같은 칸을 봅니다.
export function rouletteFrame(elapsedMs, chosenIndex, count, { duration = 2200, steps = 18 } = {}) {
  const progress = Math.max(0, Math.min(1, elapsedMs / duration));
  const step = Math.min(steps, Math.floor(Math.sqrt(progress) * steps));
  return { index: ((chosenIndex - (steps - step)) % count + count) % count, step, settled: progress >= 1 };
}
