/**
 * 音频：完全由 WebAudio 实时合成，不依赖任何外部音频文件。
 * - 首次用户手势后解锁（浏览器自动播放策略）；
 * - 静音开关与音乐/音效音量独立保存；
 * - 不支持 WebAudio 的环境自动降级为静音，不抛异常。
 */
export type SfxName =
  | 'click' | 'collect' | 'plant' | 'shovel' | 'invalid' | 'explosion' | 'mower'
  | 'chomp' | 'freeze' | 'cannon' | 'cannonReady' | 'vase' | 'summon' | 'wake'
  | 'win' | 'lose' | 'wave' | 'huge' | 'armor' | 'steal' | 'ui' | 'hit';

export type MusicTheme = 'menu' | 'day' | 'night' | 'roof' | 'endless' | null;

export class AudioManager {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;
  private sfxVol = 0.7;
  private musicVol = 0.35;
  private theme: MusicTheme = null;
  private musicTimer: number | null = null;
  private step = 0;
  private supported = true;
  unlocked = false;
  private lastPlay: Record<string, number> = {};

  constructor() {
    if (typeof window === 'undefined') this.supported = false;
  }

  get isSupported(): boolean {
    return this.supported;
  }

  /** 便携设置：静音 / 音效音量 / 音乐音量（0-1） */
  configure(muted: boolean, sfx: number, music: number): void {
    this.muted = muted;
    this.sfxVol = Math.max(0, Math.min(1, sfx));
    this.musicVol = Math.max(0, Math.min(1, music));
    this.applyGains();
  }

