# Portus

An open-source, local-first dashboard for all your brokerage accounts. Import each broker's CSV (or type holdings in), and see the whole picture in one place: combined positions, concentration, ETF look-through, correlation, events and your own plans. Everything stays in your browser.

**Try it:** [pixelbluellc.com/portus](https://pixelbluellc.com/portus/) · [中文说明](#中文)

> **Not investment advice.** Portus is a research tool. It does not connect to brokers, place orders, or give buy/sell recommendations or signals. It only calculates facts and checks rules you set yourself.

![Portfolio page with sample data](docs/screenshots/portfolio.png)

## What it does

Three pages, plus search (⌘K / Ctrl K) that finds any tool or holding:

- **Portfolio**: total value across all accounts (or one account), today's P&L, and a trend line: record the date of each buy and Portus rebuilds your past value and the amount you put in from daily prices (with your own Twelve Data key), or falls back to a daily snapshot kept in your browser. Below it, every holding with its share of the total; open a row for the per-account breakdown, price and change, cost and average price, unrealized P&L, and a concentration limit you set (counting what you hold through ETFs). Turn on **Merge ETF overlap** to count the NVDA inside your QQQ under NVDA. Paste the positions table from your broker's website or import a CSV; bonds and options without a ticker are kept at their market value.
- **Insights**:
  - **Money flow**: how your money is held (directly or through each ETF) and where it ends up once overlap is merged, or split by account.
  - **What-if**: see what a price move, selling part of a holding, or adding money would do to your total and to that holding's share, counting ETFs.
  - **ETF look-through**: how much of each company you really own once SPY and QQQ are broken down.
  - **Risk**: concentration rules with thresholds you set, a score breakdown and theme mix.
  - **Correlation**: a heatmap of your holdings, plus any symbol you want to compare.
  - **Market**: index and sector ETF moves and which top holdings drove them; news grouped by holding (machine-translated with your own Anthropic key in the Chinese interface).
  - **Options**: import a chain from your broker for IV, expected move, max pain, put/call, skew and gamma exposure.
- **Activity**: triggered alerts, a daily brief, upcoming events and your notes in one stream; tabs for alerts and the watch list, tranche plans and order records, the calendar (earnings, Fed, CPI, jobs, holidays, .ics export) and your own notes.
- **Ask AI** (in Search): questions about your portfolio, answered from the day's data. The AI explains facts only; responses containing buy/sell language are blocked.

| Money flow | Activity |
| --- | --- |
| ![Money flow](docs/screenshots/flow.png) | ![Activity](docs/screenshots/activity.png) |

_Screenshots use the built-in fictional sample portfolio._

## Data sources

Works with **no API keys** (prices come from what you enter). Optional keys are stored only in your browser and sent directly to each provider; there is no Portus server.

| Provider | Used for | Free tier |
| --- | --- | --- |
| [Finnhub](https://finnhub.io) | Quotes, 52-week range, company news, earnings calendar, industry | 60 calls/min, personal non-commercial use |
| [Twelve Data](https://twelvedata.com) | Daily prices for correlation and realized volatility | 800 calls/day, 8/min |
| [Anthropic](https://console.anthropic.com) | AI summary, Q&A, headline translation | Pay as you go |

Built in, with sources noted in the code:

- **Macro calendar** (`packages/core/src/calendar.ts`): FOMC, CPI, jobs reports and NYSE holidays through 2027, from the Federal Reserve, BLS and NYSE schedules. Updated once a year.
- **ETF top holdings** (`packages/core/src/etf.ts`, `etfData.ts`): top 10 holdings of the S&P 500 funds, QQQ, SMH, SOXX, IWM and the nine sector SPDRs. Weights are recomputed from current prices when quotes are available. You can enter holdings for any other ETF in the app.
- **Option chains**: no free source allows browser access, so you import the CSV your broker exports.

### Data feed for your own adapters

Portus doesn't connect to brokers. It reads one small JSON format instead, from a file or from an address you set (usually a program on your own computer). Write an adapter for whatever you use, and Portus picks up your holdings on refresh. The format, browser requirements and a Python example are in [docs/DATA-FEED.md](docs/DATA-FEED.md).

## Develop

```bash
npm install
npm run dev        # web app at http://localhost:5173
npm test           # core calculations (Vitest)
npm run typecheck
npm run build      # static site in apps/web/dist
```

```
packages/core   Pure calculation library: portfolio, accounts, concentration, risk score, alerts,
                calendar and .ics export, ETF look-through, correlation, tranche plans,
                option chain import and analytics, daily insights, CSV import, AI policy.
apps/web        React + Vite static web app (GitHub Pages). Chinese and English interface.
```

## Privacy

Holdings, alerts, plans, daily total-value snapshots, notes, imported option chains, settings and API keys live in your browser's local storage. Nothing is sent to us, and there are no analytics or cookies. Export a backup from Settings before clearing your browser data.

## License

[MIT](LICENSE) © 2026 PixelBlue LLC. See [docs/TERMS.md](docs/TERMS.md) and [docs/PRIVACY.md](docs/PRIVACY.md).

---

## 中文

开源、数据只存在本地的多券商账户持仓看板。把每个券商导出的 CSV 拖进来（或手动录入），就能在一个地方看到全部：合并后的持仓、集中度、ETF 穿透、相关性、事件日历和你自己的计划。数据只存在你的浏览器里。

**在线使用：** [pixelbluellc.com/portus](https://pixelbluellc.com/portus/)（界面跟随浏览器语言，也可以手动切中文）

> **不是投资建议。** Portus 是研究工具，不连接券商、不下单，也不给买卖建议或信号。它只计算事实、检查你自己设的规则。

### 功能

三个页面，加一个「搜索」（⌘K / Ctrl K），功能和持仓代码都能搜到：

- **资产**：全部账户（或单个账户）的总资产、今日盈亏和走势：记下每笔买入日期后，用你自己的 Twelve Data key 拉日线，往回推出过去的市值和投入成本两条线；没有的话用每天在浏览器里记的快照。下面是每个持仓的占比；点开一行看各账户明细、现价和涨跌、成本和均价、未实现盈亏，还能设一个集中度上限（把经 ETF 间接持有的也算进去）。打开「合并 ETF 重叠」，QQQ 里的 NVDA 就算到 NVDA 名下。可以直接粘贴券商网页上的持仓表或导入 CSV，债券、期权这类没有代码的按市值保存。
- **洞察**：
  - **资金流向**：钱是直接持有还是经哪只 ETF 持有，合并重叠后落在哪些公司上；也可以按账户看。
  - **情景模拟**：某只涨跌多少、卖出几成、追加多少钱，总资产和这只（含 ETF）的占比会怎么变。
  - **穿透明细**：把 SPY、QQQ 拆开后真实持有每家公司多少。
  - **风险**：你自己定阈值的集中度规则、评分分解、主题分布。
  - **相关性**：持仓之间的热力图，也可以加任意代码对比。
  - **市场**：指数和板块 ETF 的涨跌和带动的成分股；新闻按持仓分组（中文界面用你自己的 Anthropic key 翻译）。
  - **期权**：导入券商的期权链，看隐含波动率、预期波动、最大痛点、Put/Call 比、偏斜和 Gamma 敞口。
- **动态**：触发的提醒、每日简报、接下来的事件和你的笔记排成一列；分页看提醒与自选、分批计划和挂单记录、日历（财报、议息、CPI、非农、休市，可导出 .ics）和我的记录。
- **问 AI**（在「搜索」里）：用当天的数据回答关于你持仓的问题。AI 只解释事实，带买卖措辞的回答会被拦下。

### 数据来源

不填任何 key 也能用（价格按你录入的算）。可选的 key 只存在浏览器里，请求直接发给各家服务商，没有 Portus 服务器：Finnhub（行情、新闻、财报日）、Twelve Data（日线，算相关性）、Anthropic（AI 和新闻翻译）。宏观日程（官方日程表，覆盖到 2027 年底，每年更新）和常见 ETF 的前十大成分（每季度更新）内置在代码里，来源写在代码注释中。

**数据接口**：Portus 不连券商，只认一种很小的 JSON 格式，可以导入文件，也可以从你设的地址读取（通常是你自己电脑上的程序）。你给自己用的券商或记账软件写一个「适配器」，Portus 刷新时就会读到持仓。格式、浏览器要求和 Python 示例见 [docs/DATA-FEED.md](docs/DATA-FEED.md)。

### 隐私

持仓、提醒、计划、每天的总资产快照、笔记、导入的期权链、设置和 key 都只存在浏览器本地，不发给我们，没有统计和 cookie。清除浏览器数据前，请先在设置里导出备份。
