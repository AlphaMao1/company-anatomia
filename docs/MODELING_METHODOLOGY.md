# Company Anatomia 商业物理建模方法论白皮书

**简体中文** | **[English Version →](MODELING_METHODOLOGY.en.md)** · **[返回仓库首页 →](../README.md)**

> **核心命题**：面对火箭、茶饮连锁、双边电商平台、企业级 SaaS、AI 基础模型 API 或金融清算网络等截然不同的商业物种，建模引擎绝不能把行业写死成固定模板，而必须提供一套**可执行、可检验、可组合的商业物理抽象方法论**，把“无形的业务”转化为守恒、可解剖、可推演的工程机构。

---

## 一、为什么“按行业写模板”必然失败？

传统可视化研究工具常见的死路是：为火箭写一套航天组件，为奶茶写一套门店组件，遇到电商平台、云计算或 B2B 软件时无从下手，只能退化成干瘪的柱状图，或者在 3D 画布里堆几个廉价单色 `BoxGeometry` 积木敷衍了事。

本质上，商业世界并没有“硬科技”与“纯软件”的绝对鸿沟，只有三种物理媒介形态（`BusinessMedium`）：

1. **`atoms`（纯原子媒介）**：价值由物质质量、物理位移、工业产能与空间点位直接承载（如商业航天、半导体制造、能源基础设施、现制茶饮供应链）。
2. **`bits`（纯比特媒介）**：价值表现为软件订阅席位、API Token 吞吐或信息撮合，但底层依然运行在守恒的物理算力/电力或契约队列载体之上（如企业级 SaaS、AI MaaS、支付清算网络）。
3. **`hybrid_atoms_bits`（原子 × 比特双栖媒介）**：同时耦合软件货币化引擎与重资产基础设施（如双边电商 + 菜鸟物流 + 液冷智算云的阿里巴巴，或火箭运载 + 星链软件订阅 + 智算中心的 SpaceX）。

---

## 二、商业物理具象化四定律（可执行引擎内核：`src/methodology/physicalizationEngine.ts`）

Company Anatomia 将方法论直接编码进 TypeScript 核心引擎，并可通过 `deriveCompanyMethodologyBlueprint(compiledPack, lang)` 对任意标准化 `CompanyPack` 执行运行时自动反演与审计。

### 定律一 · 物理载体与守恒硬瓶颈锚定（Physical Substrate & Bottleneck Anchor）

> **原则**：不存在没有物理或契约载体的商业模式。找不到守恒载体，就无法设定上限，也无法写出闭合的三表方程。

引擎内置七大跨行业基础物理/契约载体字典（`PHYSICAL_SUBSTRATE_CATALOG`）：

| 载体 ID | 适用商业形态 | 典型计量单位 | 真实硬瓶颈（物理/契约约束） |
| :--- | :--- | :--- | :--- |
| `kg_orbital_payload` | 商业航天 / 轨道基础设施 | `kg / 次`、`吨 / 年` | 发射工位周转、复用整备周期、近地轨道频轨窗口 |
| `sqm_retail_footprint` | 连锁零售 / 餐饮供应链 | `店`、`杯 / 店·日` | 商圈点位饱和度、加盟商回本周期、央厨冷链半径 |
| `mw_liquid_compute` | 云计算 / AI 智算中心 | `MW`、`卡集群` | 变电站审批电力容量、液冷机房 PUE、高端 GPU 交期与 6 年服务器折旧寿命 |
| `million_inference_tokens` | AI 大模型 API / MaaS | `百万 Token` | 单位集群吞吐利用率、显存带宽、单 Token 算力折旧与电耗成本 |
| `hundred_ccy_cleared_gmv` | 双边电商平台 / 交易市场 | `百元 GMV` | 平台支付清算 GMV 总盘、货币化 Take-Rate 截留闸门与商家 ROI 容忍上限 |
| `enterprise_seat_cohort` | B2B SaaS / 企业软件 | `年度席位 / 客户队列` | 新签获客成本（CAC）、年度净留存率（NRR）、老客流失与增购曲线 |
| `fulfillment_parcel_flow` | 物流履约 / 即时配送网络 | `单 / 日`、`万包裹` | 分拨枢纽峰值吞吐、末端干线装载率、单票履约边际成本 |

### 定律二 · 十的次方尺度阶梯（Powers-of-Ten Scale Ladder）

任何一家企业，无论有形或无形，都必须沿着五个严格嵌套的量级阶梯完成数学与空间对齐：

1. **`10⁰` 最小经济原子（S6 Unit Atom）**：最小不可再分的收支单元。
   - *有形实例*：1 枚火箭单次发射成本 BOM / 1 杯现制饮品原料与包材账本。
   - *无形实例*：100 元电商成交 GMV 的货币化漏斗（客户管理费 CMR → 补贴返佣 → 算力分摊 → 净贡献），或 100 万 AI 推理 Token 的电耗 + 服务器折旧 + 净毛利切片，或 1 个企业 SaaS 席位月度托管成本与订阅毛利。
