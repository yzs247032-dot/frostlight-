// main.js — FROSTLIGHT 主逻辑：状态机 / 开场时间轴 / 镜头 / 声音 / 交互
import * as THREE from 'three';
import { ParticleSystem, adaptiveCount } from './particles.js';
import { treeShape, nameShape, nebulaShape, happyShape, STAGE_TEXT, LAYOUT } from './scenes.js';
import { buildBackdrop, Lake, Reflection, Snow, Meteors, ChristmasStar, EnergyStreams, Bursts } from './effects.js';
import { GestureController } from './gestures.js';

// ---------------- 可调参数（README 有说明） ----------------
export const CONFIG = {
  particleCount: adaptiveCount(),  // 12000–24000 按性能自适应
  morphSpeed: 1.0,                 // 形态过渡速度倍率
  goldRatio: 0.035,                // 香槟金点缀比例（在 scenes.js 颜色分布中体现）
};

// ---------------- 渲染器 / 场景 ----------------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.45;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020817);
scene.fog = new THREE.FogExp2(0x07182c, 0.011);

const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 300);
camera.position.set(0, 2.6, 21);

scene.add(new THREE.AmbientLight(0x9bbce9, 1.0));
const keyLight = new THREE.PointLight(0xbdeaff, 90, 50);
keyLight.position.set(0, 5, 8);
scene.add(keyLight);
const rimLight = new THREE.PointLight(0x478aff, 55, 40);
rimLight.position.set(-8, 2, -4);
scene.add(rimLight);

const backdrop = buildBackdrop(scene);
const lake = new Lake(scene);
const reflection = new Reflection(scene);
const snow = new Snow(scene);
const meteors = new Meteors(scene);
const star = new ChristmasStar(scene);
const streams = new EnergyStreams(scene);
const bursts = new Bursts(scene);
const particles = new ParticleSystem(CONFIG.particleCount);
scene.add(particles.points);

// ---------------- UI ----------------
const statusEl = document.getElementById('status');
const hintEl = document.getElementById('hint');
const toastEl = document.getElementById('toast');
function setStageText(stage) {
  const [s, h] = STAGE_TEXT[stage] || ['', ''];
  statusEl.textContent = s;
  hintEl.textContent = h;
  document.querySelectorAll('#controls [data-stage]').forEach(b =>
    b.classList.toggle('active', b.dataset.stage === stage));
}
let toastTimer = 0;
function toast(msg, ms = 4200) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
}

// ---------------- 声音（WebAudio 合成，默认关） ----------------
const Sound = {
  ctx: null, enabled: false, master: null,
  toggle() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    this.enabled = !this.enabled;
    if (this.enabled) { this.ctx.resume(); this.bell([1318.5, 1568, 2093], 0.16); }
    return this.enabled;
  },
  bell(freqs, vol = 0.12, gap = 0.14) {
    if (!this.enabled || !this.ctx) return;
    freqs.forEach((f, i) => {
      const t = this.ctx.currentTime + i * gap;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = f;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      osc.connect(gain).connect(this.master);
      osc.start(t); osc.stop(t + 1.7);
    });
  },
  whoosh(low = false) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const len = this.ctx.sampleRate * 1.6;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass'; filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(low ? 900 : 500, t);
    filter.frequency.exponentialRampToValueAtTime(low ? 180 : 2400, t + 1.3);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.14, t + 0.4);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    src.connect(filter).connect(gain).connect(this.master);
    src.start(t);
  },
};

// ---------------- 状态机 ----------------
// intro → tree → name → nebula → happy → tree …
const NEXT = { tree: 'name', name: 'nebula', nebula: 'happy', happy: 'tree' };
const GESTURE_STAGE = { swipe: 'name', open: 'nebula', pinch: 'happy', fist: 'tree' };
let stage = 'intro';
let transitioningUntil = 0;
let pendingStage = null;      // 提前手势：只保留最新有效指令
let currentShape = null;
let stageTime = 0;

const CAMERA = {
  intro:  { pos: [0, 2.4, 20.5], look: [0, 0.2, 0] },
  tree:   { pos: [0, 1.9, 17.5], look: [0, 0.1, 0] },
  name:   { pos: [0, 1.7, 18.5], look: [0, 0.1, 0] },
  nebula: { pos: [0, 2.2, 20.0], look: [0, 0.3, 0] },
  happy:  { pos: [0.4, 1.8, 16.5], look: [0.4, 0.3, 0] },
};
const camTarget = new THREE.Vector3(...CAMERA.intro.pos);
const lookTarget = new THREE.Vector3(...CAMERA.intro.look);
const lookCurrent = lookTarget.clone();

