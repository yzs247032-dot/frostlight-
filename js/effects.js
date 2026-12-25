// effects.js — 环境与特效：夜空 / 雪山 / 湖面 / 飘雪 / 流星 / 圣诞星 / 能量流
import * as THREE from 'three';
import { LAYOUT } from './scenes.js';

export function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.14, 'rgba(224,246,255,.9)');
  g.addColorStop(0.38, 'rgba(165,218,255,.32)');
  g.addColorStop(1, 'rgba(120,185,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
export const GLOW = glowTexture();

function pointsMaterial(color, size, opacity) {
  return new THREE.PointsMaterial({
    color, size, transparent: true, opacity, map: GLOW,
    alphaTest: 0.015, blending: THREE.AdditiveBlending,
    depthWrite: false, sizeAttenuation: true,
  });
}

// ---------- 夜空渐变 + 远山剪影 + 星空 ----------
export function buildBackdrop(scene) {
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 80),
    new THREE.ShaderMaterial({
      depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `
        varying vec2 vUv; uniform float uTime;
        void main(){
          vec3 top = vec3(0.004,0.016,0.055);
          vec3 mid = vec3(0.016,0.07,0.16);
          vec3 low = vec3(0.05,0.14,0.26);
          vec3 col = mix(low, mid, smoothstep(0.0,0.45,vUv.y));
          col = mix(col, top, smoothstep(0.45,1.0,vUv.y));
          // 极淡的银蓝夜光带
          float band = exp(-pow((vUv.y-0.62-sin(vUv.x*5.0+uTime*0.03)*0.03)*7.0,2.0));
          col += vec3(0.05,0.13,0.16) * band * 0.5;
          gl_FragColor = vec4(col,1.0);
        }`,
    })
  );
  sky.position.set(0, 8, -34);
  scene.add(sky);

  // 三层雪山剪影（远→近，颜色渐深，带体积雾感）
  const layers = [
    { z: -26, y: -3.7, h: 7.5, color: 0x12335e, seed: 3 },
    { z: -20, y: -3.7, h: 5.6, color: 0x0b2547, seed: 7 },
    { z: -15, y: -3.7, h: 3.9, color: 0x061a36, seed: 11 },
  ];
  for (const L of layers) {
    const shape = new THREE.Shape();
    shape.moveTo(-60, 0);
    let x = -60;
    let s = L.seed;
    const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    while (x < 60) {
      const w = 4 + rand() * 9;
      shape.lineTo(x + w / 2, L.h * (0.45 + rand() * 0.75));
      shape.lineTo(x + w, L.h * rand() * 0.25);
      x += w;
    }
    shape.lineTo(60, 0);
    shape.closePath();
    const mesh = new THREE.Mesh(
      new THREE.ShapeGeometry(shape),
      new THREE.MeshBasicMaterial({ color: L.color, transparent: true, opacity: 0.92 })
    );
    mesh.position.set(0, L.y, L.z);
    scene.add(mesh);
  }

  // 背景星空（远景细密 + 近景亮星）
  const N = 1600;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 90;
    pos[i * 3 + 1] = Math.random() * 30 - 2;
    pos[i * 3 + 2] = -18 - Math.random() * 14;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(geo, pointsMaterial(0xd8efff, 0.14, 0.85));
  scene.add(stars);
  return { sky, stars };
}

