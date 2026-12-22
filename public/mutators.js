// 돌발 규칙: 방장이 켜면 라운드마다 하나를 뽑아 그 판의 물리나 화면에 적용합니다. 모든 참가자에게 똑같이 적용됩니다.
import { PHYSICS } from './world.js';

export const MUTATORS = [
  { id: 'lowgrav', name: '저중력', icon: '🌙', tip: '점프가 높고 멀리 가요. 공중에서 방향키를 놓으면 덜 날아가요.', physics: { gravity: 15 } },
  { id: 'ice', name: '꽁꽁 빙판', icon: '🧊', tip: '모든 바닥이 미끄러워요. 미리 방향을 틀어요.', physics: { iceEverywhere: true } },
  { id: 'turbo', name: '터보', icon: '⚡', tip: '모두 1.3배 빠르게 달려요.', physics: { runSpeed: 13, iceForce: 10.4, iceMaxSpeed: 15 } },
  { id: 'giant', name: '거대 젤리', icon: '🐘', tip: '몸이 커져서 길이 좁아요. 몸싸움도 세져요.', physics: { bodyRadius: .8, bodySpacing: 1.9, maxPushImpulse: 12, diveKnockback: 20 }, scale: 1.45 },
  { id: 'mini', name: '꼬마 젤리', icon: '🐭', tip: '몸이 작아지지만 친구와 부딪히면 더 멀리 밀려나요.', physics: { bodyRadius: PHYSICS.bodyRadius * .7, bodySpacing: PHYSICS.bodySpacing * .7, pushFactor: .9, maxPushImpulse: 14, diveKnockback: 22 }, scale: .7 },
  { id: 'slider', name: '슬라이딩 대장', icon: '💥', tip: '더 자주 빠르게 슬라이딩해서 친구를 멀리 밀 수 있어요.', physics: { diveSpeed: 24, diveKnockback: 32, diveCooldown: .6 } },
  { id: 'spring', name: '스프링 다리', icon: '🦘', tip: '점프하면 평소보다 더 높이 뛰어요.', physics: { jumpSpeed: PHYSICS.jumpSpeed * Math.sqrt(1.4) } },
  { id: 'rubber', name: '고무 젤리', icon: '🏀', tip: '그냥 달리다 친구와 닿아도 둘 다 통통 튕겨요.', physics: { pushFactor: 1.55, maxPushImpulse: 24 } },
  { id: 'fog', name: '안개', icon: '🌫️', tip: '안개가 짙어서 가까운 길만 보여요.', physics: {} },
];

// 자동 주행 검증에서 완주하지 못한 조합입니다. tests/mutators.test.js가 이 표를 지킵니다.
export const MUTATOR_EXCLUDED = {
  // 가속과 점프 간격을 정밀하게 맞춘 맵이라 기존 네 규칙은 제외합니다.
  'snow-jumps': ['lowgrav', 'ice', 'turbo', 'giant'],
  // 원심력 원판·돌풍·탄성·소용돌이가 빙판 관성과 겹치는 조합은 뺍니다.
  'spin-city': ['ice'], 'wind-valley': ['ice'], 'pinball-park': ['ice'], 'chaos-crown': ['ice'], 'choco-swamp': ['ice'],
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

// 탈락자 투표: 이번 판 규칙을 뺀 세 가지를 다음 판 후보로 냅니다.
export function ballotOptions(current = null, random = Math.random) {
  const pool = MUTATORS.map(item => item.id).filter(id => id !== current);
  return Array.from({ length: 3 }, () => pool.splice(Math.min(pool.length - 1, Math.floor(random() * pool.length)), 1)[0]);
}

// 표가 가장 많은 규칙을 고릅니다. 동점이면 그중에서 추첨하고, 표가 없으면 null입니다.
export function ballotWinner(options, votes, random = Math.random) {
  const counts = options.map(id => votes.filter(vote => vote === id).length), most = Math.max(...counts);
  const tied = most ? options.filter((_, i) => counts[i] === most) : [];
  return tied.length ? tied[Math.min(tied.length - 1, Math.floor(random() * tied.length))] : null;
}

// 룰렛 화면: 점점 느려지다가 뽑힌 규칙에서 멈춥니다. 같은 시각이면 모든 참가자가 같은 칸을 봅니다.
export function rouletteFrame(elapsedMs, chosenIndex, count, { duration = 2200, steps = 18 } = {}) {
  const progress = Math.max(0, Math.min(1, elapsedMs / duration));
  const step = Math.min(steps, Math.floor(Math.sqrt(progress) * steps));
  return { index: ((chosenIndex - (steps - step)) % count + count) % count, step, settled: progress >= 1 };
}