function shapeFor(next) {
  switch (next) {
    case 'tree': return treeShape(particles.count, 0);
    case 'name': return nameShape(particles.count);
    case 'nebula': return nebulaShape(particles.count);
    case 'happy': return happyShape(particles.count);
  }
}

function enterStage(next, now) {
  stage = next;
  stageTime = 0;
  pendingStage = null;
  currentShape = shapeFor(next);
  const opts = {
    tree:   { duration: 3.0, stiffness: 2.4, swirl: 0.85 },
    name:   { duration: 2.8, stiffness: 2.6, swirl: 0.55 },
    nebula: { duration: 3.4, stiffness: 1.9, swirl: 1.25, damping: 0.9 },
    happy:  { duration: 3.0, stiffness: 2.5, swirl: 0.7 },
  }[next];
  opts.duration /= CONFIG.morphSpeed;
  particles.morphTo(currentShape, opts);
  transitioningUntil = now + opts.duration * 0.82;
  setStageText(next);
  camTarget.set(...CAMERA[next].pos);
  lookTarget.set(...CAMERA[next].look);

  // 环境联动
  streams.opacityTarget = next === 'name' ? 0.95 : 0;
  reflection.opacityTarget = (next === 'tree' || next === 'name') ? 0.5 : next === 'happy' ? 0.14 : 0.05;
  reflection.centerX = next === 'name' ? LAYOUT.treeX : 0;
  lake.uniforms.uGlow.value = next === 'nebula' ? 0.18 : 0.42;
  lake.uniforms.uGlowX.value = next === 'name' ? LAYOUT.treeX : 0;

  if (next === 'tree') { star.burst = 1; Sound.bell([1046.5, 1318.5, 1568, 2093], 0.14); }
  if (next === 'name') { Sound.bell([1568, 2093, 2637], 0.1); Sound.whoosh(); }
  if (next === 'nebula') { Sound.whoosh(true); }
  if (next === 'happy') { Sound.bell([1318.5, 1760, 2093], 0.13); }
}

// 请求切换：过渡中则记为待执行（只留最新），到节点自动衔接
function requestStage(next, now, force = false) {
  if (stage === 'intro' && !force) return;
  if (next === stage) return;
  if (!force && now < transitioningUntil) { pendingStage = next; return; }
  enterStage(next, now);
}

function onGesture(name) {
  const next = GESTURE_STAGE[name];
  if (!next) return;
  // 阶段判断：只接受流程中的下一步（或握拳回树），避免状态错乱
  if (next !== NEXT[stage] && !(name === 'fist' && stage !== 'tree')) return;
  requestStage(next, clock.elapsedTime);
}

// ---------------- 开场时间轴 ----------------
let introT = 0;
let introStep = 0;
const TREE_TOP = new THREE.Vector3(0, LAYOUT.treeBaseY + LAYOUT.treeHeight + 0.35, 0);
const NAME_TREE_TOP = new THREE.Vector3(LAYOUT.treeX, LAYOUT.treeBaseY + LAYOUT.treeHeight + 0.35, 0);
const smooth = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

function updateIntro(dt, time) {
  introT += dt;
  const p = star.group.position;
  if (introStep === 0) {                       // 高空降临 → 第一次触水
    const t = smooth(introT / 2.6);
    p.set(Math.sin(t * 2.2) * 0.8, THREE.MathUtils.lerp(11, LAYOUT.lakeY + 0.25, t), 0);
    if (introT >= 2.6) {
      introStep = 1; introT = 0;
      lake.touch(p.x, 0.6, 1.0, time, false);
      bursts.emit(p.x, LAYOUT.lakeY + 0.3, 0.4, 240, 2.2);
      Sound.bell([2093, 2637], 0.1);
    }
  } else if (introStep === 1) {                // 轻点第二次
    p.y = LAYOUT.lakeY + 0.25 + Math.sin(introT * 3.4) * 0.16;
    if (introT >= 1.15) {
      introStep = 2; introT = 0;
      lake.touch(p.x, 0.6, 1.35, time, true);
      bursts.emit(p.x, LAYOUT.lakeY + 0.3, 0.4, 340, 2.9);
      Sound.bell([2637, 3136], 0.11);
      // 粒子开始螺旋汇聚成树
      currentShape = treeShape(particles.count, 0);
      particles.morphTo(currentShape, { duration: 3.2, stiffness: 2.3, swirl: 1.0 });
      Sound.whoosh();
    }
  } else if (introStep === 2) {                // 弧线上升 → 落树顶
    const t = smooth(introT / 2.7);
    p.x = THREE.MathUtils.lerp(p.x, TREE_TOP.x, dt * 1.6);
    p.y = THREE.MathUtils.lerp(LAYOUT.lakeY + 0.4, TREE_TOP.y, t) + Math.sin(t * Math.PI) * 0.7;
    if (introT >= 2.7) {
      introStep = 3;
      star.burst = 1;
      enterStage('tree', time);
    }
  }
}

