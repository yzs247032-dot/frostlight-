// gestures.js — MediaPipe Hand Landmarker 手势识别
// 右滑 / 五指张开 / 轻捏 / 握拳；稳定约 300ms 触发、同手势只触发一次、
// 冷却防误触、手部丢失保留状态。摄像头小窗只画黑白骨架，不显示真实画面。

const TASKS_VISION = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const WASM = TASKS_VISION + '/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17],
];

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

export function classifyHand(p) {
  const wrist = p[0];
  const tips = [8, 12, 16, 20];
  const openCount = tips.filter(i => dist(p[i], wrist) > 0.23).length;
  const pinch = dist(p[4], p[8]) < 0.055;
  const fist = openCount <= 1 && dist(p[8], wrist) < 0.2;
  if (fist) return 'fist';
  if (pinch) return 'pinch';
  if (openCount >= 4) return 'open';
  return 'neutral';
}

export class GestureController {
  // onGesture(name): 'swipe' | 'open' | 'pinch' | 'fist'
  constructor({ video, canvas, label, onGesture, onError }) {
    this.video = video;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.label = label;
    this.onGesture = onGesture;
    this.onError = onError;
    this.landmarker = null;
    this.stream = null;
    this.running = false;
    this.candidate = '';
    this.candidateSince = 0;
    this.lastFired = '';       // 同一手势持续保持只触发一次
    this.lastFireTime = 0;
    this.lastX = null;
    this.lastSwipeTime = 0;
    this.lostFrames = 0;
  }

  async start() {
    if (this.running) return true;
    try {
      const vision = await import(TASKS_VISION);
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM);
      this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      this.video.srcObject = this.stream;
      await this.video.play();
      this.running = true;
      this.label.textContent = '手势识别中';
      return true;
    } catch (err) {
      console.error('[FROSTLIGHT] 摄像头/手势模型启动失败', err);
      this.onError?.(err);
      return false;
    }
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
  }

  drawSkeleton(p) {
    const { ctx, canvas } = this;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!p) {
      ctx.strokeStyle = 'rgba(200,230,255,.4)';
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(canvas.width / 2, canvas.height / 2, 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }
    ctx.lineCap = 'round';
    for (const [a, b] of CONNECTIONS) {
      ctx.strokeStyle = 'rgba(190,225,255,.55)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(p[a].x * canvas.width, p[a].y * canvas.height);
      ctx.lineTo(p[b].x * canvas.width, p[b].y * canvas.height);
      ctx.stroke();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(p[a].x * canvas.width, p[a].y * canvas.height);
      ctx.lineTo(p[b].x * canvas.width, p[b].y * canvas.height);
      ctx.stroke();
    }
    p.forEach((pt, i) => {
      const tip = [4, 8, 12, 16, 20].includes(i);
      ctx.fillStyle = tip ? '#fff' : '#cfe8ff';
      ctx.beginPath();
      ctx.arc(pt.x * canvas.width, pt.y * canvas.height, tip ? 3.2 : 2.2, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // 每帧调用（main 的动画循环里）
  update(now) {
    if (!this.running || !this.landmarker || this.video.readyState < 2) return;
    let result;
    try {
      result = this.landmarker.detectForVideo(this.video, now);
    } catch {
      return;
    }
    const p = result.landmarks?.[0];
    this.drawSkeleton(p || null);
    if (!p) {
      // 手部短暂离开：保留当前状态，不重置
      this.lostFrames++;
      if (this.lostFrames > 45) { this.candidate = ''; this.lastX = null; }
      return;
    }
    this.lostFrames = 0;

    // 向右滑动（镜像坐标：手腕 x 减小 = 画面中向右）
    const x = p[0].x;
    if (this.lastX !== null) {
      const dx = this.lastX - x;
      if (dx > 0.06 && now - this.lastSwipeTime > 1800 && now - this.lastFireTime > 900) {
        this.lastSwipeTime = now;
        this.lastFireTime = now;
        this.label.textContent = '→ 向右滑动';
        this.onGesture('swipe');
      }
    }
    this.lastX = x;

    const g = classifyHand(p);
    if (g !== this.candidate) {
      this.candidate = g;
      this.candidateSince = now;
      if (g === 'neutral') this.lastFired = '';
      return;
    }
    // 稳定约 300ms 才触发；同一手势持续保持只触发一次；冷却 900ms
    if (g === 'neutral' || g === this.lastFired) return;
    if (now - this.candidateSince < 300) return;
    if (now - this.lastFireTime < 900) return;
    this.lastFired = g;
    this.lastFireTime = now;
    this.label.textContent = { open: '✋ 五指张开', pinch: '🤏 轻捏', fist: '✊ 握拳' }[g] || '手势识别中';
    this.onGesture(g);
  }
}
