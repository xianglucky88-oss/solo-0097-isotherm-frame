# 温纹读片台

读取标定过或配有线性标定的热图采样矩阵，把坏像素、过量程和低覆盖率保留为无效，按区域热带连通性和面积判读，输出温度证据像素图与区域读数。

## 运行

使用 Node.js 20 或以上版本及现代浏览器。项目使用原生 JavaScript ES Modules，构建和静态服务只调用 Node.js 自带模块。可在 Linux 上离线运行。

```sh
npm run build
npm run check
npm start
```

打开 `http://127.0.0.1:4173`。端口可用 `PORT=4180 npm start` 调整。首页会自动载入完整示例，素材 JSON 可直接编辑，或者从本地导入。

载入温度采样，复核标定和有效性。切换区域、热域或像素诊查，再比较两个阈值和下载温图。显示色标可通过编辑素材调整。

- 输入为 `version: 1` 的 JSON，包含行优先采样矩阵、有效原码量程、增益、截距、坏点、主阈值和对照阈值、显示色标和矩形测区。
- 输出包括温图 PNG、热域轮廓预览与测量表 JSON。
- `domain/` 负责领域运算和领域结果，`ui/` 负责页面交互及展示，`tools/` 用于构建、本地静态服务和生产工作流检查。

`npm run check` 使用仓库自带素材运行全部工作流。独立测试套件留待后续维护。单项检查命令和输入边界见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。

## 封口传播链核实

仓库另含封口试片连拍传播链引擎：按原片原点、标定、遮罩、量程和共同热阈判读标记冷热，枚举全链转热刻与分段延迟，处理候选刻共存、缺拍/出画/失效、补拍提示和最短连续冲突段。

```sh
npm run chain
node tools/chain-cli.js acceptance
npm run build && npm start
# 打开 http://127.0.0.1:4173/chain.html
```

输入 schema、API 和三组题目验收结果见 [SEAL_CHAIN.md](SEAL_CHAIN.md)，示例 JSON 位于 `examples/`。
