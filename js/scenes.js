// scenes.js — 五阶段形态生成器
// 每个形态给主粒子系统的一整套目标：位置 / 颜色 / 尺寸 / 透明度 / 延迟。
// 布局：树左（x≈-3.6）、名字右（x≈+3.6）横向并排，湖面 y=-3.7。

export const LAYOUT = {
  treeX: -3.6,
  nameX: 3.55,
  treeBaseY: -3.55,
  treeHeight: 6.9,
  lakeY: -3.7,
};

const SILVER = [0.88, 0.95, 1.0];
const ICE = [0.55, 0.82, 1.0];
const MOON = [0.72, 0.86, 1.0];
const GOLD = [1.0, 0.85, 0.58];

function pickColor(r) {
  if (r > 0.965) return GOLD;          // 香槟金只作少量点缀
  if (r > 0.62) return ICE;
  if (r > 0.3) return SILVER;
  return MOON;
}

function blank(count) {
  return {
    positions: new Float32Array(count * 3),
    colors: new Float32Array(count * 3),
    sizes: new Float32Array(count),
    alphas: new Float32Array(count),
    delays: new Float32Array(count),
  };
}

function put(shape, i, x, y, z, color, size, alpha, delay) {
  shape.positions[i * 3] = x;
  shape.positions[i * 3 + 1] = y;
  shape.positions[i * 3 + 2] = z;
  shape.colors.set(color, i * 3);
  shape.sizes[i] = size;
  shape.alphas[i] = alpha;
  shape.delays[i] = delay;
}

// 一棵立体分层圣诞树上的一个点：枝叶层 + 螺旋丝带 + 内部流动
function treePoint(cx) {
  const r = Math.random();
  const h = Math.pow(Math.random(), 0.92);            // 0 底 → 1 顶
  const y = LAYOUT.treeBaseY + h * LAYOUT.treeHeight;
  const layer = Math.floor(h * 9);
  const layerT = h * 9 - layer;
  // 层层叠叠的枝叶轮廓：每层下缘外扩、上缘收拢
  const profile = (1 - h) * 2.35 * (0.82 + 0.34 * Math.sin(layerT * Math.PI));
  let radius, angle = Math.random() * Math.PI * 2;
  if (r < 0.16) {
    // 沿树身盘旋的能量丝带
    const t = Math.random();
    const yy = LAYOUT.treeBaseY + t * LAYOUT.treeHeight;
    const rr = (1 - t) * 2.3 + 0.06;
    const a = t * Math.PI * 14;
    return [cx + Math.cos(a) * rr, yy, Math.sin(a) * rr, 'ribbon', t];
  }
  if (r < 0.3) {
    radius = profile * Math.sqrt(Math.random()) * 0.55;   // 内部流动能量
  } else {
    radius = profile * (0.55 + 0.45 * Math.sqrt(Math.random())); // 枝叶外壳
  }
  return [cx + Math.cos(angle) * radius, y, Math.sin(angle) * radius, 'body', h];
}

export function treeShape(count, cx = 0) {
  const s = blank(count);
  for (let i = 0; i < count; i++) {
    const [x, y, z, kind, h] = treePoint(cx);
    const c = kind === 'ribbon' ? (Math.random() > 0.85 ? GOLD : ICE) : pickColor(Math.random());
    put(s, i, x, y, z, c,
      kind === 'ribbon' ? 2.6 : 1.3 + Math.random() * 2.4,
      kind === 'ribbon' ? 0.95 : 0.5 + Math.random() * 0.5,
      (1 - h) * 0.9 + Math.random() * 0.35);   // 自下而上逐层编织
  }
  return s;
}

// 文字采样：可靠字体栈 + 回退，采样后按笔画顺序（左→右）给延迟
const textCache = new Map();
export function sampleText(text) {
  if (textCache.has(text)) return textCache.get(text);
  const c = document.createElement('canvas');
  c.width = 1800; c.height = 460;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 300px "PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif';
  ctx.fillText(text, c.width / 2, c.height / 2 + 8);
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  const pts = [];
  for (let y = 0; y < c.height; y += 3) {
    for (let x = 0; x < c.width; x += 3) {
      if (data[(y * c.width + x) * 4 + 3] > 110) {
        pts.push([(x - c.width / 2) / c.width, (c.height / 2 - y) / c.width, x / c.width]);
      }
    }
  }
  textCache.set(text, pts);
  return pts;
}

function textInto(shape, from, to, text, cx, cy, width) {
  const pts = sampleText(text);
  const n = to - from;
  for (let k = 0; k < n; k++) {
    const i = from + k;
    const p = pts[Math.floor(Math.random() * pts.length)];
    const x = cx + p[0] * width + (Math.random() - 0.5) * 0.03;
    const y = cy + p[1] * width + (Math.random() - 0.5) * 0.03;
    const z = (Math.random() - 0.5) * 0.22;
    const r = Math.random();
    const c = r > 0.97 ? GOLD : r > 0.55 ? SILVER : ICE;
    put(shape, i, x, y, z, c, 1.5 + Math.random() * 1.9, 0.85 + Math.random() * 0.15,
      p[2] * 0.85 + Math.random() * 0.25);   // 逐笔画（左→右）凝聚
  }
}

