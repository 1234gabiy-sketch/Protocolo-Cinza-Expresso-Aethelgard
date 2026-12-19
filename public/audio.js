// audio.js — sons procedurais com a Web Audio API (sem ficheiros externos).
// Uso:
//   import { playEngine, stopEngine, setEngineLoad, playShoot, playAlarm, stopAlarm, setMasterVolume } from './audio.js';
// Nota: o browser exige um gesto do utilizador (clique/tecla) antes de o áudio arrancar.

let ctx = null;
let master = null;
let noiseBuffer = null;
let engine = null;
let alarm = null;

function getCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);

    // 1 segundo de ruído branco reutilizável
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function noiseSource() {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  return src;
}

function makeDistortion(amount = 20) {
  const shaper = ctx.createWaveShaper();
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  shaper.curve = curve;
  shaper.oversample = '4x';
  return shaper;
}

export function setMasterVolume(v) {
  getCtx();
  master.gain.setTargetAtTime(Math.min(1, Math.max(0, v)), ctx.currentTime, 0.05);
}

/* ---------------------------------------------------------------
 * 1) Motor diesel contínuo
 * Osciladores graves (dente de serra) com LFO de "batida" dos
 * cilindros, ruído filtrado de combustão e distorção suave.
 * ------------------------------------------------------------- */
export function playEngine() {
  getCtx();
  if (engine) return;
  const t = ctx.currentTime;

  const out = ctx.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(0.6, t + 1.2);

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 220;
  lowpass.Q.value = 2;

  const dist = makeDistortion(15);

  // Corpo do motor
  const osc1 = ctx.createOscillator();
  osc1.type = 'sawtooth';
  osc1.frequency.value = 38;
  const osc2 = ctx.createOscillator();
  osc2.type = 'square';
  osc2.frequency.value = 19.5;
  const g1 = ctx.createGain(); g1.gain.value = 0.5;
  const g2 = ctx.createGain(); g2.gain.value = 0.35;

  // Pulsação das explosões (modula a amplitude)
  const pulse = ctx.createGain();
  pulse.gain.value = 0.7;
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 12;
  const lfoDepth = ctx.createGain();
  lfoDepth.gain.value = 0.3;
  lfo.connect(lfoDepth).connect(pulse.gain);

  // Ruído de combustão / mecânica
  const noise = noiseSource();
  const nFilter = ctx.createBiquadFilter();
  nFilter.type = 'bandpass';
  nFilter.frequency.value = 140;
  nFilter.Q.value = 0.8;
  const nGain = ctx.createGain();
  nGain.gain.value = 0.25;

  osc1.connect(g1).connect(pulse);
  osc2.connect(g2).connect(pulse);
  noise.connect(nFilter).connect(nGain).connect(pulse);
  pulse.connect(dist).connect(lowpass).connect(out).connect(master);

  [osc1, osc2, lfo, noise].forEach((n) => n.start(t));
  engine = { osc1, osc2, lfo, noise, out, lowpass };
}

// load: 0 (ralenti) a 1 (carga máxima)
export function setEngineLoad(load = 0) {
  if (!engine) return;
  const l = Math.min(1, Math.max(0, load));
  const t = ctx.currentTime;
  engine.osc1.frequency.setTargetAtTime(38 + l * 30, t, 0.15);
  engine.osc2.frequency.setTargetAtTime(19.5 + l * 15, t, 0.15);
  engine.lfo.frequency.setTargetAtTime(12 + l * 14, t, 0.15);
  engine.lowpass.frequency.setTargetAtTime(220 + l * 280, t, 0.15);
}

export function stopEngine() {
  if (!engine) return;
  const e = engine;
  engine = null;
  const t = ctx.currentTime;
  e.out.gain.cancelScheduledValues(t);
  e.out.gain.setTargetAtTime(0.0001, t, 0.2);
  [e.osc1, e.osc2, e.lfo, e.noise].forEach((n) => n.stop(t + 1));
}

/* ---------------------------------------------------------------
 * 2) Disparo de torreta metálica
 * Estalido de ruído + "ping" metálico inarmónico + queda de grave.
 * ------------------------------------------------------------- */
export function playShoot() {
  getCtx();
  const t = ctx.currentTime;
  const out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(master);

  // Estalido do disparo
  const noise = noiseSource();
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(1500, t);
  hp.frequency.exponentialRampToValueAtTime(400, t + 0.12);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.9, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
  noise.connect(hp).connect(ng).connect(out);
  noise.start(t, Math.random() * 0.5);
  noise.stop(t + 0.2);

  // Impacto grave
  const thump = ctx.createOscillator();
  thump.type = 'sine';
  thump.frequency.setValueAtTime(160, t);
  thump.frequency.exponentialRampToValueAtTime(40, t + 0.15);
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(0.9, t);
  tg.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  thump.connect(tg).connect(out);
  thump.start(t);
  thump.stop(t + 0.25);

  // Ressonância metálica (parciais inarmónicos)
  [820, 1330, 2170, 3410].forEach((f, i) => {
    const o = ctx.createOscillator();
    o.type = i % 2 ? 'square' : 'triangle';
    o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.03);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18 / (i + 1), t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.3 + i * 0.05);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f;
    bp.Q.value = 8;
    o.connect(bp).connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.6);
  });

  setTimeout(() => out.disconnect(), 800);
}

/* ---------------------------------------------------------------
 * 3) Alarme de radiação / filtro entupido
 * Dois tons alternados (sirene) com onda quadrada filtrada.
 * Devolve uma função para parar; também há stopAlarm().
 * ------------------------------------------------------------- */
export function playAlarm() {
  getCtx();
  if (alarm) return stopAlarm;
  const t = ctx.currentTime;

  const out = ctx.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(0.35, t + 0.05);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2200;

  const osc = ctx.createOscillator();
  osc.type = 'square';
  const gate = ctx.createGain();
  gate.gain.value = 1;

  osc.connect(gate).connect(filter).connect(out).connect(master);
  osc.start(t);

  // Agendamento: alterna 880 Hz / 660 Hz, com pausa curta entre bips
  const beep = 0.28;
  let next = t;
  let high = true;
  const schedule = () => {
    while (next < ctx.currentTime + 1) {
      osc.frequency.setValueAtTime(high ? 880 : 660, next);
      gate.gain.setValueAtTime(1, next);
      gate.gain.setValueAtTime(0, next + beep - 0.04);
      high = !high;
      next += beep;
    }
  };
  schedule();
  const timer = setInterval(schedule, 400);

  alarm = { osc, out, timer };
  return stopAlarm;
}

export function stopAlarm() {
  if (!alarm) return;
  const a = alarm;
  alarm = null;
  clearInterval(a.timer);
  const t = ctx.currentTime;
  a.out.gain.cancelScheduledValues(t);
  a.out.gain.setTargetAtTime(0.0001, t, 0.05);
  a.osc.stop(t + 0.3);
}