// ---------------- 交互：按钮 / 键盘 / 拖动 ----------------
document.querySelectorAll('#controls [data-stage]').forEach(btn => {
  btn.addEventListener('click', () => {
    if (stage === 'intro') { introStep = 3; enterStage('tree', clock.elapsedTime); }
    requestStage(btn.dataset.stage, clock.elapsedTime);
  });
});
document.getElementById('btn-replay').addEventListener('click', () => {
  stage = 'intro'; introStep = 0; introT = 0; pendingStage = null;
  star.visible = 1;
  star.group.position.set(0, 11, 0);
  setStageText('intro');
  camTarget.set(...CAMERA.intro.pos);
  lookTarget.set(...CAMERA.intro.look);
  streams.opacityTarget = 0;
  reflection.opacityTarget = 0;
});
const soundBtn = document.getElementById('btn-sound');
soundBtn.addEventListener('click', () => {
  const on = Sound.toggle();
  soundBtn.textContent = on ? '🔊 声音' : '🔇 声音';
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.classList.toggle('active', on);
});
addEventListener('keydown', e => {
  const map = { ArrowRight: 'swipe', ' ': 'open', p: 'pinch', P: 'pinch', f: 'fist', F: 'fist' };
  const g = map[e.key];
  if (g) { e.preventDefault(); onGesture(g); }
});

const parallax = { x: 0, y: 0, tx: 0, ty: 0 };
let dragging = false, lastPX = 0, lastPY = 0;
canvas.addEventListener('pointerdown', e => { dragging = true; lastPX = e.clientX; lastPY = e.clientY; });
addEventListener('pointerup', () => { dragging = false; });
addEventListener('pointermove', e => {
  if (!dragging) {
    parallax.tx = (e.clientX / innerWidth - 0.5) * 1.4;
    parallax.ty = (e.clientY / innerHeight - 0.5) * -0.8;
    return;
  }
  parallax.tx = THREE.MathUtils.clamp(parallax.tx + (e.clientX - lastPX) * 0.006, -2.2, 2.2);
  parallax.ty = THREE.MathUtils.clamp(parallax.ty + (e.clientY - lastPY) * -0.004, -1.2, 1.2);
  lastPX = e.clientX; lastPY = e.clientY;
});

// ---------------- 手势 ----------------
const gestures = new GestureController({
  video: document.getElementById('cam-video'),
  canvas: document.getElementById('cam-canvas'),
  label: document.getElementById('cam-label'),
  onGesture,
  onError: () => toast('摄像头授权失败或手势模型加载失败——没关系，底部按钮和键盘照样能走完五阶段。记得用 HTTPS 打开本页。'),
});
const gestureBtn = document.getElementById('btn-gesture');
gestureBtn.addEventListener('click', async () => {
  gestureBtn.textContent = '正在开启…';
  const ok = await gestures.start();
  document.getElementById('cam-box').hidden = !ok;
  gestureBtn.textContent = ok ? '手势已开启' : '开启手势';
  gestureBtn.classList.toggle('active', ok);
  if (ok) toast('手势已开启：向右滑动显现名字，五指张开化星云，轻捏凝聚祝福，握拳重组圣诞树。', 5200);
});

// ---------------- 尺寸 / 性能自适应 ----------------
function fitDistance() {
  const aspect = innerWidth / innerHeight;
  // 竖屏也要保证树左+名字右横向完整入画：拉远镜头而非改排版
  return aspect >= 1.4 ? 1 : aspect >= 1 ? 1.25 : aspect >= 0.65 ? 1.75 : 2.15;
}
function resize() {
  const pr = Math.min(devicePixelRatio || 1, innerWidth < 760 ? 1.6 : 2);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  particles.setPixelRatio(pr);
}
addEventListener('resize', resize);
resize();

