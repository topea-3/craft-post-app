# 年賀状の出し忘れ分作成 — 設計書

- **Linear Issue**: [TOP-49](https://linear.app/topea-3/issue/TOP-49/年賀状を送付してない宛名住所と受取履歴を照らして出してない年賀状を作成する) 年賀状を送付してない宛名住所と受取履歴を照らして出してない年賀状を作成する
- **ステータス**: Reviewed
- **最終更新**: 2026-12-20

---

## 1. 背景・目的

年賀状シーズン中に、その送付年の年賀状を受け取った相手へ、まだ年賀状を送っていない分をまとめて宛名印刷できるようにする。出し忘れの作成は主に 1 月を想定する。年の決め方は、既存の年賀状送付年ルール（TOP-34）と同じにする。

一覧の各宛名では、年賀状送付対象外をこの画面で ON / OFF 切り替えできる。間違って切り替えたときも、同じ画面で戻せる。対象外のまま、または前年に喪中を受け取っている宛名は作成しない。

---

## 2. スコープ

### 対象

| 領域 | 内容 |
|------|------|
| 印刷導線 | 宛名印刷の年賀状作成に「出し忘れ分を作成」モードを追加する |
| 候補抽出 | 送付年 Y の年賀状受取があり、送付年 Y の年賀状送付がない有効な宛名 |
| 対象外の見直し | 一覧上で `nenga_send_target` を TRUE / FALSE のどちらにも切り替えられる |
| 作成除外 | 対象外のまま、前年喪中、差出人未解決の宛名は印刷へ進めない |
| 選択 | 作成できる行はチェックボックス。初期はすべて ON |
| 以降の印刷 | 既存の PRT002 → PRT003 → PDF → 送付記録を使う |

### 非スコープ

- 喪中はがきの出し忘れ作成
- 通常の印刷対象選択（PRT001）の候補条件変更
- 送付状況画面、手動送付、見直し一覧（ADDR005）の変更
- 年の手動選択
- テスト印刷期間での本モード利用
- CSV、バックアップ形式、新規テーブル

### ユーザー確認（2026-12-20）

| 論点 | 決定 |
|------|------|
| 作業ブランチ | `develop` から `feature/TOP-49_unsent-nenga-from-receipt` |
| 年の意味 | 出し忘れは 1 月中の作成を想定する。年は既存の年賀状送付年ルールと同じ。画面で年は選ばない |
| テスト印刷 | 2/1〜10/31 はこのモードを使えない |
| 一覧 | 対象外と前年喪中も出す。対象外は付け直せる。喪中と対象外のままは作成チェック不可。作成できる行だけ初期チェック ON |
| 対象外の切替 | 出し忘れ画面では対象外を ON ⇔ OFF できる。間違って OFF にしたときも同じ画面で戻せる（2026-12-20 追加） |

---

## 3. 要件

### 機能要件

| ID | 要件 |
|----|------|
| FR-01 | PRT000 で種別が年賀状、かつ送付年が決まるとき、「通常の宛名選択」と「出し忘れ分を作成」を選べる |
| FR-02 | 種別が喪中、または年賀状のテスト印刷期間では、「出し忘れ分を作成」を選べない |
| FR-03 | 照合年 Y は、サーバの Local 今日に対する `decide_send_year(nenga)` の送付年とする。フロントは年を渡さない |
| FR-04 | 一覧の母集団は、有効な住所録のうち、`receipt_year = Y` かつ `category = nenga` の有効な受取が 1 件以上あり、かつ `send_year = Y` かつ `postcard_type = nenga` の有効な送付が 0 件の宛名 |
| FR-05 | 母集団には、年賀状送付対象外と、`receipt_year = Y - 1` の有効な喪中受取がある宛名も含める |
| FR-06 | 一覧の各行で、年賀状送付対象外を ON / OFF 切り替えできる。OFF にして他の作成条件を満たせば作成チェックを ON にする。ON にした行は作成チェックを外し、作成不可にする |
| FR-07 | 作成チェックは、対象かつ前年喪中なし、かつ差出人が解決できる行だけ付けられる。初期表示では、その行をすべて ON にする |
| FR-08 | 対象外のまま、前年喪中、差出人未解決の行は作成しない。見出しチェックは作成できる行だけを対象にする |
| FR-09 | 「確認へ進む」は作成チェックが 1 件以上 200 件以下のときだけ進める。以降は既存の差出人確認・プレビュー・印刷・送付記録を使う |
| FR-10 | 出し忘れモード中の PRT002 / PRT003 の戻り先・再入場先は、通常の PRT001 ではなく出し忘れ選択画面とする |
| FR-11 | 年賀状かつ送付年決定時の `create_postcard_sends_batch` は、現行どおり喪中と対象外を拒否する。本モード専用の送付作成経路は作らない |

### 非機能要件

- オフライン完結（SQLite / Tauri）
- 受取・送付の有無は `receipt_year` / `send_year` と種別で判定する。日付文字列から年を再計算しない
- 「今日」は `chrono::Local`。フロントの `toISOString` 年は使わない
- 一覧取得、フラグ切替、印刷進行は fail-closed。取得失敗を空成功にしない
- フラグ切替は 1 トランザクション。住所録の通常更新と同じく、楽観ロックは足さない

---

## 4. 現状分析

### 関連 docs

| ドキュメント | 関係 |
|-------------|------|
| [postcard-address-print-v1-design.md](./postcard-address-print-v1-design.md) | 印刷フロー、上限 200、`printJobDraft`、差出人除外 |
| [mochu-print-exclusion-v1-design.md](./mochu-print-exclusion-v1-design.md) | 送付年決定、`receipt_year` / `send_year`、前年喪中除外、テスト印刷 |
| [nenga-send-target-v1-design.md](./nenga-send-target-v1-design.md) | `nenga_send_target`。年賀状印刷では対象外を選択不可。ADDR005 は FALSE にする一括更新だけを持つ |
| [postcard-receipt-v1-design.md](./postcard-receipt-v1-design.md) | 受取は住所録 1:N。匿名は `address_entry_id` NULL |
| [postcard-send-v1-design.md](./postcard-send-v1-design.md) | 送付は住所録必須。印刷と手動の両方が `postcard_sends` |
| [address-domain-v1.md](../domain/address-domain-v1.md) | `nengaSendTarget` |

### 関連実装

| 領域 | 現状 | ギャップ |
|------|------|----------|
| PRT000 | 種別だけ選び `/print/select` へ進む | 年賀状かつ送付年決定時にモード選択を足す |
| PRT001 | 住所録全体から選ぶ。年賀状では喪中と対象外を選択不可 | 出し忘れ専用の選択画面が無い |
| `resolve_send_year` | Local 今日で送付年またはテスト印刷を返す | 出し忘れの可否判定に再利用する |
| 受取 / 送付 | `receipt_year` / `send_year` と種別で検索できる | 受取あり・送付なしの anti-join が無い |
| `nenga_send_target` | FALSE にする一括更新と、対象外 ID 一覧がある | TRUE に戻す専用コマンドが無い。出し忘れ画面では ON / OFF の両方に使う |
| `create_postcard_sends_batch` | 年賀状かつ送付年決定時に喪中と対象外を拒否 | 本モードでも同じ防衛を使う |
| PRT002 / PRT003 | 戻り先と再入場先が `/print/select` 固定 | 出し忘れモードでは戻り先を切り替える |
| migration | `0008` で年カラム、`0009` で対象フラグ | 新規テーブルは不要 |

### ギャップ

照会コマンド → フラグを TRUE に戻すコマンド（FALSE は既存の一括更新を再利用） → PRT000 のモード → 出し忘れ選択画面 → PRT002 / PRT003 の戻り先。DB スキーマは変えない。

---

## 5. 設計

### 5.1 データモデル / DB

新規 migration は置かない。既存の次を使う。

- `address_entries.nenga_send_target`（1 = 対象、0 = 対象外）
- `postcard_receipts.receipt_year` / `category` / `deleted_at` / `address_entry_id`
- `postcard_sends.send_year` / `postcard_type` / `deleted_at` / `address_entry_id`

#### 5.1.1 年 Y

`base_date` は `PostcardSend::local_today()`。

| 今日 | `decide_send_year(nenga)` | 本モード |
|------|---------------------------|----------|
| 1/1〜1/31 | `Year(当年)` | 使える。1 月の作成はこの行 |
| 11/1〜12/31 | `Year(翌年)` | 使える。受取がまだ無ければ一覧は空になりうる |
| 2/1〜10/31 | `TestPrint` | 使えない |

Issue の例「年度 2026 に年賀状を受け取り、送付年 2026 の送付が無い」は、1 月作成時の Y = 2026 に相当する。

喪中の参照年は現行の年賀状印刷と同じく `Y - 1`。

#### 5.1.2 候補抽出

```sql
SELECT ae.id
FROM address_entries ae
WHERE ae.archived_at IS NULL
  AND EXISTS (
    SELECT 1 FROM postcard_receipts r
    WHERE r.address_entry_id = ae.id
      AND r.deleted_at IS NULL
      AND r.category = 'nenga'
      AND r.receipt_year = ?  -- Y
  )
  AND NOT EXISTS (
    SELECT 1 FROM postcard_sends s
    WHERE s.address_entry_id = ae.id
      AND s.deleted_at IS NULL
      AND s.postcard_type = 'nenga'
      AND s.send_year = ?  -- Y
  )
ORDER BY
  COALESCE(ae.primary_kana_last, ae.primary_last),
  COALESCE(ae.primary_kana_first, ae.primary_first),
  ae.id
```

あわせて、各宛名について次を返す。

- `nenga_send_target`
- `previous_year_mochu`: `receipt_year = Y - 1` かつ `category = mochu` の有効受取があるか

判定の細部:

- 年賀状受取が 1 件でもあれば「受け取った」
- `category = other` と喪中受取は、当年の年賀状受取に数えない
- 匿名受取（`address_entry_id IS NULL`）はどの宛名にも結び付かない
- 論理削除済みの受取・送付は見ない
- 手動送付も、同じ年・年賀状なら「送った」に数える
- アーカイブ済み宛名は出さない
- 対象外・前年喪中は SQL で落とさず、画面で作成不可にする

#### 5.1.3 フラグの切替

対象外を OFF にする（対象へ戻す）:

```sql
UPDATE address_entries
SET nenga_send_target = 1,
    updated_at = ?
WHERE id = ?
  AND archived_at IS NULL
  AND nenga_send_target = 0
```

対象外を ON にする:

```sql
UPDATE address_entries
SET nenga_send_target = 0,
    updated_at = ?
WHERE id = ?
  AND archived_at IS NULL
  AND nenga_send_target = 1
```

- 更新できた行数を `updated_count` とする
- 存在しない、アーカイブ済み、すでに目的の値の ID は `skipped_count`
- 連名テーブルは触らない
- フラグを切り替えても、受取・未送付の候補条件は変わらない。行は一覧に残す

### 5.2 API / Tauri コマンド

DTO は現行どおり snake_case。

| コマンド | 契約 |
|----------|------|
| `list_unsent_nenga_from_receipts` | 引数なし。今日がテスト印刷なら Validation。候補を全件返す（上限 2000）。超過は Validation。応答は `{ year, items }` |
| `enable_nenga_send_targets` | 引数 `ids: Vec<String>`。空は Validation。2000 件超は Validation。重複 ID は除去。戻り値 `{ updated_count, skipped_count }`。対象外を OFF にする |
| 既存 `disable_nenga_send_targets` | 対象外を ON にする。契約は TOP-35 のまま。出し忘れ画面は 1 件単位で呼んでよい |
| 既存 `resolve_send_year` | PRT000 のモード可否に使う |
| 既存 `resolve_print_job_items` | 確認へ進むとき、現行どおり差出人解決と archived 判定を行う |
| 既存 `create_postcard_sends_batch` | 変更しない |

`list_unsent_nenga_from_receipts` の 1 件は、一覧表示に足る `id`、氏名、連名、敬称、郵便番号、住所、`nenga_send_target`、`previous_year_mochu`。メモは返さない。差出人ラベルは現行 PRT001 と同じく、画面側で紐づけを解決する。

年と候補の正はサーバに置く。画面が `receipt_year` や送付年を組み立てて既存 search を組み合わせない。

ユーザー向け Validation 文言:

| 条件 | 文言 |
|------|------|
| テスト印刷期間 | 「出し忘れ分の作成は、年賀状の送付年が決まる期間だけ使えます。」 |
| 候補が 2000 件超 | 「候補が 2000 件を超えています。条件を確認してください。」 |
| 対象へ戻す ID が空 | 「対象に戻す宛名を選択してください。」 |
| 対象へ戻す件数が 2000 件超 | 「一度に更新できるのは 2000 件までです。」 |
| 対象外にする ID が空 | 既存の「更新する宛名を選択してください。」 |
| 対象外にする件数が 2000 件超 | 既存の「一度に更新できるのは 2000 件までです。」 |

取得失敗のリポジトリエラーは既存と同様にログへ出し、固定コードを返す（`PRINT_UNSENT_NENGA_LIST_FAILED`、`ADDR_NENGA_TARGET_ENABLE_FAILED`、対象外 ON は既存の `ADDR_NENGA_TARGET_DISABLE_FAILED`）。画面はそのコードをそのまま出さず、固定メッセージにする。

本コマンドを直接呼ばれても、テスト印刷なら一覧を返さない。

### 5.3 フロントエンド

#### 5.3.1 モードの保持

`sessionStorage.printNengaSelectMode` に `normal` または `unsent` を持つ。`printJobDraft` と `printPostcardType` とは別キーにする。

- PRT000 でモードを確定してから選択画面へ進む
- キャンセル、印刷完了、フロー離脱で `normal` に戻すかキーを消す
- キーが無い、または不正なときは `normal` とみなす

#### 5.3.2 種別選択（PRT000）

種別が年賀状で、`resolve_send_year` が `year` のとき、作成方法を出す。

- 通常の宛名選択（初期値）
- 出し忘れ分を作成

「宛名選択画面へ」は、通常なら `/print/select`、出し忘れなら `/print/unsent-nenga`。

種別が喪中、またはテスト印刷のときは作成方法を出さず、従来どおり `/print/select` へ進む。テスト印刷の年賀状では、出し忘れを使えない旨を 1 行添える。

#### 5.3.3 出し忘れ選択（PRT001U）

- 画面 ID: `PRT001U`
- パス: `/print/unsent-nenga`
- 入場時、種別が年賀状でない、モードが `unsent` でない、または送付年が決まらないときは PRT000 へ戻す

画面タイトル「出し忘れ分の作成」。送付年 Y を表示する。説明は「Y 年の年賀状を受け取り、まだ Y 年の年賀状を送っていない宛名」であること。

列: 作成チェック、年賀状対象外、氏名＋敬称、住所、差出人、状態。

状態ラベルの優先順（上が優先）:

1. 確認中（差出人未解決）
2. 喪中
3. 対象外
4. 除外（差出人未紐づけ / 差出人 archived）
5. OK

「年賀状対象外」は行ごとのチェックボックスとする。ON = `nenga_send_target = false`、OFF = `true`。初期値は、取得値が対象外なら ON、対象なら OFF。切り替えは即時保存する。確認ダイアログは出さない。失敗時は直前の値に戻し、「年賀状送付対象の更新に失敗しました。時間をおいて再度お試しください。」を出す。

| 状態 | 作成チェック | 年賀状対象外 |
|------|--------------|--------------|
| OK | 可。初期 ON | 切替可。初期 OFF |
| 対象外 | 不可 | 切替可。初期 ON |
| 喪中 | 不可 | 切替可。作成は喪中のまま不可 |
| 除外 | 不可 | 切替可。差出人の導線は現行 PRT001 と同じ |

- 表示は 20 件ずつ。チェック状態は全候補分を保持し、ページをまたいで残す
- 見出しチェックは、読み込んだ全候補のうち作成できる行だけを ON/OFF する
- 作成できる行が 200 件を超えても初期はすべて ON にする。「確認へ進む」は 201 件以上なら押せない。「最大 200 件まで選択できます」
- 201 件目を後から足す操作は、現行 PRT001 と同じく追加不可にはしない。出し忘れは初期全選択が要件なので、超過時は進行を止めて外してもらう
- チェック状態は PRT001U の画面 state で持つ。`printJobDraft` へ書くのは「確認へ進む」が 1 件以上 200 件以下のときだけにする。既存 draft 読み込みの 200 件切り詰めに、超過分を黙って落とさせない
- 「確認へ進む」は作成チェックが付いた ID だけを `printJobDraft` に書き、`resolve_print_job_items` を呼ぶ
- 作成チェックは差出人が解決できる行だけなので、通常は差出人除外が draft に入らない。万一残っていれば、現行 `resolve_print_job_items` どおり除外して有効件だけで進む。宛名 archived / not found は現行どおり全体失敗
- 0 件: 「この送付年で、出し忘れの候補はありません。」
- 取得失敗: 「出し忘れ一覧の取得に失敗しました。時間をおいて再度お試しください。」取得が終わるまで進行しない
- 対象外を OFF にした成功後、その行が作成できるなら作成チェックを ON にする
- 対象外を ON にした成功後、その行の作成チェックを外し、作成不可にする
- フラグ切替のあと、一覧の母集団は取り直さなくてよい。行は残す
- キャンセルは draft とモードを破棄し、住所録一覧へ戻る

通常の PRT001 に、出し忘れ候補以外の住所録を混ぜない。

#### 5.3.4 確認・プレビュー（PRT002 / PRT003）

レイアウト、PDF、送付記録は変えない。次だけモードを見る。

| 場面 | `unsent` のとき |
|------|-----------------|
| 選択 0 件で戻す | `/print/unsent-nenga` |
| 戻る | `/print/unsent-nenga` |
| resolve 失敗で選択画面へ戻す | `/print/unsent-nenga` |
| プレビュー再入場で items が無い | `/print/unsent-nenga` |

テスト印刷バナーは、本モードでは送付年が決まる期間しか入れないため出さない。

### 5.4 フロー

```mermaid
flowchart TD
  A[PRT000 種別選択] --> B{年賀状かつ送付年あり?}
  B -->|いいえ| C[通常の PRT001]
  B -->|はい| D{出し忘れ分を作成?}
  D -->|いいえ| C
  D -->|はい| E[PRT001U 候補取得]
  E --> F[作成できる行を全チェック]
  F --> G{対象外を切り替える?}
  G -->|はい| F
  G -->|いいえ| H{1件以上 200件以下?}
  H -->|いいえ| F
  H -->|はい| I[resolve_print_job_items]
  I --> J[PRT002]
  J --> K[PRT003 印刷]
  K --> L[create_postcard_sends_batch]
```

---

## 6. エッジケース・エラー処理

| ケース | 扱い |
|--------|------|
| 同一年に年賀状受取が複数 | 1 件でもあれば候補に含める |
| 当年に喪中だけ受け取った | 年賀状受取が無いので一覧に出さない |
| 当年に年賀状を受け取り、前年喪中もある | 一覧には出す。状態は喪中。作成しない |
| 対象外かつ前年喪中 | ラベルは喪中。対象外は切り替えできる。作成はしない |
| 対象外かつ差出人未紐づけ | ラベルは対象外。対象外を OFF にしたあと差出人が無ければ除外 |
| 対象外を間違って OFF にした | 同じ行で対象外を ON に戻せる。作成チェックは外れる |
| 対象だった行を対象外にした | 行は一覧に残る。作成チェックは外れる。再度 OFF にできる |
| 匿名受取、論理削除済み受取 | 判定に使わない |
| 論理削除済み送付だけがある | 未送付として扱う |
| 手動で年賀状送付済み | 一覧に出さない |
| 一覧取得後に送付を登録してから印刷 | 候補条件は再判定しない。通常印刷と同じく、意図した再印刷は別送付行になりうる |
| アーカイブ済み宛名 | 一覧に出さない。フラグ切替は skip |
| フラグ切替の失敗 | チェックを直前の値に戻す。一覧はそのまま |
| 作成チェック 201 件以上 | 進行しない。ユーザーが外す |
| テスト印刷中に URL で PRT001U を開く | 一覧コマンドが Validation。画面は PRT000 へ戻す |
| 11〜12 月にモードを使う | 許可する。Y は翌年。その年の年賀状受取が無ければ 0 件 |
| 日付が 2/1 を跨いだ | 次の一覧取得または入場判定で使えなくなる |
| 年の変更中の古い応答 | 本モードに年入力は無い。入場し直し以外では年は変わらない |
| 通常モードの draft が残ったまま出し忘れへ入る | PRT000 でモードを切り替えた時点で `printJobDraft` を空にする |

---

## 7. テスト方針

| 層 | 観点 |
|----|------|
| domain | 既存の `decide_send_year` を使い、1 月は当年、11〜12 月は翌年、2〜10 月はテスト印刷であること |
| repository | 年賀状受取あり・未送付だけ出る。送付済み、other のみ、喪中のみ、削除済み受取、匿名、archived は出ない。対象外と前年喪中は出てフラグが付く。手動送付も送付済み |
| command | テスト印刷で一覧が Validation。2000 件超。フラグを TRUE / FALSE にする updated / skipped、空 ID、2000 件超。印刷 batch は現行の喪中・対象外拒否のまま |
| frontend | PRT000 は年賀状かつ送付年ありのときだけ出し忘れを選べる。喪中とテスト印刷では選べない。PRT001U は作成できる行だけ初期 ON。対象外と喪中は作成チェック不可。対象外は ON / OFF 切り替えできる。OFF のあと ON に戻せる。201 件以上では進めない。PRT002 / PRT003 の戻り先がモードで切り替わる。一覧失敗で進行できない |

---

## 8. 実装タスク（参考）

1. `list_unsent_nenga_from_receipts` の repository / command
2. `enable_nenga_send_targets`。対象外を ON にする操作は既存 `disable_nenga_send_targets` を使う
3. PRT000 のモード選択と `printNengaSelectMode`
4. PRT001U
5. PRT002 / PRT003 の戻り先切替
6. 関連テスト
7. 本設計と同時に更新した docs / mock-up との差分が出たら実装時に合わせる

---

## 9. 未決事項

なし。

一覧取得後に別経路で送付した場合の再判定なしは、通常印刷が再印刷を許す現行方針に合わせた決定である。

---

## 変更履歴

| 日付 | 内容 |
|------|------|
| 2026-12-20 | 初版。TOP-49。年は既存の送付年ルール、テスト印刷では使わない、対象外と前年喪中は一覧に出して作成不可。 |
| 2026-12-20 | 出し忘れ画面で年賀状対象外を ON / OFF 切り替えできるようにした。 |