2. **`10⁵` 单体盈利细胞（S6/S5 Cellular Unit）**：由最小原子封装而成的可复制盈利单元（1 座 100MW 智算数据中心、1 家标准化加盟门店、1 个年度新增企业客户队列），核心考察**前期资本投入 / CAC 与现金回本周期**。
3. **`10⁸` 多批次存量与留存池（S5 Scaling & Vintage Pools）**：企业规模化的本质不是“线性乘以 N”，而是新老批次在时间轴上叠加。引擎通过原生 `vintage()` 算子刻画两类核心存量：
   - *重资产折旧池*：如阿里巴巴 3,800 亿 AI 算力 CapEx 按 6 年服务器折旧曲线逐年计提折旧，或星链卫星按 5 年在轨寿命梯次更替。
   - *无形客户留存队列（Cohort）*：如 SaaS 每年新签 ARR 批次按 NRR 曲线衰减或扩张，并通过 `lag()` 算子反映研发/投放对后续财年收入的滞后反馈。
4. **`S4` 合并报表守恒边界与表外指标隔离（GAAP Boundary & Off-Statement Quarantine）**：
   - 双边电商与金融平台最容易犯的建模错误是**把 GMV / 交易流水混入会计营收**。方法论强制在 S4 桑基图中用虚线卡片隔离所有表外运营口径（如 `8.15 万亿生态 GMV`、`合同积压 Backlog`、`ARR 净新增`），而合并桑基主干严格只流转经会计准则确认的收入与成本，分部间交易（如淘天采购阿里云算力）通过显式内消行归零。
5. **`10¹¹` 五轴去水分市场包络（S1 Five-Axis TAM/SAM/SOM Ceiling）**：
   - 任何宏大市场测算必须在 `地域 × 客群 × 支付意愿 × 物理供给上限 × 监管边界` 五个维度显式去水分，使 S1 的物理天花板与 S5 存量扩展形成硬约束校验。

### 定律三 · 六类非锁死可组合空间机构语法（6 Spatial Mechanisms）

为彻底消灭“每个行业重新画一套 UI”，引擎将六层工作台的视觉呈现抽象为 6 种跨行业通用工程机构（`SPATIAL_MECHANISM_TAXONOMY`）：

1. **`capacity_envelope_gauge`（S1 容量包络与渗透游标）**：用三维包络壳体与游标刻度尺展示当前渗透率相对物理/市场硬天花板的距离。
2. **`flow_conduit_and_take_rate_gate`（S2 定向流网与价值截留闸门）**：用上下游节点导管与截留率阶梯柱展示价值链中哪一环掌握定价权。
3. **`proportional_apparatus_benchmark`（S3 1:1 双轴比例尺竞技机构）**：按物理规模轴 × 效率/自建轴同比例尺排布同业竞品，并用 45° 红斜线显式标示亏损或低效消耗区间。
4. **`balanced_conservation_ledger`（S4 双槽零断裂流量守恒桑基）**：全部连线严格满足 `>= 0`，正利润右出、亏损由下方红斜线注入补平，保证每个财务平衡桩进出误差 `<= 0.5px`。
5. **`vintage_cohort_flywheel_rig`（S5 多批次存量队列与滞后飞轮）**：并置时间序列存量堆积图与单元经济回本飞轮，直观看清“扩产/获客越猛，短期折旧或亏损压力如何传导至中期自由现金流”。
6. **`layered_cutaway_stack`（S6 一镜爆炸分层价值切片）**：支持一镜到底 100% 爆炸拆解。硬件类按物理机械层级切分；软件/电商类则按三层架构分层剖开：**底层算力/电力底座 → 核心撮合/调度引擎 → 商业化 Take-Rate / 席位收费闸门**。

### 定律四 · 叶子物理阀门到联合估值的因果闭合（Causal Closure Audit）

`deriveCompanyMethodologyBlueprint()` 在编译期与运行期自动核验四大硬指标：
- 所有可调滑块是否 `100%` 绑定至叶子驱动变量（禁止直改派生会计指标）；
- 约束上限是否以命名约束徽章暴露（禁止静默截断）；
- 资产负债表是否以现金为唯一平衡项且期期归零；
- SOTP 分部估值、EV-to-Equity 桥接项（含跨境汇率桥）与笛卡尔联合情景期望是否全链路闭合。

---

## 三、12 种可组合参数化 CAD 原语（拒绝塑料单盒子：`src/methodology/composableCadSpec.ts`）

在 3D 正交透视与手稿描边渲染层，为了确保面对任意未见过的新行业时既**不锁死固定模板**，又**绝不退化为单块 `BoxGeometry` 积木**，引擎内置了由 `ComposableCadAssemblySchema`（Zod 校验）驱动的 **12 种复合参数化工程原语**（`buildComposableCadAssembly()` 自动输出按材质分桶合并的 `BufferGeometry` 以及精准硬折痕线 `SeamCollector`）：