// 第二阶段：树左 40% + 「李雨锌」右 40% 横向，中间留给能量流粒子
export function nameShape(count) {
  const s = blank(count);
  const treeN = Math.floor(count * 0.52);
  const nameN = Math.floor(count * 0.38);
  // 树（左侧，完整保留，持续供能）
  for (let i = 0; i < treeN; i++) {
    const [x, y, z, kind, h] = treePoint(LAYOUT.treeX);
    const c = kind === 'ribbon' ? (Math.random() > 0.85 ? GOLD : ICE) : pickColor(Math.random());
    put(s, i, x, y, z, c, kind === 'ribbon' ? 2.6 : 1.3 + Math.random() * 2.4,
      0.55 + Math.random() * 0.45, Math.random() * 0.3);
  }
  // 名字（右侧横排）
  textInto(s, treeN, treeN + nameN, '李雨锌', LAYOUT.nameX, 0.35, 6.1);
  // 其余粒子先停在能量通道附近，main.js 会逐帧给动态目标
  for (let i = treeN + nameN; i < count; i++) {
    const t = Math.random();
    put(s, i, LAYOUT.treeX + 1.6 + t * 3.6, 0.4 + Math.sin(t * Math.PI) * 1.1 + (Math.random() - 0.5) * 1.4,
      (Math.random() - 0.5) * 1.2, Math.random() > 0.9 ? GOLD : ICE,
      1.2 + Math.random() * 1.8, 0.8, Math.random() * 0.4);
  }
  s.energyFrom = treeN + nameN;   // 能量流粒子区间 [energyFrom, count)
  return s;
}

// 第三阶段：大型冰蓝银白星云（多层螺旋 + 能量核心）
export function nebulaShape(count) {
  const s = blank(count);
  for (let i = 0; i < count; i++) {
    const r = Math.random();
    let x, y, z;
    if (r < 0.14) {
      // 中央明亮能量核心
      const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1);
      const rr = Math.pow(Math.random(), 1.6) * 1.15;
      x = Math.sin(b) * Math.cos(a) * rr;
      y = 0.3 + Math.cos(b) * rr * 0.8;
      z = Math.sin(b) * Math.sin(a) * rr;
    } else {
      // 螺旋臂星河盘
      const arm = Math.floor(Math.random() * 3);
      const t = Math.pow(Math.random(), 0.72);
      const radius = 0.7 + t * 6.4;
      const a = arm * (Math.PI * 2 / 3) + t * 3.4 + (Math.random() - 0.5) * (0.85 - t * 0.4);
      x = Math.cos(a) * radius;
      z = Math.sin(a) * radius * 0.62;
      y = 0.3 + (Math.random() - 0.5) * (1.7 - t * 1.05) + Math.sin(a * 2) * 0.22;
    }
    const c = Math.random() > 0.97 ? GOLD : Math.random() > 0.5 ? ICE : SILVER;
    // 解体延迟：来自树顶/名字边缘的先走——用随机+半径近似层次
    put(s, i, x, y, z, c, 1.2 + Math.random() * 2.6, 0.45 + Math.random() * 0.55,
      Math.random() * 0.9);
  }
  return s;
}

// 第四阶段：「天天开心」横向居中偏右，周围保留少量旋转星云粒子
export function happyShape(count) {
  const s = blank(count);
  const textN = Math.floor(count * 0.8);
  textInto(s, 0, textN, '天天开心', 0.4, 0.45, 8.6);
  for (let i = textN; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const radius = 3.4 + Math.random() * 3.6;
    put(s, i, 0.4 + Math.cos(a) * radius, 0.45 + Math.sin(a) * radius * 0.55,
      (Math.random() - 0.5) * 2.4, Math.random() > 0.6 ? ICE : MOON,
      1.1 + Math.random() * 1.8, 0.35 + Math.random() * 0.4, Math.random() * 0.7);
  }
  return s;
}

// 第五阶段复用 treeShape(居中)，延迟自下而上逐层重织
export const STAGE_ORDER = ['intro', 'tree', 'name', 'nebula', 'happy'];
export const STAGE_TEXT = {
  intro: ['圣诞星正在降临…', ''],
  tree: ['✦ 圣诞树已点亮 ✦', '向右滑动手掌 · 显现名字'],
  name: ['✦ 李雨锌 · 接受圣诞树的能量 ✦', '五指张开 · 化作星云'],
  nebula: ['✦ 银白星云 · 星河绽放 ✦', '手指轻捏 · 凝聚祝福'],
  happy: ['✦ 天天开心 ✦', '握拳 · 圣诞树重组'],
};
