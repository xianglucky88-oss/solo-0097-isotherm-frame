# 封口传播链核实

本模块把连拍原片按封口坐标对齐为“标记 × 刻”的冷热/失效证据，再求解同一标记全链只使用一个转热刻的传播链。

## 运行验收

```sh
node tools/seal-chain-check.js
npm run check          # 原有温纹读片台检查 + 封口链验收
node tools/chain-cli.js acceptance
npm run build && npm start
# 浏览器打开 http://127.0.0.1:4173/chain.html
```

示例工单 JSON 在 `examples/`：

- `a-three-marker-conflict.json`：验收一，三格最短冲突。
- `b-unique-1-2-5.json`：验收二修改版，唯一链 `1 → 2 → 5`。
- `c-two-joint-chains.json`：验收三，两条联合链与候选共存查询。

分析任意工单：

```sh
node tools/chain-cli.js analyze examples/c-two-joint-chains.json
node tools/chain-cli.js analyze examples/c-two-joint-chains.json --json
node tools/chain-cli.js pair examples/c-two-joint-chains.json \
  '[{"markerIndex":1,"time":2},{"markerIndex":2,"time":6}]'
node tools/chain-cli.js point 2 4 examples/c-two-joint-chains.json
```

## 工单输入

```json
{
  "threshold": 100,
  "clock": { "start": 0, "end": 6 },
  "markers": [
    { "id": "M1", "x": 3, "y": 0 },
    { "id": "M2", "x": 7, "y": 0 },
    { "id": "M3", "x": 11, "y": 0 }
  ],
  "segments": [[1, 2], [1, 4]],
  "frames": [
    {
      "time": 0,
      "origin": { "x": 0, "y": 0 },
      "width": 12,
      "height": 1,
      "values": [20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20],
      "invalid": [],
      "calibration": { "gain": 1, "bias": 0, "saturation": [0, 4095] }
    }
  ]
}
```

约定：

- `markers` 按传播方向排列，长度 2–12，坐标互不相同；`x/y` 是封口坐标中的整数格。
- `segments` 长度为标记数减一；每项是该段允许的延迟刻数集合，如 `[1, 3]`。也接受 `{ "allowed": [1, 3] }` 或 `{ "min": 1, "max": 3 }`。
- `clock` 的刻号为整数 `0–32`；未列入 `frames` 的时钟槽位记为缺拍。
- 每张原片的 `origin` 是该片像素 `(0,0)` 对应的封口整数格。标记片内坐标为 `marker - origin`。
- `values` 是行优先原始码，`null` 为缺测；`invalid` 是片内 `[x,y]` 遮罩点。
- 温度为 `raw * gain + bias`；`temperature >= threshold` 判热，因此等阈算热。量程端点、遮罩、缺测均为失效，不作证。

## 判读规则

1. 对每个标记，所有冷证时刻都必须早于转热刻，所有热证时刻都必须不晚于转热刻。
2. 因而证据候选域为 `[最后冷证时刻 + 1, 最早热证时刻]`；中间的失效、出画、缺拍槽不缩小候选域。
3. 每段延迟 `tau[i+1] - tau[i]` 必须属于该段允许集合；整条链中每个标记只取一个 `tau`。
4. 枚举全部联合链，并汇总每个标记和每段延迟在所有可行链中的取值。
5. 仅当联合链唯一且每个标记都有冷端、热端有效证据时，报告 `confirmed`（确定链）。
6. 有多条联合链或证据端点不足时，报告 `proof`（校样），列出全部链、候选值、补拍要求和扣合格稿标记。
7. 无联合解或原片冷热矛盾时，报告 `diagnostic`（诊样），在所有连续标记子区间中找长度最短的无解段；同长取起始序号靠前。
8. `queryMarkerCoexistence(input, selection)` 可锁定两个标记的候选刻，判断是否存在满足全链约束的完整补全。
9. `inspectMarkerTime(report, markerIndex, time)` 返回片内坐标、原点、原始码、换算温度、冷热/失效/出画/缺拍注解。

## 题目验收结果

### 验收一：第 0–5 刻

标记封口 x=3、7、11；原片横向原点依次 `0,1,2,0,1,2`。

- M1：t=0 冷，t=1 起热，候选 `{1}`。
- M2：t=0、1 冷，t=2 遮罩失效，t=3 起热，证据候选 `{2,3}`。
- M3：t=0–3 冷，t=4 起热，候选 `{4}`。
- 两段允许延迟均为 `{1,3}`。
- 相邻边分别有解：M1→M2 取 `1→2`（d=1）；M2→M3 取 `3→4`（d=1）。
- 共享 M2 不能同时取 2 和 3，故整链无解；最短连续冲突段为三个标记整链。
- 点查 M2@t2 显示片内 `(5,0)`、遮罩失效。

### 验收二：第三格改为第 5 刻才热

- M3 候选变为 `{5}`。
- 分段约束迫使 M2 取 `2`：第一条边 `1→2` 延迟 1；第二条边 `2→5` 延迟 3。
- 唯一完整链：`1 → 2 → 5`，延迟 `[1,3]`。
- M2 在第 2 刻的原片仍为遮罩失效；该刻是由相邻有效冷/热证据和延迟约束推出的转热刻，点查仍如实显示失效。

### 验收三：第 0–6 刻

- M1 候选 `{1}`。
- M2 同前，候选 `{2,3}`。
- M3：t≤3 冷，t=4 遮罩失效，t=5 量程失效，t=6 热；原始证据候选 `{4,5,6}`。
- 首段允许 `{1,2}`，末段允许 `{1,4}`；全局约束排除 t=5，得到全链方案：
  - `[1,2,6]`，延迟 `[1,4]`；
  - `[1,3,4]`，延迟 `[2,1]`。
- 选择 M2=2、M3=6 的候选查询返回完整链 `[1,2,6]` 及原拍证据。
- 保持 M2=2 而把 M3 改选 4：直接延迟为 2，不在末段 `{1,4}`，不能同链。
- 查询 M2=3、M3=4 可得到另一条完整链 `[1,3,4]`；点查 M3@t4 仍显示片内 `(10,0)` 遮罩失效，M3@t5 显示片内 `(9,0)` 量程失效。
