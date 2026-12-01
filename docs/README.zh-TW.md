# Perp Copilot · 中文說明（繁體）

> 一句話：用白話（中英文都行）管一個 Phoenix 永續倉位，**所有硬風控由程式拍板、不由模型猜**，
> 每個執行過的決策都寫成一筆 Solana memo，事後可驗。

## 這是什麼

- **白話 → 訂單**：`開多 SOL 3 顆 2 倍，停損 70` 或 `long SOL 5 SOL at 3x, stop at 68`
- **硬風控**：最大槓桿 5x、單筆名目 $3,000、停損風險 ≤ 資產 1.5%、日虧 5% 鎖新倉、
  最多 3 個倉位、必須有停損、停損與強平至少留 8%、滑價上限 60 bps
- **真數據**：Phoenix 主網 API 的現價、訂單簿、槓桿分層、手續費；保證金與強平用 Phoenix 官方公式
- **真鏈上**：SPL 抵押金庫（存提款是真正的 SPL 轉帳）＋ 每個決策一筆 memo（約 5,000 lamports）
- **真訂單指令**：用 Phoenix 官方 Rise SDK 建出 `PlaceMarketOrder` 指令（程式 id、帳戶數、payload 都顯示在儀表板）

## 三個指令跑起來

```bash
cd build/bounties/solana-perp-copilot
npm install
npm run build
npm run demo     # 終端機版 90 秒劇本（真 Phoenix 報價）
npm start        # 開 http://localhost:8787
```

想跑真鏈上（本機 SVM，不需要任何真 SOL）：

```bash
bash scripts/install-surfpool.sh   # 下載 Solana 官方推薦的本地 SVM
npm run e2e:local                  # 建錢包→領測試 SOL→開 USDC→存 2500→下單→memo→驗證
```

devnet：`npm run e2e:devnet`，它會印出要入金的地址（devnet 水龍頭現在要人機驗證，需你本人點一下）。

## 打開儀表板可以看到什麼

- 左邊：指令框（可打中英文）＋ agent 日誌，每一筆都列出「解析到什麼 → 每一道風控檢查的結果 → 成交細節 → memo 交易」
- 右上：倉位卡（方向、進價、現價、未實現損益、停損、強平價與距離）
- 右中：風險儀表（曝險／日虧／保證金使用率）＋ 硬性上限清單
- 右下：鏈上 attestation 清單、最近一次 Phoenix 指令
- 價格穿越停損時，**不需要任何指令**，系統自己平倉並寫一筆 exit memo，日誌最上方會出現「Automatic exit」

## 目前刻意沒做的事（誠實說明）

1. **沒有真的把單送去 Phoenix 撮合**：那需要一個已入金的 Phoenix trader account
   （官方流程 `POST /v1/exchange/build-register-ixs`）。程式已經把真正的指令組好了，
   只差這一步與簽名。
2. 影片裡的 −8% 價格衝擊是**標示清楚的 demo 情境**（畫面有黃色橫幅），真實 Phoenix 報價沒被動到。
3. 解析器只認得 `tests/parser.test.ts` 裡那些句型，不認得就「拒絕執行並說明原因」，不會瞎猜。

## 檔案在哪

| 想看的東西 | 路徑 |
|---|---|
| 產品說明（給評審） | `README.md` |
| 架構與設計取捨 | `ARCHITECTURE.md` |
| 風控規格與威脅模型 | `docs/RISK.md` |
| 90 秒影片腳本 | `docs/DEMO.md` |
| 送件文案 | `docs/SUBMISSION.md` |
| 鏈上實測證據 | `docs/EVIDENCE.local.md`、`docs/EVIDENCE.devnet.md`（跑完才有） |
| 儀表板截圖 | `docs/screenshots/dashboard.png` |
