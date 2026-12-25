# Crypto CSV 体检器

离线、免安装、不上传文件的浏览器小工具：把交易所导出的 CSV 拖进去，30 秒出体检报告（评分、逐文件明细、问题清单），发现问题所在——乱表头、缺价格列、未知交易类型、日期异常、重复行、跨文件重复等。

## 怎么用

直接用浏览器打开页面即可，无需登录、无需上传，所有计算都在本地完成：

- 点「用演示数据试一下」看一份完整示例报告
- 或把自己的交易所 CSV 拖进去（支持 Coinbase / Binance / Kraken / KuCoin 及常见通用表头）

## 文件

| 文件 | 作用 |
|---|---|
| `index.html` | 页面与工具本体 |
| `engine.js` | 逻辑引擎（零依赖，CSV 解析、格式识别、字段标准化、去重、体检评分） |
| `demo-data.js` | 演示用样例数据 |

## 说明

本工具只做数据整理与体检，不提供税务建议、不代报税。

## 线上地址

- 工具页：https://wuru960429-art.github.io/crypto-csv-inspector/
- 询单/预约：https://github.com/wuru960429-art/crypto-csv-inspector/issues/new?template=order.yml

## 付费档（可选）

- **$19 起 自动清洗包**：1 个 CSV、≤2,000 行；24h 内交付 zip（normalized.csv、koinly_universal.csv、needs_review.csv、warnings.txt、体检报告、README.md）；不做 FIFO 盈亏。
- 超 2,000 行 +$9/1,000 行；额外文件 +$5/个；>10,000 行转人工。
- **$50 起 报税台账**：需要 FIFO 成本基础、多所合并、已实现盈亏时走团队台账服务。
- 付款：USDT（TRC20）或 USDC；50% 预付、交付后 24h 尾款；收款地址只在确认订单后私聊给。
- 只做数据整理，不构成税务建议、不代报税。