// ---------------- 主循环 ----------------
const clock = new THREE.Clock();
let pulseTimer = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.035);
  const time = clock.elapsedTime;
  stageTime += dt;

  if (stage === 'intro') updateIntro(dt, time);

  // 待执行指令在过渡节点自然衔接
  if (pendingStage && time >= transitioningUntil) {
    const next = pendingStage;
    enterStage(next, time);
  }

  // 能量脉冲：树顶星周期脉冲 → 沿名字笔画左→右亮度波
  pulseTimer += dt;
  const pulsePhase = (pulseTimer % 2.6) / 2.6;
  star.pulse = stage === 'name' ? Math.max(0, Math.sin(pulsePhase * Math.PI * 2)) : 0;

  if (stage === 'name' && currentShape?.energyFrom != null) {
    // 主粒子的能量区间逐帧沿弧形通道流动（树 → 名字）
    const from = currentShape.energyFrom;
    for (let i = from; i < particles.count; i++) {
      const seed = particles.phase[i];
      const t = (seed + time * 0.16 * (0.7 + seed * 0.6)) % 1;
      const lane = Math.floor(seed * 997) % 5;
      const x = (LAYOUT.treeX + 1.2) + (LAYOUT.nameX - 2.6 - LAYOUT.treeX - 1.2) * t;
      const y = (-1.7 + lane * 1.05) + ((-0.7 + lane * 0.55) - (-1.7 + lane * 1.05)) * t
        + Math.sin(t * Math.PI) * 1.35 + Math.cos(t * 13 + lane * 1.7 + time * 2) * 0.22;
      const z = Math.sin(t * 13 + lane * 1.7 + time * 2) * 0.45;
      particles.setDynamicTarget(i, x, y, z);
    }
    // 名字亮度脉冲（左→右扫过笔画）
    const nameFrom = Math.floor(particles.count * 0.52);
    const nameTo = currentShape.energyFrom;
    for (let i = nameFrom; i < nameTo; i++) {
      const nx = (currentShape.positions[i * 3] - (LAYOUT.nameX - 3.05)) / 6.1;
      const wave = Math.exp(-Math.pow((nx - pulsePhase * 1.25) * 4.2, 2));
      particles.alphaTarget[i] = 0.72 + wave * 0.5;
      particles.sizeTarget[i] = 1.7 + wave * 1.1;
    }
  }

  // 星云持续缓慢旋转（目标整体旋转，粒子连续跟随）
  if (stage === 'nebula' && currentShape && time > transitioningUntil) {
    const a = dt * 0.07, cos = Math.cos(a), sin = Math.sin(a);
    for (let i = 0; i < particles.count; i++) {
      const j = i * 3;
      const x = particles.target[j], z = particles.target[j + 2];
      particles.target[j] = x * cos - z * sin;
      particles.target[j + 2] = x * sin + z * cos;
    }
  }

  // 圣诞星锚点与显隐（消散阶段化作光点融入星云，祝福阶段不出现）
  if (stage !== 'intro') {
    const anchor = stage === 'name' ? NAME_TREE_TOP
      : stage === 'nebula' ? new THREE.Vector3(0, 0.3, 0)
      : TREE_TOP;
    star.group.position.lerp(anchor, Math.min(1, dt * 1.5));
    const visTarget = (stage === 'tree' || stage === 'name') ? 1 : 0;
    star.visible += (visTarget - star.visible) * Math.min(1, dt * (stage === 'nebula' ? 0.9 : 1.8));
  }
  star.update(dt, time);

  particles.update(dt, time, stage === 'nebula' ? 0.12 : 0.05);
  streams.update(dt, time, star.pulse);
  reflection.update(dt, time);
  lake.update(time);
  snow.update(dt, time);
  meteors.update(dt);
  bursts.update(dt);
  backdrop.sky.material.uniforms.uTime.value = time;

  // 镜头：平滑运镜 + 轻微视差，永不重置跳变
  parallax.x += (parallax.tx - parallax.x) * Math.min(1, dt * 2.4);
  parallax.y += (parallax.ty - parallax.y) * Math.min(1, dt * 2.4);
  const fit = fitDistance();
  const desired = new THREE.Vector3(
    camTarget.x + parallax.x,
    camTarget.y + parallax.y,
    camTarget.z * fit
  );
  camera.position.lerp(desired, Math.min(1, dt * 1.35));
  lookCurrent.lerp(lookTarget, Math.min(1, dt * 1.35));
  camera.lookAt(lookCurrent);

  gestures.update(performance.now());
  renderer.render(scene, camera);
}

setStageText('intro');
animate();
