# Node Factory · 原创工业像素图标资源包 V1.0

本套素材采用复古像素沙盒与工业机械美术方向，为项目原创设计，不复刻其他游戏的具体资产。

## 内容

- icons/ores：12 种矿石，透明 PNG 与无损 WebP。
- icons/buildings：4 种原批准建筑图标，透明 PNG 与无损 WebP。
- animations/<building>/working.gif：独立透明循环工作动画（8 帧，每帧 180ms，总循环 1.44s）。
- animations/<building>/working.webp：对应的无损动画 WebP。
- animations/<building>/working-strip.png：横排 8 帧精灵条，2048×256。
- animations/<building>/frames：8 个独立透明 PNG 帧。
- animations/<building>/still.png：该工作动画的首帧静态版，与对应动画对齐；不是重新设计的熄火/停机外观。
- previews：原始批准图标合集。
- asset-map.json：资源 ID 与路径，供项目定义注册表读取。

静态图标及三座动画建筑的帧输出统一为 256×256，四周透明，保留原图的像素质感。
三个支持动画的建筑，其原始静态图标与工作动画来源于不同的生成结果，细部及轮廓可能略有差别，建议需要无缝切换的画布节点使用 animationStill 和 workingStrip/workingWebp 组合；批准的静态图标可用于工具栏、库存列表和建造菜单。

## 三个建筑的动画方向

- mining_drill：钻头机械工作。
- smelter：炉火和热光变化。
- assembler：机械臂和组装机构活动。
仓库（storage）只使用批准的静态 PNG / WebP，不提供工作动画。

## React Flow 接入建议

将资源目录放进前端 public/assets/factory/。使用 asset-map.json 查找资源（生产构建可将 JSON 导入为模块或一次性加载）。
仅在具有 animated: true 的设备处于实际加工/采集状态时播放工作动画；缺料、阻塞或暂停时使用 still.png，仓库始终显示 approvedStatic 或 approvedStaticWebp。图标动画只是表现层，不能驱动生产 Tick。

用横排精灵条实现固定帧率（示例以 72×72 画布显示尺寸为例）：

```css
.building-sprite {
  width: 72px;
  height: 72px;
  background-size: 576px 72px;
  image-rendering: pixelated;
}
.building-sprite.is-working {
  animation: factory-work 1.44s steps(8) infinite;
}
@keyframes factory-work {
  from { background-position: 0 0; }
  to { background-position: -576px 0; }
}
```

没有 is-working 类时显示精灵条第 1 帧，或按业务状态切换至静态图片。配合 prefers-reduced-motion 禁用动画。此包没有改动现有游戏设计文档或实现游戏代码。
