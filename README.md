# FROSTLIGHT｜银白圣诞魔法粒子互动秀

一场电影级的 Three.js 圣诞魔法粒子表演：圣诞星降临湖面、银白粒子螺旋织成圣诞树，
树持续向右侧的「李雨锌」输送能量，随后树、星星与名字共同消散成星云，
星云凝聚成「天天开心」，最后握拳重组为圣诞树。同一套粒子系统在所有形态间连续变形，
无瞬移、无硬切。支持 MediaPipe 手势识别，也可用按钮 / 键盘完整演示。

## 项目结构

```
frostlight/
├── index.html          # 页面入口（importmap 加载 Three.js）
├── README.md
├── css/
│   └── style.css       # HUD / 按钮 / 摄像头小窗样式
├── js/
│   ├── main.js         # 状态机、开场时间轴、镜头运镜、声音、交互
│   ├── particles.js    # 主粒子系统（BufferGeometry + ShaderMaterial，弹簧变形）
│   ├── effects.js      # 湖面着色器、雪山、飘雪、流星、圣诞星、能量流、倒影
│   ├── gestures.js     # MediaPipe Hand Landmarker 手势识别
│   └── scenes.js       # 五阶段形态生成（树 / 名字 / 星云 / 祝福文字采样）
└── assets/             # 预留素材目录
```

全部使用相对路径，Three.js 与 MediaPipe 通过 CDN 加载，无需构建工具。

## 本地运行

因为使用了 ES Module 与摄像头 API，请通过本地服务器打开（不要直接双击 `index.html`）：

```bash
cd frostlight
python3 -m http.server 8000
# 浏览器打开 http://localhost:8000
```

或使用 VS Code 的 Live Server 插件。

## 上传到 GitHub 并启用 GitHub Pages

1. 在 GitHub 新建一个仓库（例如 `frostlight`），不要勾选自动生成 README。
2. 在项目目录执行：

   ```bash
   git init
   git add .
   git commit -m "FROSTLIGHT 圣诞魔法粒子互动秀"
   git branch -M main
   git remote add origin https://github.com/<你的用户名>/frostlight.git
   git push -u origin main
   ```

3. 打开仓库的 **Settings → Pages**。
4. **Source** 选择 `Deploy from a branch`，Branch 选择 `main`、目录选择 `/ (root)`，点击 Save。
5. 等待约 1 分钟，页面会给出访问地址：
   `https://<你的用户名>.github.io/frostlight/`
6. GitHub Pages 默认是 HTTPS，摄像头手势可以直接使用。

## 开启摄像头与手势

1. 用 HTTPS 地址（或 localhost）打开页面。
2. 点击底部「开启手势」，在浏览器弹窗中允许摄像头。
3. 右上角小窗只显示黑白手骨架，不显示你的真实画面；识别在本机完成，不上传。
4. 若授权失败，页面会给出提示，底部按钮和键盘仍可走完五阶段。

| 手势 | 效果 |
| --- | --- |
| 向右滑动手掌 | 圣诞树向右侧「李雨锌」输送能量，名字显现 |
| 五指完全张开 | 树、圣诞星、名字共同消散成银白星云 |
| 手指轻捏 | 星云凝聚成「天天开心」 |
| 握拳 | 祝福消散，圣诞树与圣诞星重新汇聚 |

识别规则：手势需稳定约 300ms 才触发；同一手势持续保持只触发一次；
手短暂离开镜头不会重置；提前做出的下一个手势会在过渡节点自动衔接。

键盘兜底：`→` 名字、`空格` 星云、`P` 轻捏、`F` 握拳。
拖动鼠标 / 手指可轻微旋转视角。声音默认关闭，点「🔇 声音」开启合成铃音与能量声。

## 调整参数

- **粒子数量**：`js/main.js` 顶部 `CONFIG.particleCount`
  （默认按设备性能在 12000–24000 间自适应；改成固定数字即可，例如 `20000`）。
- **过渡速度**：`CONFIG.morphSpeed`，大于 1 更快、小于 1 更慢。
- **颜色**：`js/scenes.js` 顶部的 `SILVER / ICE / MOON / GOLD` 四组 RGB，
  以及 `pickColor()` 中的比例（金色占比默认约 3.5%）。
- **布局**：`js/scenes.js` 的 `LAYOUT`（树与名字的横向位置、树高、湖面高度）。
- **手势灵敏度**：`js/gestures.js` 中 `classifyHand()` 的距离阈值，
  以及稳定时间 300ms、冷却 900ms、右滑阈值 0.06。
- **镜头**：`js/main.js` 的 `CAMERA` 表（各阶段机位与注视点）。

## 兼容性

- 桌面与手机横屏均可运行；竖屏会自动拉远镜头，保证树左、名字右横向完整入画。
- 需要支持 WebGL2 的现代浏览器（Chrome / Edge / Safari 近年版本）。
- 粒子数与像素比按设备性能自适应，低端机自动降载。