// ---------- 湖面：波光 / 涟漪 / 倒影着色器 ----------
export class Lake {
  constructor(scene) {
    this.uniforms = {
      uTime: { value: 0 },
      uTouch: { value: new THREE.Vector4(0, 0, -99, 0) }, // x,z,开始时间,强度
      uTouch2: { value: new THREE.Vector4(0, 0, -99, 0) },
      uGlow: { value: 0.35 },   // 树/星在湖面的光晕强度
      uGlowX: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: this.uniforms,
      vertexShader: `
        varying vec3 vWorld;
        void main(){
          vec4 w = modelMatrix * vec4(position,1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        uniform float uTime;
        uniform vec4 uTouch;
        uniform vec4 uTouch2;
        uniform float uGlow;
        uniform float uGlowX;
        varying vec3 vWorld;
        float ripple(vec2 p, vec4 t){
          float age = uTime - t.z;
          if (age < 0.0 || age > 4.0) return 0.0;
          float d = length(p - t.xy);
          float ring = sin(d * 9.0 - age * 7.0) * exp(-d * 0.55) * exp(-age * 0.9);
          float front = exp(-pow(d - age * 2.6, 2.0) * 1.4) * exp(-age * 0.8);
          return (ring * 0.6 + front) * t.w;
        }
        void main(){
          vec2 p = vWorld.xz;
          float wave = sin(p.x * 1.5 + uTime * 0.9) * 0.02
                     + sin(p.y * 2.1 - uTime * 0.7) * 0.016
                     + sin((p.x + p.y) * 0.8 + uTime * 0.4) * 0.012;
          float rip = ripple(p, uTouch) + ripple(p, uTouch2);
          float shimmer = sin(p.x * 2.4 + p.y * 3.4 + uTime * 1.1) * 0.03;
          vec3 deep = vec3(0.008, 0.035, 0.085);
          vec3 silver = vec3(0.32, 0.62, 0.88);
          float light = clamp(0.22 + wave + shimmer + rip * 0.85, 0.0, 0.72);
          vec3 col = mix(deep, silver, light);
          // 树影光晕：纵向拉长的银蓝倒影带
          float dx = abs(p.x - uGlowX);
          float column = exp(-dx * dx * 0.55) * exp(max(0.0, p.y + 3.0) * 0.12);
          col += vec3(0.45, 0.72, 0.95) * column * uGlow * (0.55 + wave * 6.0 + rip);
          float sparkle = pow(max(0.0, sin(p.x * 9.0 + p.y * 6.0 + uTime * 2.2)), 20.0) * 0.18;
          col += vec3(0.4, 0.68, 0.92) * sparkle;
          float fade = smoothstep(46.0, 14.0, length(p));
          gl_FragColor = vec4(col, 0.97 * fade + 0.03);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(110, 60), mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = LAYOUT.lakeY;
    scene.add(this.mesh);
  }
  touch(x, z, strength, time, second = false) {
    const u = second ? this.uniforms.uTouch2 : this.uniforms.uTouch;
    u.value.set(x, z, time, strength);
  }
  update(time) { this.uniforms.uTime.value = time; }
}

// 树的镜像倒影粒子（纵向压缩、压暗偏蓝、随波纹轻摆）
export class Reflection {
  constructor(scene, count = 2600) {
    this.count = count;
    this.base = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const h = Math.pow(Math.random(), 0.92);
      const profile = (1 - h) * 2.3;
      const a = Math.random() * Math.PI * 2;
      const r = profile * (0.5 + 0.5 * Math.sqrt(Math.random()));
      this.base[i * 3] = Math.cos(a) * r;
      this.base[i * 3 + 1] = h;              // 存高度比，更新时镜像
      this.base[i * 3 + 2] = Math.sin(a) * r * 0.5;
    }
    this.pos = new Float32Array(count * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.material = pointsMaterial(0x7fb8e8, 0.11, 0.0);
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.opacity = 0; this.opacityTarget = 0;
    this.centerX = 0;
    scene.add(this.points);
  }
  update(dt, time) {
    this.opacity += (this.opacityTarget - this.opacity) * Math.min(1, dt * 1.6);
    this.material.opacity = this.opacity;
    if (this.opacity < 0.01) return;
    for (let i = 0; i < this.count; i++) {
      const h = this.base[i * 3 + 1];
      const wob = Math.sin(time * 1.6 + h * 9 + this.base[i * 3] * 2) * 0.07 * (0.3 + h);
      this.pos[i * 3] = this.centerX + this.base[i * 3] + wob;
      this.pos[i * 3 + 1] = LAYOUT.lakeY - h * LAYOUT.treeHeight * 0.42 + 0.03;
      this.pos[i * 3 + 2] = 0.6 + this.base[i * 3 + 2] + h * 1.4;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

// ---------- 分层飘雪 ----------
export class Snow {
  constructor(scene) {
    this.layers = [];
    const defs = [
      { n: 900, size: 0.07, speed: 0.55, spread: 44, z: -8, op: 0.55 },
      { n: 650, size: 0.13, speed: 0.95, spread: 34, z: -2, op: 0.8 },
      { n: 260, size: 0.26, speed: 1.5, spread: 26, z: 4.5, op: 0.9 },
    ];
    for (const d of defs) {
      const pos = new Float32Array(d.n * 3);
      const spd = new Float32Array(d.n);
      for (let i = 0; i < d.n; i++) {
        pos[i * 3] = (Math.random() - 0.5) * d.spread;
        pos[i * 3 + 1] = Math.random() * 20 - 4;
        pos[i * 3 + 2] = d.z + (Math.random() - 0.5) * 6;
        spd[i] = d.speed * (0.6 + Math.random() * 0.8);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, pointsMaterial(0xeaf6ff, d.size, d.op));
      pts.frustumCulled = false;
      scene.add(pts);
      this.layers.push({ ...d, pos, spd, geo });
    }
  }
  update(dt, time) {
    for (const L of this.layers) {
      for (let i = 0; i < L.n; i++) {
        L.pos[i * 3 + 1] -= dt * L.spd[i];
        L.pos[i * 3] += Math.sin(time * 0.9 + i * 1.7) * dt * 0.35;
        if (L.pos[i * 3 + 1] < LAYOUT.lakeY) {
          L.pos[i * 3 + 1] = 15 + Math.random() * 3;
          L.pos[i * 3] = (Math.random() - 0.5) * L.spread;
        }
      }
      L.geo.attributes.position.needsUpdate = true;
    }
  }
}

// ---------- 流星 ----------
export class Meteors {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.timer = 2.5;
  }
  spawn() {
    const group = new THREE.Group();
    const head = new THREE.Sprite(new THREE.SpriteMaterial({
      map: GLOW, color: 0xffffff, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    head.scale.set(0.85, 0.85, 1);
    group.add(head);
    const tailGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(3.6, 1.15, 0),
    ]);
    const tail = new THREE.Line(tailGeo, new THREE.LineBasicMaterial({
      color: 0xaedfff, transparent: true, opacity: 0.75,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    group.add(tail);
    group.position.set(6 + Math.random() * 16, 8 + Math.random() * 6, -14);
    this.scene.add(group);
    this.list.push({ group, head, tail, life: 0, vel: new THREE.Vector3(-9 - Math.random() * 4, -3.1, 0) });
  }
  update(dt) {
    this.timer -= dt;
    if (this.timer <= 0) { this.spawn(); this.timer = 3.5 + Math.random() * 5; }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i];
      m.life += dt;
      m.group.position.addScaledVector(m.vel, dt);
      const fade = Math.max(0, 1 - m.life / 1.7);
      m.head.material.opacity = fade;
      m.tail.material.opacity = fade * 0.75;
      if (m.life > 1.7) {
        this.scene.remove(m.group);
        m.head.material.dispose(); m.tail.material.dispose(); m.tail.geometry.dispose();
        this.list.splice(i, 1);
      }
    }
  }
}

// ---------- 圣诞星（五角星 + 光晕 + 拖尾 + 星芒爆发） ----------
export class ChristmasStar {
  constructor(scene) {
    this.group = new THREE.Group();
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? 0.62 : 0.27;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
    }
    shape.closePath();
    this.core = new THREE.Mesh(
      new THREE.ShapeGeometry(shape),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true })
    );
    this.group.add(this.core);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: GLOW, color: 0xd9f3ff, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.halo.scale.set(3.6, 3.6, 1);
    this.group.add(this.halo);
    this.light = new THREE.PointLight(0xc8edff, 60, 22);
    this.group.add(this.light);
    this.group.position.set(0, 11, 0);
    scene.add(this.group);

    // 拖尾
    this.trailN = 70;
    this.trailPos = new Float32Array(this.trailN * 3);
    this.history = [];
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    this.trail = new THREE.Line(tg, new THREE.LineBasicMaterial({
      color: 0xcfeaff, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.trail.frustumCulled = false;
    scene.add(this.trail);

    this.visible = 1;        // 0..1 显隐（消散/重组时连续变化）
    this.pulse = 0;          // 能量脉冲 0..1
    this.burst = 0;          // 星芒爆发衰减
  }
  update(dt, time) {
    const s = this.visible * (1 + Math.sin(time * 3.2) * 0.06 + this.pulse * 0.35 + this.burst * 0.9);
    this.group.scale.setScalar(Math.max(0.0001, s));
    this.core.material.opacity = this.visible;
    this.halo.material.opacity = this.visible * (0.75 + this.pulse * 0.5 + this.burst);
    this.light.intensity = this.visible * (45 + this.pulse * 90 + this.burst * 160);
    this.group.rotation.z = Math.sin(time * 0.7) * 0.09;
    this.burst = Math.max(0, this.burst - dt * 1.4);

    this.history.unshift(this.group.position.clone());
    if (this.history.length > this.trailN) this.history.pop();
    for (let i = 0; i < this.trailN; i++) {
      const p = this.history[Math.min(i, this.history.length - 1)] || this.group.position;
      this.trailPos[i * 3] = p.x; this.trailPos[i * 3 + 1] = p.y; this.trailPos[i * 3 + 2] = p.z;
    }
    this.trail.geometry.attributes.position.needsUpdate = true;
    this.trail.material.opacity = 0.5 * this.visible;
  }
}

// ---------- 能量流：树 → 名字的多股弧形螺旋光带 ----------
export class EnergyStreams {
  constructor(scene, count = 1700) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.seed = new Float32Array(count * 4); // 相位 / 股道 / 半径 / 速度
    for (let i = 0; i < count; i++) {
      this.seed[i * 4] = Math.random();
      this.seed[i * 4 + 1] = Math.floor(Math.random() * 5);      // 5 股
      this.seed[i * 4 + 2] = 0.12 + Math.random() * 0.55;
      this.seed[i * 4 + 3] = 0.55 + Math.random() * 0.75;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.material = pointsMaterial(0xbfe6ff, 0.16, 0);
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.opacity = 0; this.opacityTarget = 0;
    scene.add(this.points);
  }
  // from: 树身节点, to: 名字左缘；沿贝塞尔弧 + 螺旋偏移流动
  update(dt, time, pulse) {
    this.opacity += (this.opacityTarget - this.opacity) * Math.min(1, dt * 1.8);
    this.material.opacity = this.opacity * (0.75 + pulse * 0.45);
    if (this.opacity < 0.01) return;
    const x0 = LAYOUT.treeX + 0.9, x1 = LAYOUT.nameX - 2.7;
    for (let i = 0; i < this.count; i++) {
      const lane = this.seed[i * 4 + 1];
      const speed = this.seed[i * 4 + 3];
      const t = (this.seed[i * 4] + time * 0.14 * speed) % 1;
      const yBase = -1.6 + lane * 1.05;                    // 不同枝节点出发
      const yEnd = -0.7 + lane * 0.55;
      const arc = Math.sin(t * Math.PI) * (1.5 - lane * 0.14);
      const spiral = this.seed[i * 4 + 2] * (0.35 + Math.sin(t * Math.PI) * 0.65);
      const a = t * 14 + lane * 1.7 + time * 2.2;
      this.pos[i * 3] = x0 + (x1 - x0) * t;
      this.pos[i * 3 + 1] = yBase + (yEnd - yBase) * t + arc + Math.cos(a) * spiral * 0.42;
      this.pos[i * 3 + 2] = Math.sin(a) * spiral;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

// ---------- 触水星尘爆发（对象池） ----------
export class Bursts {
  constructor(scene, count = 900) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.material = pointsMaterial(0xd6f2ff, 0.15, 0.95);
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
    for (let i = 0; i < count; i++) this.pos[i * 3 + 1] = -99;
  }
  emit(x, y, z, n = 220, power = 2.4) {
    for (let k = 0; k < n; k++) {
      const i = this.cursor++ % this.count;
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * power;
      this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
      this.vel[i * 3] = Math.cos(a) * r;
      this.vel[i * 3 + 1] = 1.2 + Math.random() * 2.6;
      this.vel[i * 3 + 2] = Math.sin(a) * r * 0.7;
      this.life[i] = 0.9 + Math.random() * 0.9;
    }
  }
  update(dt) {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      this.vel[i * 3 + 1] -= dt * 2.6;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.life[i] <= 0) this.pos[i * 3 + 1] = -99;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
