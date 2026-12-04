# CHANGELOG

`@interactive-inc/emdash-plugins`の利用者とこのリポジトリの開発者に意味のある変更だけを記録します。内部整理・テストだけの変更・依存の更新は書きません。

## 2026-12-04

### 追加

- builder（0.2.0）: `collections`で、固定ページ以外のコレクションの欄にもページJSONを持たせられるようにしました。保存前・公開前の検証、管理画面のプレビュー（`builder:page-preview`）、MCPの`builder__preview`（`{ collection?, id }`）が対象です。足したコレクションのプレビューは、コレクションのURL patternから決まるサイトのURLで描きます。足したコレクションの欄は空でも保存・公開できます。互換のある追加で、`collection`だけの設定は動きが変わりません。設定のしかたは[パッケージのREADME](packages/emdash-plugins/README.md)の「複数のコレクション」を参照してください。
- builder（0.2.0）: `_preview`付きの要求への応答に`X-Robots-Tag: noindex, nofollow`を付けます。プラグインの宣言に`schema:read`を足しました（URL patternを読むため）。

## 2026-11-16

### 修正

- builder（0.1.1）: `Response.redirect()`や`fetch()`の応答を返すルートで、セキュリティヘッダーを付けるmiddlewareが`TypeError: immutable`を投げ、500になっていた不具合を修正しました。EmDashのOAuth許可画面（`/_emdash/oauth/authorize`）が500で止まり、MCPクライアントが接続できませんでした。
