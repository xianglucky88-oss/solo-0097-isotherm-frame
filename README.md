# 深槽反光温场判读台

面向最多 64 格深槽热像的相容温场反演与挡片重拍判读。原生 JavaScript ES Modules，无运行时第三方依赖；构建和静态服务只使用 Node.js 自带模块。

## 运行

```sh
npm run build
npm start
```

打开 `http://127.0.0.1:4173`。端口可用 `PORT=4180 npm start` 调整。首页即新的深槽反光工作台，会自动载入题目中的双格验收样例（甲实测亮度 8，乙缺测，仅乙→甲反射比例 1/2，相机可量 [4,14]，阈值 5）。

旧版“温纹读片台”仍保留在构建后的 `/thermal-reader.html`，其原有检查不变。

## 验收结论

内置样例和 `node tools/reflection-check.js` 验证：

- 甲壁温范围为 `[5, 7]`，下界等于阈值 5，签 **热**。
- 甲乙合一测区平均壁温为 `[4.5, 5.5]`，跨越阈值 5，结论为 **待补证**。
- 勾选关闭乙→甲通路模拟挡片后，甲装后亮度为 `[5, 7]`、变化为 `[-3, -1]`，原相机档下始终可量。
- 乙装后亮度为 `[2, 6]`，但装前后均为自身发光，变化恒为 `[0, 0]`；重拍可能低端饱和，也可能可量，归类为“随温场可能越界”。
- 将甲实测亮度改为 14 后，在甲 `[0,10]`、乙 `[2,6]` 和反射 `1/2` 下，甲最大相容亮度为 `10 + 0.5×6 = 13`，全片无解并 **扣签**。

`npm run check` 会先运行旧版十个工作流检查，再运行深槽反光验收和循环反射附加测试；也可单独运行：

```sh
npm run check:reflection
node tools/reflection-check.js
node tools/check.js reflection
```

`npm test` 与 `npm run check` 会运行旧版十个工作流检查和深槽反光验收/附加测试。也可用 CLI 读取任意工单：

```sh
node tools/reflection-cli.js examples/deep-groove-two-cell.json --closed B-to-A
```

## 工单 JSON 要点

```json
{
  "schema": "deep-groove-reflection/v1",
  "threshold": 5,
  "camera": [4, 14],
  "grid": { "rows": 1, "cols": 2 },
  "calibration": { "slope": 1, "intercept": 0 },
  "cells": [
    { "id": "甲", "row": 0, "col": 0, "temperatureRange": [0, 10],
      "observation": { "kind": "exact", "value": 8 } },
    { "id": "乙", "row": 0, "col": 1, "temperatureRange": [2, 6],
      "observation": { "kind": "missing" } }
  ],
  "reflections": [
    { "id": "B-to-A", "from": "乙", "to": "甲", "ratio": 0.5 }
  ],
  "region": { "id": "zone", "name": "甲乙合一测区", "cells": ["甲", "乙"] },
  "shutter": { "closedPaths": ["B-to-A"] }
}
```

观测支持：

- 有效亮度范围：`{ "kind": "range", "min": 4, "max": 8 }`，精确实测可写 `{ "kind": "exact", "value": 8 }`。
- 低端饱和：`{ "kind": "low-saturation", "bound": 4 }`，只施加 `y ≤ bound`。
- 高端饱和：`{ "kind": "high-saturation", "bound": 14 }`，只施加 `y ≥ bound`。
- 缺测：`{ "kind": "missing" }`；遮罩：`{ "kind": "masked" }`。二者不提供观测约束，但仍作为反射节点参与多程传递。

反射矩阵按接收格组织：`y_i = e_i + Σ_j R_ij y_j`，其中 `R_ij` 是来源格 `j` 到接收格 `i` 的比例。每条登记通路均为非负，每个接收格入反射比例之和必须小于 1；程序用 `(I-R)⁻¹` 计算无限多程传递后的线性算子。

## 计算与交付

`domain/reflection.js` 是纯领域模块：

- `normalizeOrder(input)`：校验最多 64 格、区间、标定、观测、反射图和测区。
- `analyzeOrder(input, { closedPaths })`：在装前全通路约束形成的同一相容温场集合上，用内置两阶段单纯形求各格壁温、装前亮度、装后亮度和逐格变化的精确区间。
- `classifyRange(range, threshold)`：热 / 冷 / 待补证。
- `classifyReshootRange(range, camera)`：始终可量 / 必然低端饱和 / 必然高端饱和 / 随温场可能越界。
- `buildDownloadReport(result)` 与 `buildCsvReport(result)`：生成保留全部区间、重拍状态和测区结论的下载内容。

页面提供“壁温区间 / 装后亮度 / 逐格变化”切换、通路关闭复选框、JSON 导入与编辑、JSON/CSV 下载，以及内置验收清单。

## 旧版工程

原有“温纹读片台”的规格、素材和检查仍见 [PROJECT_SPEC.md](PROJECT_SPEC.md)；其入口已移至 `thermal-reader.html`，`npm run check:legacy` 只运行旧工作流检查。
