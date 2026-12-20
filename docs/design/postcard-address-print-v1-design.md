# はがき宛名面印刷（v1）— 設計書

- **Linear Issue**: [TOP-19](https://linear.app/topea-3/issue/TOP-19/v1-はがき宛名面印刷の機能設計) v1 はがき宛名面印刷の機能設計
- **親 Issue**: [TOP-14](https://linear.app/topea-3/issue/TOP-14/v1-機能設計) v1 機能設計
- **後続実装 Issue**: [TOP-28](https://linear.app/topea-3/issue/TOP-28/v1-はがき宛名面印刷機能の実装) v1 はがき宛名面印刷機能の実装
- **関連要求**: Linear Doc [要求仕様](https://linear.app/topea-3/document/要求仕様-0386f26238ae)
- **ステータス**: Draft
- **最終更新**: 2026-08-30

---

## 1. 背景・目的

v1.0.0 では年賀状・喪中はがき等の**宛名面印刷**を、住所録・差出人データと連携して行えるようにする。印刷前にレイアウトを確認・調整でき、**PDF 生成成功時**に**送付情報**を記録する。

本設計は TOP-19 のスコープに限定する。送付情報の一覧 CRUD 全機能・CSV 印刷・デザイン面印刷は別 Issue / 将来とする。

---

## 2. スコープ

### 2.1 対象（v1 / TOP-19）

| 領域 | 内容 |
|------|------|
| レイアウト | 官製はがき宛名面（100×148mm）。年賀状向け縦書き主体＋郵便番号横書き（[要求仕様](https://linear.app/topea-3/document/要求仕様-0386f26238ae)） |
| テンプレート | はがき種別（`nenga` / `mochu`）ごとのコード内テンプレート 1 式ずつ |
| 印刷モード | **1 件印刷** / **複数件一括印刷**（同一ジョブ内でページ分割、上限 200 件） |
| データ連携 | `AddressEntry` + `SenderAddressLink` 経由の差出人・印刷時 `PostcardSend` 作成 IF |
| プレビュー | HTML キャンバスで調整 UI。印字結果は PDF（ハイブリッド経路、§5.3.3） |
| 印刷実行 | PDF 生成 → 保存 / OS 既定アプリで印刷（任意） |
| 永続化 | レイアウト位置調整の保存（次回印刷へ反映）。表示 ON/OFF はセッションのみ |

### 2.2 非スコープ

- CSV 読み取り印刷（v1.1 の CSV 機能と整合。v1 は DB 経路のみ）
- デザイン面（イラスト・文面）印刷
- 差出人の手動差し替え・`SenderAddressLink` の更新（印刷フローでは行わない）
- 差出人電話番号の印字
- ユーザー定義テンプレートの CRUD（コード内テンプレートのみ。TOP-10 方針）
- 送付情報の一覧・編集 UI 全般（送付 Issue で設計。本設計は PDF 成功時の**作成 IF** のみ定義）
- はがき受取情報との自動連携
- PDF のパスワード保護（`requirements-and-constraints.md` §5 の検討事項。v1 では未対応）
- クラウド・複数端末同期

---

## 3. 要件

### 3.1 機能要件

| ID | 要件 |
|----|------|
| FR-01 | 住所録一覧から 1 件以上（最大 200 件）の `AddressEntry` を選択し、宛名面印刷フローを開始できる |
| FR-02 | 各宛名について、`SenderAddressLink` で紐づく有効な `SenderEntry` を差出人として使用する。紐づきが無い、または紐づく差出人が archived の宛名はアラートを出し**印刷対象から除外**する。手動での差出人差し替えは行わない |
| FR-03 | 宛名面レイアウトは要求仕様の項目（差出人エリア・宛名エリア）を印刷できる |
| FR-04 | 郵便番号は横書き、その他主要テキストは縦書き（年賀状一般的配置） |
| FR-05 | 連名は姓省略ルール（`PersonName::join_recipients`）に従う。宛名連名は最大 3 名、差出人連名は最大 4 名（超過時は Validation エラー）。同姓省略時は `coLast.{n}` レイヤーは出力しない |
| FR-06 | プレビュー画面（HTML キャンバス）でレイヤー単位の位置オフセットをグラフィカルに調整できる |
| FR-07 | 位置調整は永続化し、次回同種別印刷時にデフォルトとして適用する。加算・クランプは **pt に揃えてから**行う（`layoutSpec` mm → pt 換算後に `origin_pt + offset_pt`）。印刷可能範囲（94×142mm 相当の pt）内に結果座標を収め、「基準に戻す」を提供。v1 は原点クランプ + 手動実寸確認（縦書き氏名の下端は bbox 未考慮）。オフセットは**ジョブ全体で 1 組**（ページごとではない） |
| FR-08 | レイヤーごとの「印刷する / しない」はセッション内のみ有効（永続化しない）。visibility は宛名（ページ）ごとに持てる |
| FR-09 | はがき種別（`nenga` / `mochu`）は **PRT003 入場時**にヘッダセレクトで確定する。印刷直前の種別ダイアログは設けない。初回入場のデフォルトは `nenga`（年賀状）。同一セッション内の再入場は直前選択を `sessionStorage.printPostcardType` から復元（`printJobDraft` とは別キー） |
| FR-09' | **（TOP-34 で上書き）** 種別は **PRT000** で確定し、PRT003 は固定表示。詳細は [mochu-print-exclusion-v1-design.md](./mochu-print-exclusion-v1-design.md) |
| FR-10 | **PDF 生成成功**を「印刷完了」とし、1 印刷単位（1 宛名 × 紐づき差出人 × 1 種別）ごとに `PostcardSend` を作成する。OS 印刷ダイアログのキャンセルは検知しない |
| FR-10' | **（TOP-34 で上書き）** 年賀状のテスト印刷期間（2/1〜10/31）は PDF 生成後も送付作成をスキップする |
| FR-11 | 一括印刷では、有効な選択順に 1 ページ 1 宛名の PDF を生成する（複数ページ 1 ジョブ）。html2canvas 主経路時は **1 ページずつ**キャプチャして同一 PDF に append（同時保持キャンバスは 1 枚）。react-pdf 主経路では本メモリ制約は適用しない |
| FR-12 | アーカイブ済み `AddressEntry` / `SenderEntry` は印刷対象に選べない。印刷直前の再スナップショットでも archived / not found は Validation エラー |

### 3.2 非機能要件

- オフライン完結（`requirements-and-constraints.md`）
- **レンダリング（ハイブリッド）**:
  - 調整 UI / 画面プレビュー: HTML/CSS キャンバス
  - 印字結果: タスク 0 の 2 本スパイク（§8）の結果で主経路を決定。react-pdf Pass → `@react-pdf/renderer` / react-pdf Fail かつ html2canvas Pass → html2canvas + jsPDF / **両方 Fail → TOP-28 着手不可**
  - 座標の正: 共通 `layoutSpec`（`usePrintJob` が HTML → PDF に同一適用）
  - 単位・軸: mm ↔ pt 換算（1mm ≈ 2.8346pt）は `usePrintJob` に集約。加算・クランプ前に必ず pt へ揃える
  - **座標系**: レイアウト空間は **top-left・pt**（HTML キャンバス / `@react-pdf/renderer` の `top`・`left` / jsPDF **compat** の `text`・`addImage` はいずれも上端基準）。Y 反転は描画 API が PDF 仕様の **bottom-left** を露出する経路だけ適用する。html2canvas 全面キャプチャ → `addImage(..., 0, 0)` ではレイヤー単位の Y 反転は行わない
  - クランプはレイアウト空間（top-left）で先に適用し、その後に経路固有の描画変換を行う
  - 許容誤差: ±1mm。実寸 PDF を正とし、手動実寸比較を必須確認とする
- 用紙: 100mm × 148mm、余白 5mm、印刷可能範囲 94mm × 142mm
- 文字サイズ: 6pt 以上
- 日本語フォント: OS フォント名のみに依存せず、埋め込み TTF/OTF（例: Noto Serif JP）をバンドル。ライセンスは実装時に確認・記載
- 差出人・宛名は印刷時スナップショットを `PostcardSend` に保存
- 送付日: `create_postcard_sends_batch` 内で `chrono::Local::now().date_naive()` により `sent_on`（`YYYY-MM-DD`）を決定。フロントから `sent_on` は受け取らない（UTC 日付による年度ずれを防止）。受取履歴と同じ年度計算規約
- Tauri + SQLite + React の既存レイヤー構成に従う

### 3.3 はがき種別（受取履歴との整合）

| 値 | 表示名 | 印刷 | 受取 `PostcardReceiptCategory` |
|----|--------|------|----------------------------------|
| `nenga` | 年賀状 | ○ | `nenga`（同一値） |
| `mochu` | 喪中はがき | ○ | `mochu`（同一値） |
| `other` | その他 | ×（印刷対象外） | `other` |

「受取履歴に基づく送付候補抽出」（[postcard-send-v1-design.md](./postcard-send-v1-design.md) / 受取 §5.1.4）では、値の語彙（`nenga` / `mochu`）は揃っているが、送付状況の受取限定は**年のみ**で `category` では絞らない（送付設計 §5.1.4 / §9）。

---

## 4. 現状分析

### 4.1 関連 docs

| ドキュメント | 関連内容 |
|-------------|----------|
| `printing-layout-decision.md` | @react-pdf/renderer、コード内テンプレート、画面内プレビュー |
| `address-domain-v1.md` | AddressEntry、表示名・敬称・連名 |
| `sender-domain-v1.md` | SenderEntry、SenderAddressLink、印刷スナップショット方針 |
| `postcard-receipt-v1-design.md` | 受取は別機能。種別 enum・年度日付規約 |

### 4.2 関連実装

| 領域 | 状態 |
|------|------|
| 住所録 CRUD | 実装済（`list/get_address_entry` 等） |
| 差出人 CRUD・リンク | 実装済（`get_sender_id_by_address_entry_id` 等） |
| 受取履歴 | 実装済（`PostcardReceiptCategory`: `nenga` \| `mochu` \| `other`） |
| 印刷・PDF | **未実装** |
| 送付情報 | **未実装**（本設計で最小 IF を定義） |

### 4.3 ギャップ

| ギャップ | 対応方針 |
|---------|----------|
| 印刷モジュールなし | フロントに `features/print/` を新設 |
| 縦書き未検証 | **タスク 0a/0b スパイク**をゲートに（§8） |
| 要求仕様のレイヤー調整永続化 | 基準座標（コード）＋ DB オフセット |
| PostcardSend 未設計 | 本設計で最小エンティティ・テーブルを定義 |
| OS 印刷キャンセル検知不可 | FR-10 で PDF 成功を完了条件に再定義 |

---

## 5. 設計

### 5.1 データモデル / DB

#### 5.1.1 印刷用 DTO（アプリ内）

```typescript
type PostcardType = 'nenga' | 'mochu';

type AddressPrintSnapshot = {
  addressEntryId: string;
  postalCode: string;       // formatted "123-4567"
  addressLine1: string;     // prefecture + city + street
  addressLine2: string;     // building（空可）
  primaryLast: string;
  primaryFirst: string;
  coRecipients: { last: string; first: string; omitLast: boolean }[]; // max 3
  honorificPrint: string;   // 印字用文字列。Honorific::None → ""
};

type SenderPrintSnapshot = {
  senderEntryId: string;
  postalCode: string;
  addressLine1: string;
  addressLine2: string;
  primaryLast: string;
  primaryFirst: string;
  coRecipients: { last: string; first: string; omitLast: boolean }[]; // max 4
};

type PrintJobItem = {
  address: AddressPrintSnapshot;
  sender: SenderPrintSnapshot;
  layerVisibility: Record<PrintLayerId, boolean>; // セッションのみ・ページごと可
};

type PrintJobDraft = {
  addressEntryIds: string[]; // PRT001 選択 ID（最大 200）。printJobId / postcardType は含めない
  excludedAlerts?: { addressEntryId: string; reason: string }[];
};

type PrintJob = {
  printJobId: string;       // UUID。**PDF 生成開始時**に新規発行（1 回の PDF = 1 UUID）
  postcardType: PostcardType;
  layoutOffsets: Record<PrintLayerId, { dx: number; dy: number }>; // pt。ジョブ全体で 1 組（prefs と同スコープ）
  items: PrintJobItem[];    // 有効な宛名のみ（紐づき差出人あり）
};
```

**敬称の組み立て（Rust / TS 共通）**: `Honorific::None`（表示「なし」）は `honorificPrint = ""`。`様` / `御中` / `ご家族様` はそのまま印字。

**同姓省略**: `omitLast: true` の連名は `recipient.coLast.{n}` / `sender.coLast.{n}` レイヤーを非表示・非出力とする。

#### 5.1.2 `print_layout_preferences`（永続化）

```sql
CREATE TABLE IF NOT EXISTS print_layout_preferences (
  id                  TEXT PRIMARY KEY,
  postcard_type       TEXT NOT NULL CHECK (postcard_type IN ('nenga', 'mochu')),
  layer_id            TEXT NOT NULL,
  offset_x_pt         REAL NOT NULL DEFAULT 0,
  offset_y_pt         REAL NOT NULL DEFAULT 0,
  updated_at          TEXT NOT NULL,
  UNIQUE (postcard_type, layer_id)
);
```

- 保存時・ドラッグ確定時に **結果座標**（`origin_mm` を pt 換算したもの + `offset_pt`、いずれも **top-left レイアウト空間**）が印刷可能範囲（94×142mm 相当の pt）内に収まるようクランプ（`dx`/`dy` の絶対値制限ではない）。mm のまま pt を足さない
- 換算・クランプは `usePrintJob` に集約（DB / `layoutOffsets` は pt、`layoutSpec` 基準は mm）。Y 反転は §3.2 の経路依存ルールに従い、クランプ後の描画変換でのみ行う
- v1 はレイヤー**原点**のクランプのみ。縦書き氏名はテキスト bbox 高さを考慮せず、下端が 5mm 余白を食い込む可能性があるため手動実寸確認を必須とする
- UI に「基準に戻す」（当該レイヤーまたは全体の offset を 0 にリセット）を提供

#### 5.1.3 `postcard_sends`（送付情報・最小 v1）

```sql
CREATE TABLE IF NOT EXISTS postcard_sends (
  id                  TEXT PRIMARY KEY,
  print_job_id        TEXT NOT NULL,           -- 同一 PDF ジョブの idempotency キー
  address_entry_id    TEXT NOT NULL,
  sender_entry_id     TEXT NOT NULL,
  sender_snapshot     TEXT NOT NULL,           -- JSON
  address_snapshot    TEXT NOT NULL,           -- JSON
  postcard_type       TEXT NOT NULL CHECK (postcard_type IN ('nenga', 'mochu')),
  sent_on             TEXT NOT NULL,           -- chrono::Local::now().date_naive() 'YYYY-MM-DD'
  created_at          TEXT NOT NULL,           -- ISO 8601 datetime
  updated_at          TEXT NOT NULL,
  deleted_at          TEXT,
  FOREIGN KEY (address_entry_id) REFERENCES address_entries(id),
  FOREIGN KEY (sender_entry_id) REFERENCES sender_entries(id)
);

CREATE INDEX IF NOT EXISTS idx_postcard_sends_active_sent_on
  ON postcard_sends (sent_on DESC) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_postcard_sends_active_address
  ON postcard_sends (address_entry_id, sent_on DESC) WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_postcard_sends_job_address
  ON postcard_sends (print_job_id, address_entry_id) WHERE deleted_at IS NULL;
```

- `sent_on`: Rust 側 `chrono::Local::now().date_naive()` で設定（フロント非送信）。JST 0:30 相当でも端末ローカル当日になること
- `print_job_id` + `address_entry_id` の UNIQUE で**同一 PDF ジョブ**の二重 INSERT を防止。`print_job_id` は PDF 生成開始ごとに新規 UUID（PRT001 では発行しない）
- **`print_job_id` 寿命（唯一の定義）**:
  1. [印刷] 押下 → PDF 生成開始時に新規発行
  2. PDF 生成**失敗**時は UUID を破棄（未使用扱い。送付記録なし）
  3. PDF 成功後 → INSERT **成功**後に破棄（失敗中は **React メモリのみ**保持。`sessionStorage` への pending ID 永続化は v1 非採用）
  4. [印刷] と [再試行] は別操作。[再試行] は PDF を再生成せず同一 UUID で `create_postcard_sends_batch` のみ。実行中は両方 disabled（連打で UUID 二重発行しない）
  5. リフレッシュ時は PRT001 へ戻し、メモリ上の pending UUID・PDF・スナップショットは破棄。[再試行] は出さない（残存 UUID を次の [印刷] に流用しない）
  6. UNIQUE 衝突は**冪等成功**（既記録済み）
- 同一セッションでの意図した再印刷（用紙ジャム・位置微調整後の [印刷]）は**別 `print_job_id`** となり、送付行も別レコードになる
- 誤記録は送付一覧の論理削除（`deleted_at`）で吸収（一覧 UI は別 Issue）

#### 5.1.4 紐づき差出人の解決

各 `address_entry_id` について:

1. `AddressEntry` が archived / not found → **コマンド全体失敗**（Validation エラー。応答に offending `address_entry_id[]` と reason（`archived` / `not_found`）を含める。PRT003 へ進まない）
2. `get_sender_id_by_address_entry_id` でリンク先を取得
3. リンク無し → **除外**（アラート一覧に追加）
4. リンク先 `SenderEntry` が archived → **除外**
5. 有効 → その差出人で `PrintJobItem` を構成

差出人側の除外（歩 3–4）があっても有効件が 1 件以上なら残りで PRT003 へ進む。宛名側 archived / not found（歩 1）は除外続行せず、`resolve_print_job_items` ごと失敗する。失敗時フロントは offending ID を `printJobDraft` から除外し、PRT001 に残留して再試行可能にする。印刷直前の再スナップショットも all-or-nothing（FR-12）。

PRT002（差出人確認）は、除外後の一覧を表示する**読み取り専用確認**（省略可）。SEN005 の手動選択・リンク書き換えは**使用しない**。

### 5.2 API / Tauri コマンド

| コマンド | 用途 |
|----------|------|
| `resolve_print_job_items` | `address_entry_id[]` → 有効 `PrintJobItem[]` + 除外理由一覧。入力に `AddressEntry` archived / not found が 1 件でもあればコマンド全体失敗（offending id[] + reason を返す） |
| `filter_active_address_entry_ids` | `address_entry_id[]`（呼び出し側で上限 200。超過は切る）→ **成功時のみ**、入力順を保った非 archived 存在 ID の subset（空でも可）。不正 UUID / not found / archived は subset から落とす（コマンドエラーにしない）。**IPC/DB 失敗はエラー**（空配列成功ではない）。`validate_active_address_entries`（全件必須・ソート dedup）は**流用しない** |
| `build_address_print_snapshot` | 1 件スナップショット（archived / not found は Validation エラー） |
| `build_sender_print_snapshot` | 1 件スナップショット（archived / not found は Validation エラー） |
| `list_print_layout_preferences` | `postcard_type` でオフセット一覧 |
| `save_print_layout_preferences` | オフセット一括保存（クランプ済み） |
| `create_postcard_sends_batch` | PDF 成功後、`print_job_id` + **PDF 生成に使った同一**スナップショット JSON で N 件 INSERT（トランザクション。INSERT 時に DB を再取得しない）。`sent_on` はコマンド内 `chrono::Local::now().date_naive()`。UNIQUE 衝突は冪等成功 |

PDF 生成は**フロント**。Tauri はデータ解決・永続化・送付記録を担当。

### 5.3 フロントエンド

#### 5.3.1 画面・ルート

| 画面 ID | 名称 | パス（案） | 概要 |
|---------|------|-----------|------|
| PRT000 | 印刷種別選択 | `/print/type` | 種別を確定する。年賀状かつ送付年決定時は出し忘れモードも選べる（TOP-49） |
| PRT001 | 印刷対象選択 | `/print/select` | 住所録一覧から複数選択（最大 200） |
| PRT001U | 出し忘れ分の作成 | `/print/unsent-nenga` | 受取済み・未送付の年賀状候補を選ぶ（TOP-49） |
| PRT002 | 差出人確認 | `/print/confirm` | 紐づき差出人の読み取り専用確認（省略可） |
| PRT003 | プレビュー・調整 | `/print/preview` | 種別は固定表示、HTML プレビュー、調整、PDF 生成 |

モック: [PRT000](../mock-up/postcard-print/postcard-print-type-view-mockup.md) / [PRT001](../mock-up/postcard-print/postcard-print-select-view-mockup.md) / [PRT001U](../mock-up/postcard-print/postcard-print-unsent-nenga-select-view-mockup.md) / [PRT002](../mock-up/postcard-print/postcard-print-confirm-view-mockup.md) / [PRT003](../mock-up/postcard-print/postcard-print-preview-view-mockup.md)

**ジョブ状態 / sessionStorage キー**:

| キー | 内容 | 寿命 |
|------|------|------|
| `printJobDraft` | `PrintJobDraft`（選択 ID・除外アラートのみ。`postcardType` / `printJobId` は含めない） | フロー中。SND005 は置換して書く。PRT000 の通常進行では残す。出し忘れ進行とラジオ変更では空にする。リフレッシュ時は通常 PRT001、出し忘れなら PRT001U へ戻す。[キャンセル] で破棄 |
| `printPostcardType` | 直前の `PostcardType`（FR-09 復元用） | セッション。`printJobDraft` と独立 |
| `printNengaSelectMode` | `normal` または `unsent`（TOP-49） | SND005 手渡しと PRT001 入場で `normal`。PRT000 で確定。キャンセル・印刷成功で破棄。不正値は `normal` |

`printJobId` の発行・破棄は §5.1.3 の寿命定義に従う（PDF 失敗時破棄 / INSERT 成功後破棄）。INSERT 失敗中の UUID は React メモリのみ（`printJobPendingId` の sessionStorage 永続化は v1 非採用）。

**draft 同期（stale ID 回復）**:

- PRT001 入場時 prune: 表示中の検索結果・ページ `items` を正に**しない**。リクエスト時点の `draft.addressEntryIds` を `filter_active_address_entry_ids` に渡し、**差集合で適用**する（`setDraft(result)` 置換は禁止）
  - 適用: `requestedIds` のうち結果に無い ID だけ draft から外す。prune 中にユーザーが追加した ID は残す。prune 中に外した ID は戻さない
  - 除外してよいのは archived / not found / 不正 UUID のみ。表示例: 「N 件は削除またはアーカイブ済みのため選択から外しました」
- 一覧未取得（ロード中の空配列）・一覧取得失敗・**`filter_active_address_entry_ids` の IPC/DB 失敗**では draft を**触らない**
- `resolve` 失敗時（方針 B）: エラーの offending ID を draft から除外し PRT001 に残留。残り ID で再実行できる
- [キャンセル]: `printJobDraft` と `printNengaSelectMode` を破棄

#### 5.3.2 レイヤー ID（要求仕様準拠）

```
recipient.postalCode
recipient.address1
recipient.address2
recipient.primaryLast
recipient.primaryFirst
recipient.honorific
recipient.coLast.{n}   // n = 1..3。omitLast 時は非表示
recipient.coFirst.{n}
recipient.coHonorific.{n}  // v1: 全体 honorificPrint を各連名に適用
sender.postalCode
sender.address1
sender.address2
sender.primaryLast
sender.primaryFirst
sender.coLast.{n}      // n = 1..4
sender.coFirst.{n}
```

基準座標 = `layout/<type>LayoutSpec.ts`（mm）。実座標（pt）= `toPt(基準) + layoutOffsets`（ジョブ全体で 1 組。DB prefs と同一スコープ。ページ別・二重のセッション調整層は持たない）。HTML / react-pdf / jsPDF compat への適用は **top-left のまま**（§3.2）。Y 反転は bottom-left 露出経路のみ。

#### 5.3.3 モジュール構成（ハイブリッド）

```
src/features/print/
├── pages/
│   ├── PrintSelectPage.tsx
│   ├── PrintConfirmPage.tsx          # 省略可
│   └── PrintPreviewPage.tsx
├── components/
│   ├── PostcardPreviewCanvas.tsx    # HTML 調整 UI（正: layoutSpec）
│   └── PrintLayerPanel.tsx
├── render/
│   ├── reactPdf/                     # スパイク Pass 時
│   │   ├── AddressPageDocument.tsx
│   │   └── renderPrintPdf.ts
│   └── htmlCapture/                  # スパイク Fail 時
│       └── renderPrintPdf.ts
├── layout/
│   ├── nengaLayoutSpec.ts
│   └── mochuLayoutSpec.ts
├── hooks/
│   └── usePrintJob.ts               # spec → HTML / PDF 座標変換
└── types.ts
```

#### 5.3.4 差出人・宛名の印字ルール

| 項目 | ルール |
|------|--------|
| 宛名氏名 | `primaryLast` + `primaryFirst` + `honorificPrint`（縦書き） |
| 宛名連名 | `omitLast` なら `coLast.{n}` 非出力。`coFirst.{n}` のみ |
| 差出人氏名 | 姓 + 名（敬称・電話なし） |
| 住所分割 | `addressLine1` = 都道府県+市区町村+町名番地、`addressLine2` = 建物 |
| 郵便番号 | 横書き |

Validation: 宛名連名 ≤ 3、差出人連名 ≤ 4（`SenderEntry::MAX_CO_RECIPIENTS`）。

現行実装の住所は 3 分割（都道府県+市区町村 / 町名番地 / 建物）である。長い宛名住所が下端の枠を超えるときの折り返しは [address-print-overflow-wrap-design.md](./address-print-overflow-wrap-design.md)（TOP-41）を正とする。

### 5.4 フロー

```mermaid
flowchart TD
  A[PRT001 対象選択] --> B[resolve_print_job_items]
  B --> C0{AddressEntry archived / not found?}
  C0 -->|Yes| Cfail[エラー表示・PRT001 残留・draft から該当 ID 除外]
  Cfail --> A
  C0 -->|No| C{除外あり?}
  C -->|Yes| D[アラート表示・有効件のみ続行]
  C -->|No| E[PRT002 確認 省略可]
  D --> E
  E --> F[PRT003 種別確定+プレビュー]
  F --> G{位置調整}
  G -->|保存| H[print_layout_preferences]
  H --> F
  G -->|印刷| I[全件再スナップショット]
  I --> J{all-or-nothing OK?}
  J -->|No| K[エラー停止]
  J -->|Yes| L[printJobId 新規 UUID 発行]
  L --> M[PDF 生成]
  M --> N{成功?}
  N -->|Yes| O[create_postcard_sends_batch]
  N -->|No| T[printJobId 破棄・エラー停止]
  O --> R{INSERT 成功?}
  R -->|Yes| P[printJobId 破棄]
  R -->|No| S[UUID 保持・再試行 UI]
  S -->|再試行| O
  P --> Q[PDF保存 / OS印刷任意・完了サマリ]
```

**一括印刷**: all-or-nothing。1 件でも archived / not found なら PDF も送付 INSERT も行わない。

**html2canvas 主経路の一括**: 1 ページずつキャプチャ → 同一 PDF に append → キャンバス解放。同時保持は最大 1 ページ分。0a（react-pdf）Pass 時はこのメモリ方針はスキップ可。

**送付記録タイミング**: PDF 生成成功直後。OS 印刷の成否・キャンセルは問わない。`printJobId` 破棄は §5.1.3（PDF 失敗時または INSERT 成功後）。

---

## 6. エッジケース・エラー処理

| ケース | 動作 |
|--------|------|
| 印刷対象 0 件 | 「1 件以上選択してください」 |
| 200 件超 | 「最大 200 件まで選択できます」 |
| 全件紐づき差出人なし | アラートのみ。プレビューへ進めない |
| 一部のみ差出人未紐づけ / 差出人 archived | 除外宛名をアラート表示。残りで続行 |
| ドラフト ID に AddressEntry archived / not found | `resolve_print_job_items` **全体失敗**。offending ID を draft から除外し PRT001 残留。残りで再実行可 |
| PRT001 入場時の stale ID | `filter_active` 成功時は差集合適用（リクエストに含まれ結果に無い ID のみ除外）。`setDraft(result)` 置換禁止 |
| 一覧未取得 / 取得失敗 / filter IPC・DB 失敗 | draft を変更しない（失敗 ≠ 空成功） |
| [キャンセル] | `printJobDraft` と `printNengaSelectMode` を破棄 |
| 連名上限超過 | Validation エラー。プレビュー入場前にブロック |
| 印刷直前に archived | all-or-nothing で停止、エラー一覧 |
| PDF 生成失敗 | エラー表示。送付記録は行わない。発行済み `printJobId` は破棄（未使用扱い） |
| OS 印刷キャンセル | 送付記録は**変更しない**（既に PDF 成功時に記録済み） |
| 送付 INSERT 失敗 | 「PDF は生成済み。送付記録に失敗しました。[再試行]」。UUID は React メモリ保持。[再試行] は PDF 再生成なし・同一 `print_job_id` で冪等。リフレッシュ後は PRT001 戻り・[再試行] なし |
| 同一 print_job_id 再実行（再試行） | UNIQUE 衝突は冪等成功 |
| プレビュー上の 2 回目 [印刷] | 新 `print_job_id` → 送付行も新規（用紙ジャム・再調整は通常操作） |
| 印刷/再試行の連打 | 実行中は両方 disabled。UUID 二重発行しない |
| html2canvas 一括 200 件 | 逐次 1 ページキャプチャ。全ページ同時ラスタは禁止 |
| レイアウト prefs 未保存離脱 | 確認ダイアログ |
| 種別切替（未保存 offset） | 確認ダイアログ |

---

## 7. テスト方針

| 層 | 内容 |
|----|------|
| domain | スナップショット組み立て、`honorificPrint`（なし→空）、`omitLast`、連名上限 |
| infrastructure | layout prefs CRUD、`postcard_sends` INSERT、UNIQUE 冪等、Local `sent_on` |
| command_tests | `resolve_print_job_items`: AddressEntry archived/not found はコマンド全体失敗、リンク無し・sender archived は除外続行。`filter_active_address_entry_ids`: archived/not found/不正 UUID を落とす・入力順維持・失敗≠空成功・`validate_active` 非流用。両 snapshot の archived エラー、batch send 冪等 |
| frontend | Vitest: layoutSpec 座標、pt 揃え後の結果座標クランプ（top-left）、経路別 Y 変換（主経路は反転なし）、visibility マージ |
| 手動（必須） | 敬称「なし」「御中」「ご家族様」印字、同姓省略 coLast 非表示、HTML vs PDF ±1mm 実寸比較 |
| 手動 | 一括 3 件、途中 archived の all-or-nothing、prefs 未保存離脱、種別切替 |
| 手動 / command | 同一セッション 2 回 [印刷] で `print_job_id` が分かれ送付 2 行になる |
| command | INSERT 失敗 [再試行] が PDF 再生成せず同一 `print_job_id` で冪等成功 |
| command | `sent_on` が JST 0:30 相当でも端末ローカル当日（`Utc::now().date_naive()` では前日にならない） |
| frontend | [印刷]/[再試行] 連打で UUID が 2 つ発行されない |
| frontend | リフレッシュ後に pending UUID が残っても [再試行] を出さない |
| frontend（0b 経路） | 3 ページ一括でもピーク画像バッファが 1 ページ分に収まる |
| frontend | react-pdf / jsPDF compat で Y 反転しない場合、HTML と PDF の始点が同じ象限 |
| frontend（0b） | html2canvas 全面キャプチャは `addImage(..., 0, 0)` でレイヤー単位 Y 反転を重ねない |
| command | ドラフト ID が PRT001 後に AddressEntry archived → resolve 全体失敗 → draft から除外 → 残りで再実行できる |
| frontend | 50 件選択 + `PAGE_SIZE` 20 でリフレッシュしても draft は 50 のまま（表示ページを prune 正にしない） |
| frontend | ロード中・一覧取得失敗・`filter_active` 失敗では draft を空にしない |
| frontend | filter 応答前に追加した ID が差集合適用後も残る（`setDraft(result)` 置換で消えない） |

---

## 8. 実装タスク（参考）

| # | タスク | 依存 |
|---|--------|------|
| **0a** | **スパイク A**: `@react-pdf/renderer` で縦書き+埋め込み日本語フォント+はがき 1 枚 PDF | — |
| **0b** | **スパイク B**: プレビュー HTML の html2canvas + jsPDF（必要なら scale で 350dpi 相当）で同一クライテリア | — |
| 1 | 0a Pass → react-pdf / 0a Fail かつ 0b Pass → html2canvas / **両方 Fail → TOP-28 停止・代替設計** | 0a, 0b |
| 2 | `nengaLayoutSpec` + 印字パイプライン 1 ページ | 1 |
| 3 | migration: `print_layout_preferences`, `postcard_sends` | — |
| 4 | Tauri: `resolve_print_job_items` + `filter_active_address_entry_ids` + snapshot + prefs + batch send | 3 |
| 5 | PRT001 + ジョブ state（sessionStorage）+ 入場時 prune | 4 |
| 6 | PRT002 確認（省略可） | 4 |
| 7 | PRT003 HTML プレビュー + レイヤー調整 | 2, 4 |
| 8 | PDF 生成 + 送付記録連携 | 7 |
| 9 | `mochu` テンプレート差分 | 2 |
| 10 | 一括印刷（多ページ PDF + all-or-nothing）。**html2canvas 主経路時は 1 ページ逐次キャプチャ・同時保持 1 枚**（0a Pass ならスキップ可） | 8 |

**タスク 0 共通成否基準**（0a / 0b 同一）:

- 官製はがき実寸（100×148mm）で氏名+住所+敬称が縦書きで読める PDF が 1 枚
- 郵便番号のみ横書き
- 埋め込み日本語フォント（例: Noto Serif JP）のライセンス確認・記載済み

**経路決定**:

| 0a (react-pdf) | 0b (html2canvas) | 主経路 |
|----------------|------------------|--------|
| Pass | — | `@react-pdf/renderer` |
| Fail | Pass | html2canvas + jsPDF |
| Fail | Fail | **TOP-28 着手不可**。WebView 印刷 / グリフ回転等を設計に戻す |

横書きオプションの v1 必須化は行わない（要求仕様の縦書きを維持）。

---

## 9. 未決事項

| 項目 | 内容 | 扱い |
|------|------|------|
| CSV 印刷経路 | v1.1 CSV と合わせて設計 | 非スコープ |
| OS 印刷の具体 API | PDF 保存後シェル open 等 | TOP-28 で Windows 優先 |
| PostcardSend 一覧 UI | CRUD・受取連携 | [postcard-send-v1-design.md](./postcard-send-v1-design.md)（TOP-18 / TOP-27） |
| PDF パスワード保護 | requirements §5 | v1 非対応・§2.2 に明記 |
| 連名敬称個別レイヤー | 要求仕様の coHonorific n | v1 は全体 honorific を適用 |
| PRT002 省略可否 | UX 次第 | 実装時に判断可 |

---

## 10. 自己レビュー記録（設計時）

```
- [x] Issue 要件の充足（ブロッカー）
- [x] 機能矛盾なし（ブロッカー）— FR-02/§5.3.1/一括方針を紐づき差出人に統一
- [x] 実装済み機能との整合（ブロッカー）— nenga/mochu、Honorific、MAX_CO_RECIPIENTS
- [x] 方針・要件・アーキテクチャとの整合（ブロッカー）
- [x] print_job_id 寿命 — PDF 開始発行・PDF失敗時破棄・INSERT 成功後破棄・[印刷]/[再試行] 分離（PR #8 review 5060982103）
- [x] sent_on — Rust `chrono::Local` 固定・フロント非送信・JST 0:30 テスト追記
- [x] タスク 0 — 0a/0b 二軸スパイク・両方 Fail で TOP-28 停止
- [x] タスク 10 — html2canvas は 1 ページ逐次・同時保持 1 枚（0a Pass 時スキップ可）
- [x] クランプ — pt 揃え後の結果座標（top-left）・Y 反転は経路依存・ジョブ共通 offset
- [x] PRT001 モック — 除外行チェック不可・選択数から除外・住所録導線・ADDR001
- [x] 種別 — デフォルト `nenga`・復元キーは `printPostcardType`（draft と分離）
- [x] printJobPendingId — v1 は React メモリのみ（sessionStorage 非採用）
- [x] AddressEntry archived at resolve — コマンド全体失敗（方針 B）+ draft から offending ID 除外で再試行可
- [x] 入場時 prune — `filter_active`（成功時差集合適用・入力順・失敗時 draft 不変・validate_active 非流用）（review 5124742675）
- [x] 改善点は対応済み、または未決事項に移した
```
