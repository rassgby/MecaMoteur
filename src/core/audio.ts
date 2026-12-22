/** Sons synthétisés : aucun fichier à charger. */
export class Sounds {
  private ctx?: AudioContext;
  enabled = true;

  /** À appeler depuis un geste de l'utilisateur, seule condition pour que le navigateur autorise le son. */
  unlock() {
    this.ctx ??= new AudioContext();
    void this.ctx.resume();
  }

  private ping(freq: number, ms: number, gain: number, type: OscillatorType = "sine", delay = 0, slide = 1) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * slide, t + ms / 1000);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + ms / 1000);
  }

  private burst(ms: number, gain: number, freq: number, q = 1) {
    if (!this.ctx || !this.enabled) return;
    const n = Math.floor((this.ctx.sampleRate * ms) / 1000);
    const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
    const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    src.buffer = buf;
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.value = gain;
    src.connect(f).connect(g).connect(this.ctx.destination);
    src.start();
  }

  grab() {
    this.burst(35, 0.35, 2600, 2);
  }
  release() {
    this.burst(60, 0.4, 900, 1.5);
  }
  drop() {
    this.burst(90, 0.6, 420, 1);
    this.ping(170, 90, 0.12, "sine", 0, 0.6);
  }
  snap() {
    this.burst(45, 0.8, 3200, 3);
    this.ping(1250, 160, 0.09, "triangle");
    this.ping(1880, 220, 0.05, "sine", 0.03);
  }
  /** Dent de cliquet. */
  notch() {
    this.burst(14, 0.28, 4200, 4);
  }
  /** Vis qui cède. */
  crack() {
    this.burst(50, 1, 1500, 2);
    this.ping(330, 70, 0.14, "triangle", 0, 0.5);
  }
  /** La tête touche la pièce. */
  seat() {
    this.burst(40, 0.6, 700, 1.5);
  }
  /** Déclic de la clé dynamométrique. */
  click() {
    this.burst(22, 1.1, 3000, 5);
    this.ping(2100, 60, 0.12, "square", 0.012, 0.7);
  }
  /** Vis qui tombe dans le bac. */
  clink() {
    this.ping(3300, 120, 0.05, "sine");
    this.ping(4700, 90, 0.03, "sine", 0.045);
  }
  error() {
    this.ping(210, 130, 0.12, "square");
    this.ping(160, 180, 0.12, "square", 0.12);
  }
  step() {
    this.ping(660, 130, 0.1, "triangle");
    this.ping(990, 220, 0.1, "triangle", 0.1);
  }
  done() {
    [523, 659, 784, 1046].forEach((f, i) => this.ping(f, 320, 0.11, "triangle", i * 0.12));
  }
}
