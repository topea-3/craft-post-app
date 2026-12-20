# ヘルプからのライセンス確認 — 設計書

- **Linear Issue**: [TOP-42](https://linear.app/topea-3/issue/TOP-42/アプリのヘルプメニューからライセンスを確認できる) アプリのヘルプメニューからライセンスを確認できる
- **ステータス**: Reviewed
- **最終更新**: 2026-12-20

---

## 1. 背景・目的

配布物には本体の MIT ライセンスと、埋め込みフォント Noto Serif JP の OFL 全文、第三者通知を同梱している（TOP-33、[license-decision.md](../project-setup/license-decision.md)）。インストーラのライセンス画面とインストール先のファイルでは読めるが、起動後のアプリ画面からは確認できない。

利用者が、日常操作と同じ画面から、同梱しているライセンス本文をオフラインで読めるようにする。

---

## 2. スコープ

### 対象

| 領域 | 内容 |
|------|------|
| 入口 | 既存サイドバーに「ヘルプ」を追加する |
| 画面 | `/help` で同梱ライセンス本文をアプリ内表示する |
| 本文 | 本体 MIT、第三者通知、Noto Serif JP の OFL 全文 |
| 読み込み | Tauri コマンドが同梱ファイルだけを読む。利用者がパスを渡さない |

### 非スコープ

- Windows のウィンドウメニューバー（「ヘルプ」メニュー）の新設
- OS の既定アプリで同梱ファイルを開く操作
- オンラインでのライセンス確認、利用許諾の同意フロー、アクティベーション
- 依存ライブラリすべてのライセンス一覧の自動生成
- `noto-serif-jp-README.md` の画面表示（補足メモであり、ライセンス本文ではない）
- ヘルプの他項目（操作説明、問い合わせ先、バージョン情報の専用画面）
- DB スキーマ、バックアップ形式、更新確認の変更

### ユーザー確認（2026-12-20）

| 論点 | 決定 |
|------|------|
| 作業ブランチ | `develop` から `feature/TOP-42_help-menu-license` |
| 入口 | 既存サイドバーに「ヘルプ」を追加する。ウィンドウメニューバーは作らない |
| 表示範囲 | 同梱済みの本体 MIT、第三者通知、OFL 全文をすべて見られる |
| 見せ方 | アプリ内の画面で本文を表示する |

---

## 3. 要件

### 機能要件

| ID | 要件 |
|----|------|
| FR-01 | サイドバーのナビ末尾（「バックアップ」の次）に「ヘルプ」を置く。遷移先は `/help` |
| FR-02 | `/help` の見出しは「ヘルプ」。その中に「ライセンス」節を置く |
| FR-03 | ライセンス節では、次の 3 文書を切り替え表示する。初期表示は本体ライセンス（MIT） |
| FR-04 | 3 文書の識別子、表示名、読むファイルは固定とする。`app` → `licenses/LICENSE`（「本体ライセンス（MIT）」）、`thirdPartyNotices` → `licenses/THIRD_PARTY_NOTICES.md`（「第三者通知」）、`notoSerifJpOfl` → `licenses/noto-serif-jp-OFL.txt`（「Noto Serif JP（OFL）」） |
| FR-05 | 本文はファイルの文字列をそのまま出す。Markdown や HTML として解釈しない。改行と空白は保持する |
| FR-06 | 読み込み中は「ライセンスを読み込んでいます。」を出す。成功するまで本文は出さない |
| FR-07 | 読み込みに失敗したときは「ライセンス情報を読み込めませんでした。」を出し、本文は出さない |
| FR-08 | Tauri コマンド `get_bundled_licenses` は、上記 3 ファイルの本文をまとめて返す。引数でパスやファイル名を受け取らない |
| FR-09 | 読む場所は、まずアプリの resource ディレクトリ配下の `licenses/`。3 ファイルが揃っているときはそこだけを読む。resource の `licenses/` が無い、または 3 ファイルがどれも無いときだけ、開発用に `src-tauri/licenses/` を読む。resource に一部だけあるとき、フォールバック先にも無いとき、UTF-8 として読めないときは失敗とする |
| FR-10 | コマンドは DB を使わない。ネットワークも使わない |

### 非機能要件

- 日常利用はオフラインのまま。ライセンス表示のために通信しない
- 画面に出す失敗文言は固定の日本語。OS やライブラリの英語メッセージはそのまま出さない。詳細は開発者ツールへ残してよい
- 本文の最大長は制限しない。現状の同梱ファイルはいずれも数十 KB 未満である
- WebView の CSP は変えない。ファイル読み込みは Rust 側で行う
- 確認ダイアログやバックアップ処理で `.app-layout` が `inert` のあいだは、既存どおりサイドバーも操作できない

---

## 4. 現状分析

### 関連 docs

| ドキュメント | 関係 |
|-------------|------|
| [license-decision.md](../project-setup/license-decision.md) | 本体 MIT と OFL 同梱の決定。本機能はその配布物をアプリ内で読む |
| [requirements-and-constraints.md](../overview/requirements-and-constraints.md) | 日常利用はオフライン完結。オンラインのライセンス確認は対象外のまま |
| [architecture-overview.md](../overview/architecture-overview.md) | UI は React。ファイルアクセスは Tauri 側 |
| [app-updater-design.md](./app-updater-design.md) | サイドバー操作、固定の日本語エラー、HTML を解釈しない方針を踏襲する |
| [release-workflow.md](../project-setup/release-workflow.md) | `src-tauri/licenses/` をインストーラ／アプリ資源に同梱する |

### 関連実装

| 実装 | 現状 |
|------|------|
| `src/App.tsx` | サイドバー項目は住所録〜バックアップ。ヘルプは無い。ルートも `/help` は無い |
| `src-tauri/tauri.conf.json` | `bundle.resources` に `licenses/LICENSE`、`licenses/THIRD_PARTY_NOTICES.md`、`licenses/noto-serif-jp-OFL.txt`、`licenses/noto-serif-jp-README.md` |
| `src-tauri/licenses/` | 配布用コピー。第三者通知内のリンクは同じフォルダ内の相対パス |
| `src-tauri/capabilities/default.json` | `core:default` など。ファイルシステムプラグインは無い |
| Tauri コマンド | DB 系が中心。同梱テキストを返すコマンドは無い |
| サイドバー下部 | `UpdateChecker` がある。「更新を確認」はページ遷移しない |

### ギャップ

- 起動後にライセンス本文へ到達する UI が無い
- 同梱ファイルをフロントへ渡す API が無い
- 第三者通知は Markdown だが、アプリ内でリンク遷移させると resource 上の別ファイルを開く必要が出る。本設計では本文をプレーンテキストで出し、OFL 全文は別タブで読む

---

## 5. 設計

### 5.1 データモデル / DB

変更しない。マイグレーションも追加しない。

表示対象はリポジトリ上の次のファイルと、その配布コピーである。

| document id | 正本（開発時フォールバック） | 配布時 |
|-------------|------------------------------|--------|
| `app` | `src-tauri/licenses/LICENSE` | resource の `licenses/LICENSE` |
| `thirdPartyNotices` | `src-tauri/licenses/THIRD_PARTY_NOTICES.md` | resource の `licenses/THIRD_PARTY_NOTICES.md` |
| `notoSerifJpOfl` | `src-tauri/licenses/noto-serif-jp-OFL.txt` | resource の `licenses/noto-serif-jp-OFL.txt` |

CI はルート `LICENSE` と `src-tauri/licenses/LICENSE`、および OFL 正本と配布コピーの一致を既に検証している。画面はその配布コピーを読む。

### 5.2 API / Tauri コマンド

コマンド名: `get_bundled_licenses`

引数: なし

成功時の戻り値:

```ts
type BundledLicenseDocument = {
  id: 'app' | 'thirdPartyNotices' | 'notoSerifJpOfl'
  title: string
  body: string
}

type BundledLicensesDto = {
  documents: BundledLicenseDocument[]
}
```

- `documents` は FR-04 の順でちょうど 3 件
- `title` は FR-04 の表示名
- `body` はファイル全文

失敗時: 文字列 `"ライセンス情報を読み込めませんでした。"` を返す。フロントはこの文言をそのまま表示してよい。

読み込み手順:

1. `app.path().resolve("licenses/<file>", BaseDirectory::Resource)` で 3 ファイルの有無を見る
2. 3 ファイルが揃っていれば、resource 側だけを UTF-8 で読む
3. resource の `licenses/` が無い、または 3 ファイルがどれも無いときは、3 ファイルとも `CARGO_MANIFEST_DIR/licenses/` から読む（`tauri dev` で resource が未配置のとき用）
4. resource に一部だけあるとき、フォールバック先の欠落、I/O 失敗、UTF-8 不正はコマンド失敗

resource に 3 ファイルが揃っている配布ビルドでは、開発用ディレクトリを読まない。

フロントから任意パスを受けないため、パストラバーサルは起きない。capabilities に fs 権限は足さない。

実装の置き場は、既存の単発コマンドと同様に `src-tauri/src/lib.rs` の `*_impl` と `#[tauri::command]` でよい。ファイル I/O だけなので DB の `State` は取らない。必要なら `AppHandle` を取る。

### 5.3 フロントエンド

| 項目 | 内容 |
|------|------|
| ナビ | `navigationItems` の末尾に `{ to: '/help', label: 'ヘルプ' }` |
| ルート | `{ path: 'help', element: <HelpPage /> }` |
| 配置 | `src/features/help/HelpPage.tsx` |
| 呼び出し | `invoke('get_bundled_licenses')` |
| 初期状態 | マウント時に 1 回読む。再読み込みボタンは置かない |
| 切替 | 3 文書はタブ（`role="tablist"`）。選択中の `body` だけを表示する |
| 本文 | `<pre>` 相当。`white-space: pre-wrap`。等幅でなくてよい。横にはみ出す長い行は折り返す |
| スタイル | 既存のページ見出し・本文のトーンに合わせ、`App.css` にヘルプ用の最小限を足す |

画面の骨子:

```
ヘルプ

ライセンス

[本体ライセンス（MIT）] [第三者通知] [Noto Serif JP（OFL）]

（選択中の本文）
```

第三者通知の Markdown リンクは、本文中にパス文字列として見える。OFL 全文は隣のタブで読める。リンクをクリックしてファイルを開く操作は作らない。

サイドバーの「ヘルプ」は、他項目と同じ `NavLink` にする。`/help` にいるときアクティブ表示する。

### 5.4 フロー

```mermaid
flowchart TD
  sidebar[サイドバーのヘルプ] --> help["/help"]
  help --> invoke[get_bundled_licenses]
  invoke --> resolve{resource の licenses の状態}
  resolve -->|3 ファイル揃っている| readRes[resource の licenses を読む]
  resolve -->|ディレクトリが無い、または 3 ファイルとも無い| readDev[src-tauri/licenses を読む]
  resolve -->|一部だけある| err[固定の失敗文言]
  readRes --> ok{3 件とも読めたか}
  readDev --> ok
  ok -->|はい| tabs[タブで本文を表示]
  ok -->|いいえ| err
```

---

## 6. エッジケース・エラー処理

| 状況 | 扱い |
|------|------|
| 読み込み中に別画面へ移る | 戻ってきたら再度読む。途中結果は捨ててよい |
| コマンド失敗 | FR-07 の文言。再試行ボタンは置かない。再度ヘルプを開けば読み直す |
| 本文が空文字 | 成功として空の本文を出す。ファイル欠落と区別する |
| resource に一部だけある | 開発用フォールバックへ切り替えず失敗とする。配布物の欠落を隠さない |
| 開発中で resource が無い | `src-tauri/licenses/` を読む |
| 確認ダイアログ表示中 | レイアウトが `inert` なのでヘルプへは移れない |
| 未知の document id が返る | フロントは既知の 3 id だけをタブにする。3 件揃わなければ失敗と同じ文言 |

---

## 7. テスト方針

### Rust

- `get_bundled_licenses_impl`（またはディレクトリを受け取る読み込み関数）が、開発用 `src-tauri/licenses/` から 3 文書を返し、MIT 本文に `MIT License`、OFL 本文に `SIL OPEN FONT LICENSE`、第三者通知に `Noto Serif JP` を含む
- 対象ファイルが欠けたディレクトリでは、固定の失敗文言になる
- 読み込み関数は引数のディレクトリ以外を開かない

### フロント（Vitest）

- サイドバーに「ヘルプ」があり、`/help` へ行けること。`App` を直接試験しにくい場合は、ナビ定義と `HelpPage` を分けて試験してよい
- `HelpPage` は読み込み中文言のあと、初期タブで MIT 本文を出す
- タブ切替で第三者通知と OFL の本文に切り替わる
- invoke 失敗時は固定の失敗文言を出し、本文を出さない
- 本文を HTML として描画しない（`<pre>` またはテキストノード）

---

## 8. 実装タスク（参考）

1. `get_bundled_licenses` の読み込みとコマンド登録
2. Rust の読み込みテスト
3. `HelpPage` と `/help` ルート、サイドバー「ヘルプ」
4. 本文表示用の最小スタイル
5. `HelpPage` の Vitest
6. `docs/project-setup/license-decision.md` に、起動後はヘルプから同梱ライセンスを確認できる旨を一文追記する

---

## 9. 未決事項

- なし
