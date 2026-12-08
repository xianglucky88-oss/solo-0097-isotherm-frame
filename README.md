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

## 往返线扫签样

点击“载入往返线扫样例”，或导入 `kind: "round-trip-line-scan-signoff"` 的 JSON，可使用新增的往返线扫签样模式；普通 `version: 1` 单张温图仍按原工作流签读和下载。

线扫素材的核心字段为：

- `workOrder`：`id`、`minHotCells`（工单下限格数）、`threshold`、`gainRange`、`biasRange`、`saturation`。增益必须为正，且每趟增益/截距须落在工单闭范围内。
- `material`：`columns`、`rows`，以及长度为 `rows + 1` 的 `rowBounds`；第 `y` 个材料行对应半开区间 `[rowBounds[y], rowBounds[y + 1])`。
- `region`：矩形测区 `{ x, y, width, height }`，坐标以材料格为准。
- `passes`：往返趟次，含 `id`、`order`、`direction`（`1` 正向、`-1` 反向）、共用 `gain`、`bias`。
- `exposures`：每条曝光登记 `passId`、全局 `order`、趟内 `sequence`、`encoderStart`、`encoderEnd` 和长度等于材料列数的 `samples`；编码器跨度必须完整落在同一材料行。
- `scales`：候选相容温标，每个温标含线性 `gain`、`bias`、`threshold`；`references` 给出参考原码及其温度闭区间，也可用 `referenceRows`/曝光 `referenceTemperatureRange` 声明测区内非热参考行。

引擎每次只枚举一个趟次，并为每个材料行至多选择一条完整曝光；按趟次方向与时序检查过行顺序。原缺测、遮罩、量程外规则继续生效。热片在矩形测区内按材料四邻连通，缺行或无效像素不能跨接；热片成员必须在该组全部相容温标下过阈。选择先最大化合格热片格数，再按趟次原序、热片行总绝对位移、材料格清单与各行曝光原序、所选整行曝光数、全部曝光原序排序。

命令行可直接处理素材并写出结果：

```sh
npm run line:check
node tools/line-signoff.js /path/to/line-signoff.json /path/to/output
node tools/line-signoff.js --sample /tmp/line-signoff-output
```

页面和 CLI 均下载签样 JSON、所选曝光 CSV、相容温标 CSV、热片清单 CSV 与材料格签样 SVG。

`npm run check` 使用仓库自带素材运行全部工作流，并额外运行往返线扫签样检查。单项检查命令和输入边界见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。
