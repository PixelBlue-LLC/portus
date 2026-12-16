# Portus data feed / 数据接口

[English](#english) · [中文](#中文)

## English

Portus does not connect to any broker or data provider for your holdings. Instead it defines one small JSON format. Any program that produces this format can feed holdings into Portus. We call such a program an *adapter*: you write it (or use one someone else wrote) and it runs on your own computer, with your own credentials.

There are two ways to use a feed:

1. **Import a file.** Holdings → Edit → "Choose file", then pick a `.json` file in this format. Review the result and press Save.
2. **Read from an address.** Settings → Data feed → enter an address such as `http://localhost:8787/portus.json`. Portus reads it when you press "Read now" or Refresh, and with the hourly full refresh. If you have no quote key, it also reads it when the page opens.

In both cases, each account in the feed replaces the Portus account with the same name. Other accounts are left alone. If you are viewing the sample data, the sample data is discarded.

### Format (version 1)

```json
{
  "portus": 1,
  "source": "My adapter",
  "asOf": "2026-12-07T21:00:00Z",
  "accounts": [
    {
      "name": "Example Broker",
      "cash": 1250.5,
      "holdings": [
        { "symbol": "AAPL", "qty": 10, "avgCost": 180.0 },
        { "symbol": "VTI", "qty": 2.5, "totalCost": 700.0 },
        { "symbol": "US-T Note 1.5 Jan30'30", "qty": 1, "totalCost": 995.0, "marketValue": 987.7 }
      ]
    }
  ]
}
```

**Top level**

| Field | Required | Meaning |
|---|---|---|
| `portus` | yes | Format version. Must be `1`. |
| `accounts` | yes | Array with at least one account (at most 50). |
| `source` | no | A name for your adapter, shown in Settings and on Holdings. |
| `asOf` | no | ISO 8601 time when the adapter read the data. Used as the value date for holdings without a ticker. |

**Account**

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Account name in Portus. Must be unique within the feed. |
| `cash` | no | Cash in the account, in USD. |
| `holdings` | no | Array of holdings (up to 2,000 in total across accounts). |

**Holding**

| Field | Required | Meaning |
|---|---|---|
| `symbol` | yes | Ticker, such as `AAPL` or `BRK.B`. Anything that doesn't look like a ticker (for example it contains spaces) is treated as a holding without a live price. |
| `qty` | yes | Quantity, greater than 0. Fractions are fine. |
| `avgCost` | one of these two | Cost per unit. |
| `totalCost` | | Total cost. Divided by `qty` when `avgCost` is missing. |
| `price` | no | Price per unit. Used when there is no live quote. |
| `marketValue` | for bonds etc. | Total market value. Required (or `price`) for holdings without a ticker. |
| `noQuote` | no | `true` to force "no live price", for example for an option contract. |
| `name` | no | A description shown next to the symbol. |
| `lots` | no | Each buy: `[{ "date": "2026-03-02", "qty": 10, "price": 182.5 }]`. Portus uses the dates to rebuild the trend on the Portfolio page. Added 2026-12-16; older readers ignore it. |

Numbers may also be strings (`"4"`), so CSV-to-JSON tools work. If a holding has no cost, Portus uses its price for now and shows a note. Rows that can't be used (no symbol, quantity not positive, a bond without a value) are skipped. Portus says which ones and why.

**Holdings without a ticker** (bonds, option contracts and so on) don't get live prices. Their price is `marketValue ÷ qty` (or `price`), and Portus shows the date that value is from. For bonds, use your broker's market value: the quote is per 100 of face value, and TIPS also include an inflation factor.

### Serving a feed from an address

Portus runs in your browser, so the browser fetches the address directly. The request does not go through PixelBlue. Your adapter needs to:

- Answer `GET` with the JSON above. Portus sends no cookies or credentials and waits at most 10 seconds.
- Send `Access-Control-Allow-Origin` with the Portus origin (`https://pixelbluellc.com`, or your own address if you run Portus yourself). Without it the browser hides the response from Portus.
- Answer `OPTIONS` with `Access-Control-Allow-Private-Network: true`. A public web page reading a `localhost` address may first send this check.
- Listen on `127.0.0.1` only, unless you really mean to share it on your network.

Browser notes: Chrome and Firefox let an `https` page read `http://localhost`, and Chrome may ask you to allow local network access the first time; allow it. Safari may refuse. If it does, import the file instead, or run Portus locally (`npm run dev`).

### Example

[`examples/feed-server/serve_feed.py`](../examples/feed-server/serve_feed.py) is a complete adapter using only the Python standard library. It serves a `.json` file as is, or turns a simple CSV (`account,symbol,qty,avgCost`) into the feed format:

```bash
python3 examples/feed-server/serve_feed.py examples/feed-server/sample-feed.json
# then in Portus: Settings → Data feed → http://localhost:8787/portus.json
```

A real adapter replaces the file reading with whatever you use: your broker's API, a bookkeeping app, a spreadsheet. That code and any credentials stay on your computer. The Portus repository doesn't include broker adapters. If you publish one, check your broker's terms for what you may do with their API and data.

### Versions

`portus: 1` is the current format. New optional fields may be added to version 1; Portus ignores fields it doesn't know. A change that breaks existing feeds would use a new version number.

---

## 中文

Portus 本身不连任何券商或数据商来拿持仓，只规定一种很小的 JSON 格式。任何程序只要输出这种格式，就能把持仓交给 Portus。这种程序我们叫它「适配器」：由你自己写（或者用别人写的），跑在你自己的电脑上，用你自己的登录信息。

有两种用法：

1. **导入文件**：持仓 → 编辑 → 「选择文件」，选一个这种格式的 `.json`，确认结果后点「保存」。
2. **从地址读取**：设置 → 数据接口，填一个地址，比如 `http://localhost:8787/portus.json`。点「现在读取」或右上角「刷新」时会读，每小时一次的完整刷新也会读；没有填行情 key 时，打开页面也会读一次。

两种用法都是：数据里的每个账户，替换 Portus 里同名的账户，其他账户不动。正在看示例数据时，示例数据整个丢掉。

### 格式（版本 1）

例子见上面英文部分。

**最外层**

| 字段 | 必填 | 意思 |
|---|---|---|
| `portus` | 是 | 格式版本，必须是 `1` |
| `accounts` | 是 | 账户数组，至少一个，最多 50 个 |
| `source` | 否 | 适配器的名字，显示在设置和持仓页上 |
| `asOf` | 否 | 适配器读取数据的时间（ISO 8601），用作没有代码的持仓的市值登记时间 |

**账户**

| 字段 | 必填 | 意思 |
|---|---|---|
| `name` | 是 | 在 Portus 里的账户名，同一份数据里不能重复 |
| `cash` | 否 | 账户里的现金（美元） |
| `holdings` | 否 | 持仓数组（所有账户合计最多 2000 行） |

**持仓**

| 字段 | 必填 | 意思 |
|---|---|---|
| `symbol` | 是 | 股票代码，如 `AAPL`、`BRK.B`。不像股票代码的（比如中间有空格）当作没有行情的持仓 |
| `qty` | 是 | 数量，大于 0，可以有小数 |
| `avgCost` | 二选一 | 每股（每单位）成本 |
| `totalCost` | | 总成本，没有 `avgCost` 时除以数量 |
| `price` | 否 | 每单位价格，没有实时行情时用 |
| `marketValue` | 债券等必填 | 总市值；没有代码的持仓必须有它或 `price` |
| `noQuote` | 否 | 设为 `true` 强制不拉行情，比如期权合约 |
| `name` | 否 | 显示在代码旁边的说明 |
| `lots` | 否 | 每笔买入：`[{ "date": "2026-03-02", "qty": 10, "price": 182.5 }]`。资产页按这些日期往回推走势。2026-12-16 新增，旧版本会忽略 |

数字也可以写成字符串（`"4"`），方便从 CSV 转换。没有成本的行暂时按价格算，并给出提示。用不了的行（没有代码、数量不是正数、债券没有市值）会跳过，Portus 会说明是哪几行、为什么。

**没有代码的持仓**（债券、期权合约等）不拉行情：价格 = `marketValue ÷ qty`（或 `price`），页面上会标出这个市值是哪天的。债券请用券商给的市值：报价是每 100 面值的，TIPS 还要乘通胀调整系数。

### 从地址提供数据

Portus 在你的浏览器里运行，所以是浏览器直接去读这个地址，不经过 PixelBlue。你的适配器需要：

- 对 `GET` 请求返回上面的 JSON。Portus 不带 cookie 或登录信息，最多等 10 秒。
- 返回 `Access-Control-Allow-Origin`，值是 Portus 的网址（`https://pixelbluellc.com`，自己部署的就填自己的地址）。没有这个，浏览器不让 Portus 看到返回的内容。
- 对 `OPTIONS` 请求返回 `Access-Control-Allow-Private-Network: true`。公网网页读 `localhost` 地址前，浏览器可能先发这一次检查。
- 只监听 `127.0.0.1`，除非你确实想让局域网里的其他设备也能读。

浏览器的情况：Chrome 和 Firefox 允许 `https` 网页读 `http://localhost`，Chrome 第一次可能会问是否允许访问本地网络，选允许。Safari 可能会拒绝，这时改用导入文件，或者在本机运行 Portus（`npm run dev`）。

### 示例

[`examples/feed-server/serve_feed.py`](../examples/feed-server/serve_feed.py) 是一个完整的适配器，只用 Python 标准库。它可以原样提供一个 `.json` 文件，也可以把简单的 CSV（`account,symbol,qty,avgCost`）转成这种格式：

```bash
python3 examples/feed-server/serve_feed.py examples/feed-server/sample-feed.json
# 然后在 Portus：设置 → 数据接口 → http://localhost:8787/portus.json
```

真正的适配器，把读文件那部分换成你自己的来源就行：券商的接口、记账软件、电子表格。那部分代码和登录信息都留在你自己的电脑上。Portus 仓库里不放任何券商的适配器；如果你要公开自己写的适配器，请先看清楚券商对接口和数据的使用条款。

### 版本

当前是 `portus: 1`。以后可能在版本 1 里加新的可选字段，Portus 会忽略不认识的字段；如果改动会让现有数据读不了，会换新的版本号。
