# Node Factory V1.0 · 完整项目设计与资源交付包

本包汇总本轮已确定的产品方案、技术架构和已通过审核的原创像素图标及工作动画，供最终方案确认和后续开发使用。

## 阅读顺序

1. docs/Node-Factory-V1.0-Design.md：完整产品和技术设计、界面方案、资源体系、生产规则、数据模型、云存储、账号认证、API、安全、性能、验收标准与建议开发先后依赖。
2. assets/README.md：素材目录、规格、工作动画及 React Flow 接入说明。
3. assets/asset-map.json：静态素材和动画资产映射，以实际文件路径为准。

4. ui/UI-Design-Spec-v1.0.md：高保真设计规范（待确认），四张 PNG 对应登录、主画布、建筑详情和配方选择。ui/preview.html 为静态 HTML 视觉参考，参数 ?view=login、overview、detail、recipe 查看各页。PNG 为主要视觉基准，HTML 尚未进行浏览器实测。

## 核心规格

- Web 2D 无限画布，React Flow 自定义节点，独立数值模拟引擎。
- 12 类矿产，23 个永久固定的聚合矿区，59 个虚拟矿脉。
- 每个账号唯一永久地图，首次认证完成自动进入，禁止重新生成地图。
- 4 种可建造建筑、19 项加工配方、即时生产及仓储状态。
- Turso 保存账号、地图布局及存档索引；七牛云 Kodo 私有空间保存动态进度快照。
- 单账号密码认证、多设备云存档、并发版本检查。
- 12 种矿石 + 4 种建筑静态图标，采矿机/冶炼炉/组装机三组工作动画；仓库无动画。
- V1 自由建造，不实现复杂电力、战斗、实体运输或科技树。

## 文件结构

```text
Node-Factory-V1.0-Delivery/
  README.md
  docs/
    Node-Factory-V1.0-Design.md
  ui/
    UI-Design-Spec-v1.0.md
    01-Login.png
    02-Factory-Canvas.png
    03-Building-Inspector.png
    04-Recipe-Selection.png
    preview.html
  assets/
    README.md
    asset-map.json
    icons/
      ores/
      buildings/
    animations/
      mining_drill/
      smelter/
      assembler/
    previews/
      approved-icon-sheet.png
```

素材可将 assets/ 对应内容复制至代码项目 public/assets/factory/，使用 asset-map.json 的相对路径引用。src 目录、前后端源码以及部署资源不在本交付范围内。

## 安全注意事项

账号名已写入设计文档。真实初始密码及 Turso、Kodo 服务凭据必须由部署人员通过服务端私密环境变量传入，不能写进项目代码、客户端或压缩包。V1 建议首次认证后强制修改弱初始密码。没有实际创建数据库、Kodo 桶或用户账号。

## 交付状态

设计及静态图标、动画资源已汇总，动画与静态原稿细节存在轻微差异，仓库仅静图。美术风格和产品核心交互已在讨论中确定，已补齐高保真页面与 UI 规范，具体 UI 色值、字体、Logo 和设计页面仍待正式确认；数值是原型平衡参数。此包不包含可运行游戏或完整逐文件开发实施计划，后续通过设计批准后可生成 Codex 执行计划。
