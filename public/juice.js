// 타격감 연출에 쓰는 판단만 모았습니다. 화면·소리 전용이며 서버 판정에는 관여하지 않습니다.
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// 이전 상태와 새 상태를 비교해 연출할 사건을 고릅니다. 세기(power)는 0~1입니다.
export function playerEvents(previous, next) {
  if (!previous || !next) return [];
  if (next.eliminated) return previous.eliminated ? [] : [{ type: 'out', power: 1 }];
  if (next.finished) return previous.finished ? [] : [{ type: 'finish', power: 1 }];
  // 낙하 복귀는 위치가 순간 이동하므로 다른 사건과 섞지 않습니다.
  if (next.fallCount !== previous.fallCount) return [{ type: 'respawn', power: .4 }];
  const events = [], speed = Math.hypot(next.vx || 0, next.vz || 0);
  if (next.checkpoint > previous.checkpoint) events.push({ type: 'checkpoint', power: .6 });
  const spring = next.springCount != null && next.springCount !== (previous.springCount || 0);
  if (spring) events.push({ type: 'spring', power: clamp(speed / 20, .35, 1) });
  else if (next.bumpTime > (previous.bumpTime || 0) + .05 || next.hitCooldown > (previous.hitCooldown || 0) + .15) {
    events.push({ type: 'hit', power: clamp(speed / 18, .25, 1) });
  }
  if (next.diveCooldown > (previous.diveCooldown || 0) + .3) events.push({ type: 'dive', power: .5 });
  if ((next.landCount || 0) !== (previous.landCount || 0)) events.push({ type: 'land', power: clamp(-(previous.vy || 0) / 18, .15, 1) });
  if ((next.jumpCount || 0) !== (previous.jumpCount || 0)) events.push({ type: 'jump', power: .3 });
  return events;
}

// 평소 달리기(10)와 빙판(11.5)을 넘는 속도에서만 속도감 연출을 켭니다.
export const rushFactor = speed => clamp((speed - 12.5) / 10, 0, 1);

// 붙어 달릴 때 순위가 계속 뒤바뀌므로, 잠깐 유지된 순위만 알립니다.
export class RankTracker {
  constructor(hold = .5) { this.hold = hold; this.reset(); }
  reset() { this.shown = null; this.pending = null; this.since = 0; }
  update(rank, now) {
    if (rank == null) { this.reset(); return null; }
    if (this.shown == null) { this.shown = this.pending = rank; this.since = now; return null; }
    if (rank !== this.pending) { this.pending = rank; this.since = now; }
    if (this.pending === this.shown || now - this.since < this.hold) return null;
    const gained = this.shown - this.pending;
    this.shown = this.pending;
    return { gained, rank: this.shown, lead: this.shown === 1 && gained > 0 };
  }
}

// 연속 추월은 음이 한 단계씩 올라갑니다. 간격이 벌어지면 처음 음으로 돌아갑니다.
export class Streak {
  constructor(window = 4, max = 6) { this.window = window; this.max = max; this.count = 0; this.at = -Infinity; }
  hit(now) {
    this.count = now - this.at <= this.window ? Math.min(this.max, this.count + 1) : 0;
    this.at = now;
    return this.count;
  }
}

// 카메라 흔들림. 더 큰 충격만 덮어쓰고 빠르게 잦아듭니다.
export class Shake {
  constructor(max = .6, decay = 9) { this.max = max; this.decay = decay; this.amount = 0; }
  add(power) { this.amount = Math.max(this.amount, clamp(power, 0, 1) * this.max); }
  step(dt, t) {
    this.amount *= Math.exp(-this.decay * dt);
    if (this.amount < .004) { this.amount = 0; return { x: 0, y: 0 }; }
    return { x: Math.sin(t * 61) * this.amount, y: Math.sin(t * 73 + 1.3) * this.amount * .7 };
  }
}
