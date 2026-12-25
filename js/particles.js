// particles.js — 主粒子系统
// 同一套粒子在 圣诞树 / 名字 / 星云 / 祝福文字 之间连续变形：
// 只更新每颗粒子的目标位置、颜色、尺寸、亮度，位置由弹簧+惯性驱动，
// 禁止瞬移、硬切、销毁重建。
import * as THREE from 'three';

const VERT = /* glsl */`
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;
  void main(){
    vColor = aColor;
    float tw = 0.72 + 0.28 * sin(uTime * 2.2 + aPhase * 6.2831);
    vTwinkle = tw;
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float dist = max(1.0, -mv.z);
    gl_PointSize = aSize * uPixelRatio * tw * (140.0 / dist);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */`
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;
  void main(){
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;
    // 核心高亮 + 柔和光晕，避免廉价爆闪
    float core = smoothstep(0.55, 0.0, d);
    float halo = pow(max(0.0, 1.0 - d), 2.4) * 0.55;
    // 细十字星芒（只对亮粒子明显）
    float cross = (pow(max(0.0, 1.0 - abs(uv.x) * 14.0), 3.0)
                 + pow(max(0.0, 1.0 - abs(uv.y) * 14.0), 3.0)) * 0.16;
    float a = (core + halo + cross) * vAlpha * vTwinkle;
    vec3 col = vColor * (0.75 + core * 0.9);
    gl_FragColor = vec4(col, a);
  }
`;

export function adaptiveCount() {
  const cores = navigator.hardwareConcurrency || 4;
  const mobile = Math.min(innerWidth, innerHeight) < 760 || /Android|iPhone|iPad/i.test(navigator.userAgent);
  if (mobile) return cores >= 8 ? 15000 : 12000;
  return cores >= 8 ? 24000 : 18000;
}

export class ParticleSystem {
  constructor(count) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.target = new Float32Array(count * 3);
    this.color = new Float32Array(count * 3);
    this.colorTarget = new Float32Array(count * 3);
    this.size = new Float32Array(count);
    this.sizeTarget = new Float32Array(count);
    this.alpha = new Float32Array(count);
    this.alphaTarget = new Float32Array(count);
    this.phase = new Float32Array(count);
    this.delay = new Float32Array(count);   // 每颗粒子的过渡延迟（逐层解体/逐笔画凝聚）
    this.swirl = new Float32Array(count);   // 过渡旋涡强度
    this.morphTime = 99;
    this.stiffness = 2.6;
    this.damping = 0.86;

    for (let i = 0; i < count; i++) {
      // 初始散布在湖面与夜空，等待被圣诞星吸引
      this.pos[i * 3] = (Math.random() - 0.5) * 26;
      this.pos[i * 3 + 1] = -3.4 + Math.random() * 9;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * 10 - 1;
      this.target.set(this.pos.subarray(i * 3, i * 3 + 3), i * 3);
      this.phase[i] = Math.random();
      this.size[i] = this.sizeTarget[i] = 1.4 + Math.random() * 2.2;
      this.alpha[i] = this.alphaTarget[i] = 0.25 + Math.random() * 0.5;
      this.color.set([0.75, 0.88, 1.0], i * 3);
      this.colorTarget.set([0.75, 0.88, 1.0], i * 3);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(this.phase, 1));
    this.geometry = geo;

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(devicePixelRatio || 1, 2) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  // shape: { positions:Float32Array, colors, sizes, alphas, delays } 长度均为 count
  morphTo(shape, opts = {}) {
    this.target.set(shape.positions);
    if (shape.colors) this.colorTarget.set(shape.colors);
    if (shape.sizes) this.sizeTarget.set(shape.sizes);
    if (shape.alphas) this.alphaTarget.set(shape.alphas);
    if (shape.delays) this.delay.set(shape.delays);
    else this.delay.fill(0);
    const sw = opts.swirl ?? 0.6;
    for (let i = 0; i < this.count; i++) {
      this.swirl[i] = sw * (0.4 + Math.random() * 0.9) * (Math.random() < 0.5 ? -1 : 1);
    }
    this.stiffness = opts.stiffness ?? 2.6;
    this.damping = opts.damping ?? 0.86;
    this.morphTime = 0;
    this.morphDuration = opts.duration ?? 2.6;
  }

  // 给一小部分粒子下达动态目标（能量流等），不打断整体形态
  setDynamicTarget(i, x, y, z) {
    this.target[i * 3] = x;
    this.target[i * 3 + 1] = y;
    this.target[i * 3 + 2] = z;
    this.delay[i] = 0;
  }

  update(dt, time, flow) {
    this.morphTime += dt;
    this.material.uniforms.uTime.value = time;
    const { pos, vel, target, count } = this;
    const k = this.stiffness;
    const damp = Math.pow(this.damping, dt * 60);
    const t = this.morphTime;
    const dur = this.morphDuration || 2.6;

    for (let i = 0; i < count; i++) {
      const j = i * 3;
      const local = Math.min(1, Math.max(0, (t - this.delay[i]) / Math.max(0.2, dur - this.delay[i])));
      const ease = local * local * (3 - 2 * local);
      const pull = k * (0.25 + ease);

      let dx = target[j] - pos[j];
      let dy = target[j + 1] - pos[j + 1];
      let dz = target[j + 2] - pos[j + 2];

      vel[j] += dx * pull * dt;
      vel[j + 1] += dy * pull * dt;
      vel[j + 2] += dz * pull * dt;

      // 过渡中段旋涡：绕目标的切向力，制造弧形轨迹而非直线喷射
      if (local > 0.02 && local < 0.98) {
        const s = Math.sin(local * Math.PI) * this.swirl[i];
        vel[j] += -dz * s * dt * 1.6;
        vel[j + 2] += dx * s * dt * 1.6;
        vel[j + 1] += Math.sin(time * 2 + this.phase[i] * 6.28) * s * dt * 0.35;
      }

      // 环境流场：细微漂浮呼吸
      if (flow) {
        vel[j] += Math.sin(time * 0.7 + pos[j + 1] * 0.8 + this.phase[i] * 6.28) * flow * dt;
        vel[j + 1] += Math.cos(time * 0.55 + pos[j] * 0.6 + this.phase[i] * 6.28) * flow * 0.7 * dt;
      }

      vel[j] *= damp; vel[j + 1] *= damp; vel[j + 2] *= damp;
      pos[j] += vel[j] * dt * 3.2;
      pos[j + 1] += vel[j + 1] * dt * 3.2;
      pos[j + 2] += vel[j + 2] * dt * 3.2;

      // 颜色/尺寸/透明度连续过渡
      const ck = Math.min(1, dt * 2.2);
      this.color[j] += (this.colorTarget[j] - this.color[j]) * ck;
      this.color[j + 1] += (this.colorTarget[j + 1] - this.color[j + 1]) * ck;
      this.color[j + 2] += (this.colorTarget[j + 2] - this.color[j + 2]) * ck;
      this.size[i] += (this.sizeTarget[i] - this.size[i]) * ck;
      this.alpha[i] += (this.alphaTarget[i] - this.alpha[i]) * ck;
    }

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }

  setPixelRatio(pr) {
    this.material.uniforms.uPixelRatio.value = pr;
  }
}