  private applyGains(): void {
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      this.sfxGain?.gain.setTargetAtTime(this.muted ? 0 : this.sfxVol * 0.9, t, 0.02);
      this.musicGain?.gain.setTargetAtTime(this.muted ? 0 : this.musicVol * 0.5, t, 0.04);
    } catch { /* 忽略 */ }
  }

  /** 必须在用户手势回调中调用 */
  unlock(): void {
    if (!this.supported) return;
    try {
      if (!this.ctx) {
        const AC: typeof AudioContext | undefined =
          (window as any).AudioContext || (window as any).webkitAudioContext;
        if (!AC) { this.supported = false; return; }
        this.ctx = new AC();
        this.sfxGain = this.ctx.createGain();
        this.musicGain = this.ctx.createGain();
        this.sfxGain.connect(this.ctx.destination);
        this.musicGain.connect(this.ctx.destination);
        // 白噪声缓冲（爆炸/啃咬/割草机用）
        const len = Math.floor(this.ctx.sampleRate * 0.6);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
        this.applyGains();
      }
      if (this.ctx.state === 'suspended') {
        // resume() 返回 Promise：页面关闭/切换时可能以 InvalidStateError 拒绝，必须吞掉避免未处理拒绝
        const p = this.ctx.resume();
        if (p && typeof p.catch === 'function') void p.catch(() => { /* 忽略 */ });
      }
      this.unlocked = true;
    } catch {
      this.supported = false;
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, slideTo = 0, delay = 0): void {
    if (!this.ctx || !this.sfxGain) return;
    try {
      const ctx = this.ctx;
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slideTo > 0) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.02, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch { /* 忽略 */ }
  }

  private noise(dur: number, gain: number, filterFreq = 1200, q = 0.8): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuf) return;
    try {
      const ctx = this.ctx;
      const t0 = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterFreq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f);
      f.connect(g);
      g.connect(this.sfxGain);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    } catch { /* 忽略 */ }
  }

  /** 播放一个音效（同名音效 40ms 内合并，避免几十发豌豆同时爆音） */
  play(name: SfxName): void {
    if (!this.ctx || !this.unlocked) return;
    try {
      const now = this.ctx.currentTime;
      if (this.lastPlay[name] !== undefined && now - this.lastPlay[name] < 0.045) return;
      this.lastPlay[name] = now;
      switch (name) {
        case 'click': case 'ui': this.tone(660, 0.06, 'triangle', 0.16, 520); break;
        case 'collect': this.tone(880, 0.1, 'sine', 0.28, 1320); this.tone(1320, 0.09, 'sine', 0.14, 1760, 0.05); break;
        case 'plant': this.tone(220, 0.1, 'sine', 0.3, 330); this.noise(0.08, 0.12, 700); break;
        case 'hit': this.tone(660, 0.045, 'triangle', 0.13, 480); break;
        case 'shovel': this.noise(0.12, 0.25, 900); this.tone(220, 0.1, 'triangle', 0.2, 140); break;
        case 'invalid': this.tone(190, 0.12, 'square', 0.16, 130); break;
        case 'explosion': this.noise(0.45, 0.6, 500, 1.2); this.tone(90, 0.4, 'sine', 0.5, 40); break;
        case 'mower': this.noise(0.5, 0.4, 2400, 0.6); this.tone(160, 0.45, 'sawtooth', 0.18, 240); break;
        case 'chomp': this.noise(0.09, 0.28, 500); this.tone(140, 0.08, 'square', 0.12, 90); break;
        case 'freeze': this.tone(1400, 0.18, 'sine', 0.18, 2100); this.tone(2100, 0.14, 'sine', 0.1, 1500, 0.06); break;
        case 'cannon': this.noise(0.3, 0.5, 700, 1.2); this.tone(120, 0.35, 'sine', 0.5, 50); break;
        case 'cannonReady': this.tone(520, 0.12, 'triangle', 0.22, 780); this.tone(780, 0.12, 'triangle', 0.2, 1040, 0.1); break;
        case 'vase': this.noise(0.12, 0.35, 2600, 0.5); this.tone(400, 0.08, 'triangle', 0.16, 260); break;
        case 'summon': this.tone(220, 0.16, 'sawtooth', 0.16, 110); break;
        case 'wake': this.tone(600, 0.1, 'sine', 0.18, 900); break;
        case 'armor': this.noise(0.14, 0.3, 3200, 0.6); this.tone(900, 0.1, 'triangle', 0.14, 500); break;
        case 'steal': this.tone(700, 0.2, 'sine', 0.2, 250); break;
        case 'wave': this.tone(392, 0.16, 'triangle', 0.22); this.tone(523, 0.2, 'triangle', 0.2, 0, 0.12); break;
        case 'huge': this.tone(196, 0.4, 'sawtooth', 0.24, 147); this.tone(147, 0.5, 'sawtooth', 0.2, 110, 0.25); break;
        case 'win': this.tone(523, 0.14, 'triangle', 0.26, 0, 0); this.tone(659, 0.14, 'triangle', 0.26, 0, 0.13); this.tone(784, 0.2, 'triangle', 0.26, 0, 0.26); this.tone(1047, 0.32, 'triangle', 0.26, 0, 0.4); break;
        case 'lose': this.tone(392, 0.22, 'sawtooth', 0.22, 330); this.tone(330, 0.24, 'sawtooth', 0.2, 262, 0.2); this.tone(196, 0.5, 'sawtooth', 0.22, 131, 0.42); break;
      }
    } catch { /* 忽略 */ }
  }

  /**
   * 页面卸载前主动关闭 AudioContext 并停止音乐调度。
   * Firefox 在导航/刷新时若仍有未结束的 WebAudio 节点，会在控制台输出
   * “InvalidStateError: Navigated away from page”，提前关闭即可避免。
   */
  shutdown(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    const ctx = this.ctx;
    this.ctx = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.noiseBuf = null;
    this.unlocked = false;
    if (ctx) {
      try { void ctx.close().catch(() => { /* 忽略 */ }); } catch { /* 忽略 */ }
    }
  }

  /** 切换背景音乐主题（null 关闭）。使用极简的程序化五声音阶循环。 */
  setMusic(theme: MusicTheme): void {
    if (theme === this.theme) return;
    this.theme = theme;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (!theme || !this.supported) return;
    const scales: Record<string, number[]> = {
      menu: [261.6, 293.7, 329.6, 392, 440, 392, 329.6, 293.7],
      day: [329.6, 392, 440, 523.3, 587.3, 523.3, 440, 392],
      night: [220, 261.6, 293.7, 329.6, 293.7, 261.6, 246.9, 220],
      roof: [293.7, 349.2, 392, 440, 392, 349.2, 329.6, 293.7],
      endless: [246.9, 293.7, 329.6, 392, 440, 392, 329.6, 293.7],
    };
    const bass: Record<string, number[]> = {
      menu: [130.8, 130.8, 146.8, 146.8, 164.8, 164.8, 146.8, 146.8],
      day: [130.8, 130.8, 146.8, 146.8, 164.8, 164.8, 146.8, 146.8],
      night: [110, 110, 123.5, 123.5, 98, 98, 110, 110],
      roof: [98, 98, 110, 110, 123.5, 123.5, 110, 110],
      endless: [110, 110, 123.5, 123.5, 110, 110, 98, 98],
    };
    this.step = 0;
    const note = this.theme ?? 'menu';
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || this.ctx.state !== 'running') return;
      try {
        const ctx = this.ctx;
        const t0 = ctx.currentTime + 0.02;
        const seq = scales[note];
        const bseq = bass[note];
        const i = this.step % seq.length;
        // 主旋律（三角波，轻）
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.value = seq[i];
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
        o.connect(g); g.connect(this.musicGain);
        o.start(t0); o.stop(t0 + 0.46);
        // 低音（每两拍）
        if (this.step % 2 === 0) {
          const b = ctx.createOscillator();
          const bg = ctx.createGain();
          b.type = 'sine';
          b.frequency.value = bseq[i];
          bg.gain.setValueAtTime(0.0001, t0);
          bg.gain.exponentialRampToValueAtTime(0.22, t0 + 0.05);
          bg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.7);
          b.connect(bg); bg.connect(this.musicGain);
          b.start(t0); b.stop(t0 + 0.75);
        }
        this.step++;
      } catch { /* 忽略 */ }
    }, 480);
    this.applyGains();
  }
}