| 原语类型 (`kind`) | 几何结构特征（多部件倒角/肋板/百叶/桁架融合） | 典型应用场景 |
| :--- | :--- | :--- |
| `stepped_survey_plinth` | 三阶测绘基座 + 基准角标 | 所有沙盘底盘与区域地基 |
| `vernier_capacity_gantry` | 龙门标尺拱架 + 游标指示滑块 | S1 市场容量天花板、渗透进度游标 |
| `liquid_compute_rack_pod` | 液冷机柜阵列 + 顶部母线槽 + 冷却歧管 | AI 智算集群、云计算基础设施 |
| `rooftop_chiller_array` | 屋顶冷机机组 + 换热翅片 + 风筒阵列 | 数据中心制冷、重工业热管理 |
| `substation_transformer_yard` | 变电站主变散热片 + 瓷瓶绝缘子排 + 高压门架 | 绿电接入、高耗能制造电力瓶颈 |
| `pressurized_vessel_column` | 立式承压储罐 + 环向加强筋 + 封头穹顶 + 支腿裙座 | 火箭贮箱、化工反应塔、饮料糖浆储罐 |
| `truss_gantry_tower` | 空间桁架塔架 + 十字斜撑 + 顶部悬臂吊臂 | 火箭发射塔、港口龙门吊、能源塔架 |
| `sawtooth_factory_bay` | 锯齿采光厂房 + 柱网骨架 + 卸货雨棚 | 工业央厨、晶圆封装车间、汽车总装线 |
| `fulfillment_dock_shed` | 立体分拨中心 + 锯齿月台泊位 + 分拣滑道 | 菜鸟/京东物流枢纽、电商履约仓库 |
| `bilateral_clearing_switchboard` | 双边撮合配电开关柜 + 双向母线排 + 中央计费截留闸门 | **双边电商平台、支付清算网络、交易所** |
| `saas_cohort_layer_cake` | 分层年度队列盘片 + 中央数据主干轴 + 净留存阶梯环 | **B2B 企业软件、SaaS ARR/NRR 留存架构** |
| `conduit_busway_bridge` | 高架封闭母线桥 + 支撑门柱 + 伸缩节法兰 | 跨设施电力/数据/物料流向连接通道 |

### 四类未见过行业的即插即用组合配方（`COMPOSABLE_CAD_PRESET_RECIPES`）

引擎已内置 4 套声明式装配配方用于验证无模板泛化能力：
1. **`b2b_saas`（企业级 SaaS 平台）**：`stepped_survey_plinth` + `saas_cohort_layer_cake`（年度席位与模块分层）+ `bilateral_clearing_switchboard`（计费与权限闸门）+ `liquid_compute_rack_pod`（云托管底座）+ `conduit_busway_bridge`。
2. **`ecommerce_marketplace`（双边电商交易市场）**：`stepped_survey_plinth` + `bilateral_clearing_switchboard`（商家-买家撮合与 CMR 截留核心）+ `fulfillment_dock_shed`（履约仓网）+ `vernier_capacity_gantry`（GMV 渗透天花板标尺）+ `conduit_busway_bridge`。
3. **`semiconductor_fab`（半导体晶圆代工厂）**：`stepped_survey_plinth` + `sawtooth_factory_bay`（洁净室主厂房）+ `substation_transformer_yard`（高压变电站）+ `rooftop_chiller_array`（超纯水与温控冷机）+ `conduit_busway_bridge`。
4. **`hardtech_manufacturer`（硬科技重装制造）**：`stepped_survey_plinth` + `truss_gantry_tower` + `pressurized_vessel_column` + `sawtooth_factory_bay` + `vernier_capacity_gantry`。

---

## 四、给建模者与 AI Agent 的新公司抽象检查清单

在为一家从未建模过的新公司创建 `packs/<slug>/` 之前，只需按顺序回答这 6 个问题，整套模型骨架即可无损落地：

1. **媒介定性**：它是 `atoms`、`bits` 还是 `hybrid_atoms_bits`？
2. **最小原子（`10⁰`）**：把公司拆到最小一笔交易或一次服务，收入和可变成本各是什么？（例：100 元 GMV / 100 万 Token / 1 个 SaaS 席位 / 1 杯奶茶 / 1 次发射）
3. **存量与滞后（`10⁸`）**：哪项资产或客户群需要跨年滚动跟踪？（重资产用 `vintage()` 折旧池，软件/平台用 `vintage()` 留存队列与 `lag()` 变现滞后）
4. **表外防污染（`S4`）**：有哪些行业高频指标（GMV、GTV、Backlog、ARR、单店流水）绝不能混进合并利润表主干，必须以虚线卡片隔离？
5. **五轴天花板（`10¹¹`）**：如果不靠“市占率拍脑袋”，限制这家公司未来 5–10 年增长的物理或契约硬边界是什么？
6. **叶子阀门集**：用户最想动手拨动的 6–12 个核心分歧点是什么？确认它们全都是无上游公式的纯叶子变量，且每个阀门的 `reasonable_band` 都有历史或同行锚定依据。
