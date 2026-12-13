# M1B 测量数据

本次交付只使用 [0.2.0](0.2.0/) 的记录。构建、分辨率、运行条件与控制台验证方式见 [验收记录](../M1B.md)。用 `npm.cmd run benchmark:check` 可以重新核对原始帧和十次重试。

| 文件 | 含义 |
| --- | --- |
| [environment.json](0.2.0/environment.json) | 被测 HTML 的 SHA-256、浏览器、GPU、CPU、刷新率及时间参数 |
| [summary.json](0.2.0/summary.json) | 每轮分别统计的数值。名称依次为场景、画质、轮次 |
| `*.json.gz` | Node zlib 压缩的原始记录。JSON 中 columns 与 rows 对应，events 保留特写触发的完整事件链，含预热 |
| [retry.json](0.2.0/retry.json) | 浏览器实测。base 为第一次特写后重试，rows 为十组特写期间与回到开局的对照，pair 为双人结果 |
| [presentation.json](0.2.0/presentation.json) | 补充验证。light 为双人特写平均画面明暗变化，heap 为固定负载下每 5 次重试的内存检查 |

## 逐帧字段

- 时间和仿真。elapsedMs 是采样起点后的毫秒数，frameMs 为两次 requestAnimationFrame 时间戳之差，steps 是当前帧处理的逻辑步数，debt 是本帧追赶后未处理的整步数。起点帧仅记作参考，第一条有效间隔从起点计时。
- 路径和负载。pathMs 计入 13 人预设路点插值与步态更新的主线程耗时，不含显示帧矩阵上传。branches 为当步处于分支的角色数。actors 是场景角色数，active 与 bodies 分别记录活跃及总动态刚体。全图与改道场景均采用动画驱动，只在特写启用刚体。
- 绘制。calls 包括阴影和主视图，staticCalls 仅计咖啡馆、铃、地板、网格和接影平面，triangles 为渲染三角形总数。particles 为本帧可见碎片实例数。geometries 与 textures 来自 Three.js 渲染器内存统计。
- 阶段。phase 为 0 表示常态，1 为特写切入，2 为特写内，3 为切回。entry 和 exit 是对应边界及其后一个间隔的最大值。特写场景循环包含进区之前的行走和自动重开。关键逻辑一经结算即冻结。
- 汇总。FPS 按总帧数除以实际秒数，百分位使用最近秩法。stepPeak 记录单帧最多处理的步数，cumulativeDebt 累加每帧结束时的剩余整步数。当前时钟每帧处理完所有到期逻辑步，欠步为零时仍可能有长帧，请一并查看 max 和 over50。

## 调试批次

按项目文件保留要求，两个中止批次单独保留。[m1b](m1b/) 在发现姿态残留后停止，[m1b-final](m1b-final/) 在发现低画质的旧阴影贴图后停止。两者均未纳入 0.2.0 基线。
