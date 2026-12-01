import { GameMusic } from './music.js';

// 사용자 입력으로 오디오를 연 뒤 효과음과 배경음악에 같은 음량 설정을 적용합니다.
export class GameAudio {
  constructor(enabled = true, volume = .75) { this.enabled = enabled; this.volume = volume; this.lastHit = 0; }
  get ready() { return this.enabled && this.context?.state === 'running'; }
  setVolume(value) {
    this.volume = Math.max(0, Math.min(1, Number(value) || 0));
    if (this.master) this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.context.currentTime, .03);
    this.syncMusic();
  }
  setMusicPlaying(playing, preparing = false) {
    this.musicPlaying = playing;
    this.musicPreparing = preparing;
    this.syncMusic();
  }
  syncMusic() {
    const audible = this.ready && this.volume > 0 && !document.hidden;
    this.music?.setPlaying(Boolean(this.musicPlaying && audible), Boolean(this.musicPreparing && audible));
  }
  async unlock() {
    if (!this.enabled) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    try {
      if (!this.context || this.context.state === 'closed') {
        this.context = new Context();
        this.master = this.context.createGain(); this.master.connect(this.context.destination);
        this.music = new GameMusic(this.context, this.master);
        this.context.onstatechange = () => { this.syncMusic(); this.onChange?.(); };
      }
      if (this.context.state !== 'running') await this.context.resume();
      this.setVolume(this.volume); this.onChange?.();
      return this.ready;
    } catch { /* 소리를 지원하지 않아도 게임은 계속한다. */ }
  }
  setMusicRate(rate) { this.music?.setRate(rate); }
  // 충돌·착지에 얹는 짧은 잡음입니다. 한 번 만든 잡음을 걸러서 다시 씁니다.
  thump(start, duration, frequency, level) {
    const ctx = this.context;
    if (!ctx.createBuffer || !ctx.createBiquadFilter) return;
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * .4), ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = this.noise; filter.type = 'lowpass'; filter.frequency.setValueAtTime(frequency, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, frequency * .25), start + duration);
    gain.gain.setValueAtTime(level, start); gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    source.connect(filter); filter.connect(gain); gain.connect(this.master);
    source.start(start, Math.random() * .2, duration + .02);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
  }
  // pitch는 음높이 배율입니다. 연속 추월·체크포인트처럼 점점 올라가는 소리에 씁니다.
  play(kind, pitch = 1) {
    const ctx = this.context;
    if (!this.enabled || !ctx || ctx.state !== 'running' || document.hidden) return;
    if (kind === 'hit' && performance.now() - this.lastHit < 220) return;
    if (kind === 'hit') this.lastHit = performance.now();
    if (kind === 'skid' && performance.now() - (this.lastSkid || 0) < 260) return;
    if (kind === 'skid') this.lastSkid = performance.now();
    if (kind === 'belt' && performance.now() - (this.lastBelt || 0) < 1000) return;
    if (kind === 'belt') this.lastBelt = performance.now();
    const notes = {
      confirm: [[523, 659, .12, 'triangle'], [784, 784, .16, 'triangle']],
      out: [[330, 220, .18, 'triangle'], [196, 130, .24, 'triangle']],
      warning: [[660, 660, .08, 'triangle']],
      jump: [[240, 460, .12, 'triangle']], land: [[180, 90, .1, 'triangle']],
      hit: [[160, 50, .14, 'triangle']], dive: [[340, 100, .17, 'sine']],
      rebound: [[130, 620, .12, 'sine'], [620, 190, .24, 'sine']],
      spring: [[170, 850, .28, 'triangle']],
      skid: [[420, 270, .12, 'triangle']], belt: [[95, 145, .25, 'sawtooth']],
      checkpoint: [[440, 550, .1, 'sine'], [660, 740, .16, 'sine']],
      finish: [[392, 392, .13, 'triangle'], [494, 494, .13, 'triangle'], [587, 784, .3, 'triangle']],
      count: [[440, 440, .1, 'sine']], go: [[660, 880, .23, 'triangle']],
      punch: [[210, 42, .2, 'triangle']],
      overtake: [[523, 698, .07, 'triangle'], [784, 1047, .12, 'triangle']],
      lead: [[523, 523, .08, 'triangle'], [659, 659, .08, 'triangle'], [784, 784, .08, 'triangle'], [1047, 1319, .24, 'triangle']],
      tick: [[880, 880, .05, 'sine']], hurry: [[1175, 1175, .06, 'sine'], [1175, 1175, .06, 'sine']],
      alarm: [[740, 740, .09, 'triangle'], [988, 988, .14, 'triangle']],
    }[kind];
    if (!notes) return;
    let start = ctx.currentTime;
    if (kind === 'punch') this.thump(start, .22, 1400, .5);
    else if (kind === 'hit') this.thump(start, .12, 900, .26);
    else if (kind === 'land') this.thump(start, .08, 500, .12);
    else if (kind === 'out') this.thump(start, .3, 700, .3);
    const level = { skid: .035, belt: .07, tick: .13, hurry: .16 }[kind] ?? .22;
    for (const [low, high, duration, type] of notes) {
      const from = low * pitch, to = high * pitch;
      const oscillator = ctx.createOscillator(), gain = ctx.createGain();
      oscillator.type = type; oscillator.frequency.setValueAtTime(from, start);
      oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
      gain.gain.setValueAtTime(.0001, start); gain.gain.exponentialRampToValueAtTime(level, start + .008);
      gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
      oscillator.connect(gain); gain.connect(this.master);
      oscillator.start(start); oscillator.stop(start + duration + .02);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      start += duration;
    }
  }
}
