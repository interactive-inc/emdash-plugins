# @interactive-inc/emdash-plugins

Interactive Inc.のEmDashプラグイン集です。1つのパッケージを追加し、プラグインごとのサブパスから読み込みます。

```sh
vp add @interactive-inc/emdash-plugins
```

| サブパス | 内容 |
| --- | --- |
| `@interactive-inc/emdash-plugins/builder` | チャットで作るjson-renderページビルダー |

## builder

EmDashの認証・コンテンツ管理・公開管理を使い、MCPからjson-renderのページを作るネイティブプラグインです。
公開ページと管理画面内のプレビューを、同じAstro + Reactの描画処理で表示します。
モーションのないページはJavaScriptを読み込みません。モーションを指定したページだけが、同じReactツリーをブラウザーでハイドレーションして入場アニメーションを再生します。

### 導入

対応対象はAstro 7.4.2以降の7系、EmDash 1.3.1以降の1系、React/React DOM 19.2.4以降の19系です。検証済みの組み合わせはAstro 7.4.2 + EmDash 1.3.1です。
既存ホストに`@astrojs/react`の登録とEmDashのlive collection設定が必要です。

EmDash 1.3.1とCloudflareツールは、脆弱性修正前のZod・undiciを間接依存として固定しています。ホスト側でZod 4.6.7以降・undici 7.30.1以降へのoverridesを設定してください。パッケージのインストールだけではホスト側の間接依存は置き換わりません。

```js
// astro.config.mjs — 既存のadapter、database、storage設定を維持する
import { builderPlugin } from '@interactive-inc/emdash-plugins/builder';
import { builderIntegration } from '@interactive-inc/emdash-plugins/builder/astro';

// integrationsにbuilderIntegration()を追加
// emdash({ ...既存設定, plugins: [...既存プラグイン, builderPlugin()] })
```

`builderIntegration()`は`/[...slug]`と`/preview/[id]`を登録し、描画・CSS・プレビュー・モーション用のclient directive・レスポンス保護を提供します。
ルート全体をこのビルダーで表示したい場合に明示的に追加します。既存のcatch-allルートがあるサイトでは両方のcatch-allを登録せず、後述の`basePath`で重ならないURLに置くか、公開ページの所有範囲を先に決めてください。
`builderPlugin()`だけでも保存時の検証・MCP・管理画面は動きます。`componentsModule`、`PageShell.astro`、モーションには`builderIntegration()`が必要です。
ホストが設定したCSPなどのレスポンスヘッダーは上書きしません。

既定では`pages`コレクションの`document`フィールドを使います（保存先は後述の設定で変更できます）。
対象コレクションが通常の記事ページとして使われている場合、そのまま有効化しないでください。保存・公開にページJSONの検証が適用されます。
自動で既存スキーマやコンテンツを書き換える処理はありません。

初期構成に必要なフィールド:

- `title`: string、必須
- `description`: text
- `document`: json、必須、widget: `builder:page-preview`
- supports: `drafts`, `revisions`, `preview`。URL pattern: `/{slug}`

`slug: "home"`がトップページです。ほかは`/{slug}`になります。
これらのフィールドはEmDashの管理画面または標準MCPのスキーマ操作で用意できます。既存DBへサンプルコンテンツを一括投入する必要はありません。

`document.widget`に`builder:page-preview`を指定すると、EmDash標準のフィールド拡張でJSON入力欄を大きなプレビューに置き換えます。`title`と`description`には`builder:managed`を指定し、チャットで管理する値を通常画面の入力欄から隠せます。保存データ・検証・APIからの更新は維持されます。既存サイトでは標準のフィールド更新APIでwidgetだけを設定してください。
`collections`で足したコレクションの欄にも同じwidgetを指定できます（後述の「複数のコレクション」）。
ページを開くと保存済み下書きをプレビュー枠だけで表示し、保存内容が変わると自動で読み込み直します。プレビュー枠はページの高さに合わせて伸びます。公開はEmDash標準の公開ボタンを使います。
プレビュー枠は、ページをPCの幅（既定1280px）で描いてから編集欄の幅に縮めて表示します。編集欄はPCの画面でも700px前後しかなく、そのまま描くとサイトのスマホ向けの表示になるためです。枠の上の「PC」と「スマホ」で幅を切り替えます。スマホ（既定390px）は縮めずに中央に表示し、編集欄がその幅より狭いときだけ縮めます。切り替えてもページは読み込み直しません。縮めたPCの表示は文字が小さいため、読むときは「新しいタブで開く」で同じ署名付きURLを開いてください。このリンクも署名の15分のあいだだけ有効です。幅は`previewWidths`で変えられます（後述の「保存先・URL・部品の拡張」）。
管理画面の部品はReactとブラウザー標準APIだけで動き、EmDash内部のライブラリーやホストの別名設定に依存しません。

### 認証とプレビュー

- EmDash標準のユーザー・ロール・セッションとMCP OAuthを使用します。
- プロセスの環境変数`EMDASH_PREVIEW_SECRET`に安定した署名キーを設定してください。EmDash本体とプラグインで同じキーを使います。
- このキーは設定ファイルやブラウザーへ渡しません。ホスト固有の`astro:env`スキーマ宣言も不要です。
- ページ編集画面のプレビューは、保存済み下書きが対象です。JSONと内部メタデータを直接編集する欄は表示しません。
- 署名付きリンクは15分有効で対象の1ページだけを許可します。別記事の下書きへのアクセス権は付与しません。
- EmDash管理画面のPluginsで、BuilderのMCPツールを有効にしてください。MCPクライアントには必要な`content:*`と`mcp:tools:builder`のスコープを許可します。

### 公開エントリ

| import | 用途 |
| --- | --- |
| `@interactive-inc/emdash-plugins/builder` | `builderPlugin()`をEmDashのpluginsへ登録 |
| `@interactive-inc/emdash-plugins/builder/astro` | `builderIntegration()`で公開・プレビュールートを追加し、`builderPlugin()`との設定の一致を検査 |
| `@interactive-inc/emdash-plugins/builder/catalog` | 部品カタログ・JSON仕様・MCP向けガイド |
| `@interactive-inc/emdash-plugins/builder/extensions` | `defineComponent()`と独自部品向けの`safeUrl()` |
| `@interactive-inc/emdash-plugins/builder/document` | ページJSONの型・検証 |
| `@interactive-inc/emdash-plugins/builder/renderer` | `SiteRenderer`を独自ページから使用（`page.view`またはdocument/stateを、モーションなしで静的に表示） |
| `@interactive-inc/emdash-plugins/builder/server` | `pageResponse()`で公開/下書きルールに従ってページを解決。`documentPreview()`でdocumentだけのプレビューのルートを応答 |
| `@interactive-inc/emdash-plugins/builder/PageShell.astro` | 完全なHTMLページの標準表示（モーションを含む。部品は`componentsModule`から読み込む） |
| `@interactive-inc/emdash-plugins/builder/styles.css` | 独自の表示で標準CSSだけを利用 |

`runtime`、`admin`、`middleware`も公開パスとして存在しますが、EmDash/Astroが読み込むための入口です。
サーバー用の入口はJavaScriptと型定義をビルドして配布し、React/Astro/CSSはホストのビルドで処理するソースとして配布します。
配布するソース内は相対importを維持し、ホスト固有の`@/`エイリアスには依存しません。

標準では12種類の部品を使用します。PortableTextはEmDashのリッチテキストを表示し、リンクと画像は安全なURLのものだけを描画します。段落の中の画像はキャプションなしの`<img>`として表示し、1つの文字に複数のリンクが付いている場合は最初のリンクだけを表示します。見出し（h1〜h6）と引用以外の段落スタイルは、通常の段落として表示します。ホスト側で独自部品を登録し、保存先コレクション・公開URL・プレビューURLを変更できます。

### 保存先・URL・部品の拡張

`builderPlugin()`と`builderIntegration()`に同じ設定を渡します。両方を登録して設定が違うと、起動時にエラーになります。省略時は保存先が`pages`、公開URLは`/`配下、トップページのslugは`home`、プレビューは`/preview`配下です。
設定変更前に開発アプリを停止し、変更後に起動し直してください。

```js
// astro.config.mjs
const builder = {
  collection: 'landing',
  basePath: '/site',
  previewPath: '/draft/view',
  homeSlug: 'index',
  componentsModule: './src/site-components.tsx',
};
// integrations: [react(), builderIntegration(builder), emdash({
//   ...既存設定, plugins: [builderPlugin(builder)]
// })]
```

この例では`landing`の`index`を`/site`に、他のslugを`/site/{slug}`に表示します。`landing`には上記と同じtitle・description・documentのフィールドとdrafts・revisions・previewを設定し、EmDashのURL patternも`/site/{slug}`に合わせます。既存コンテンツの自動移行はしません。管理画面のdocumentプレビューも設定したコレクションを対象にします。
パスにはローカルな固定セグメントだけを指定でき、外部URL、クエリー、相対移動、EmDashの管理用パスは使えません。既存ホストの同じURLを使うルートとの重複は避けてください。1ホストにつきBuilderは1設定です。

管理画面のプレビュー枠でページを描く幅は`previewWidths`で変えます。`desktop`（既定1280）と`mobile`（既定390）はCSSピクセルの整数で、240〜3840の範囲です。片方だけ書くと、もう片方は既定のままです。サイトのブレークポイントに合わせて、PCの表示とスマホの表示になる幅を選んでください。管理画面の表示だけに使い、公開ページ・プレビューのURL・MCPには影響しません。

```js
const builder = { previewWidths: { desktop: 1440, mobile: 375 } };
```

#### 使う標準部品とガイドの追記（`builtinComponents`・`guide`）

独自のデザインを持つサイトでは、AIに見せて使わせる標準部品を`builtinComponents`で選べます。書いた標準部品だけが`builder__catalog`に載り、検証を通ります。`guide`には、サイトでのページの組み方をAIへ伝える文を書きます。

```js
const builder = {
  componentsModule: './src/site-components.tsx',
  builtinComponents: ['PortableText'],
  guide: '新規ページは PageHeader と Panel で組む。',
};
```

- `builtinComponents`は標準部品の名前（`Section`・`Container`・`Stack`・`Grid`・`Heading`・`Text`・`Link`・`Image`・`Card`・`Badge`・`Divider`・`PortableText`）の配列です。省略するとすべてを使います（今後のバージョンで足す標準部品も含みます）。`[]`では標準部品を使いません。順番と重複は問いません。標準部品にない名前は、使える名前を示して起動時に止まります。
- 外した標準部品は、`builder__catalog`の`components`・`descriptions`・`motion`と、`guide`のモーションの説明から消えます。`builder__validate`、保存時・公開時の検証、ページの描画（`resolvePage()`）では`unregistered component`として拒否します。どの経路も同じ部品の一覧（`componentContract()`）で判定します。
- 外した名前も予約されたままです。同じ名前で独自部品を登録すると、起動時に止まります。
- `guide`（1〜4000文字）は、`builder__catalog`の`guide`の末尾に`Rules of this site:`の行に続けて足します。省略すると`guide`は変わりません。

すでに保存したページは、外した標準部品を使っていれば、登録していない部品を使うページと同じ扱いになります。表示のために読み替えることはしません。

- documentの欄を含む保存と公開は、理由つきで拒否します。documentの欄を含まない一部の更新（タイトルだけなど）は通ります。
- Builderのルートはそのページに503を返し、管理画面のプレビューも表示できません。

そのため、絞る前にその部品を使うページを探して書き換えてください。開発環境で先に絞り、各ページを`builder__validate`にかけると、外した部品を使う要素が`unregistered component`として出ます。

#### 独自のレイアウトで描くサイトの見た目

`SiteRenderer`でサイトのレイアウトの中に描く場合、標準部品の見た目は`@interactive-inc/emdash-plugins/builder/styles.css`が持ちます。次のどちらかを選びます。

- `styles.css`を読み込む。このCSSは`*`・`html`・`body`・`a`・`img`・フォーム部品の基本の規則と、`.site`の背景色・文字色・最小の高さ（`min-height: 100vh`）も指定するため、ページ全体の見た目に影響します。
- `builtinComponents`を、サイトのCSSで見た目を付けた標準部品だけに絞る。例えば`[]`にして独自部品だけで組むか、`['PortableText']`にして`.prose`の中身にサイトのCSSを当てます。

ホストのコードで検証・描画するときも、同じ設定を渡します。`validateDocument(document, components, builder)`のように3つ目の引数に設定を渡し、`document`と`state`で描く`SiteRenderer`には`builtinComponents={builder.builtinComponents}`を渡します。`pageResponse()`と`documentPreview()`は設定から読みます。`view`は解決済みなので、`view`で描く場合は渡しません。

### 複数のコレクション

固定ページ以外のコレクション（例: 店舗`shops`）のjsonの欄にも、ページJSONを持たせられます。`collections`にコレクション名と欄の名前を書きます。

```js
// astro.config.mjs
const builder = {
  collection: 'pages', // 省略可。公開ルートとプレビュールートが描くコレクション
  collections: [
    { name: 'shops', field: 'document' },
    'recipe', // 名前だけなら欄はdocument
  ],
};
```

- `collection`（既定`pages`）は今までどおりです。`basePath`・`homeSlug`・`previewPath`のルートが描くのは、このコレクションだけです。`collections`を書かない設定は、動きが変わりません。
- `collections`に書いたコレクションでは、その欄の保存前と公開前に、固定ページと同じ検証を行います。ほかの欄には触れません。欄を含まない部分更新は通します。
- 足したコレクションでは、欄が空（未設定・`null`）のエントリも保存・公開できます。管理画面で名前などの欄だけを入れて作り、あとからチャットで本文を足せます。空でない値は、必ずページJSONとして検証します。`collection`のコレクションは今までどおりページJSONが必須です。
- `collection`のコレクションは書かなくても対象です。欄の名前を`document`以外にしたいときだけ、`{ name: 'pages', field: 'layout' }`のように書きます。同じコレクションは1回だけ書けます。欄の名前に`data`は使えません（EmDashがエントリの欄をまとめる名前と区別できないため）。
- 欄はEmDashのスキーマで`json`型にし、`widget`に`builder:page-preview`を指定します。その編集画面でJSONの入力欄の代わりにプレビューが出ます。新規作成の画面（`/new`）では、保存後に開くよう案内する文を表示します。
- MCPの`builder__catalog`の`guide`と`configuration.collections`に、対象のコレクションと欄の名前がすべて出ます。保存はEmDash標準の`content_create`・`content_update`を、そのコレクションに対して使います。

足したコレクションのページは、ホストのルートが描きます。ヘッダーやほかの欄から描く部分も、ホストのレイアウトのままです。本文の解決には、対象のコレクションを指定した`pageResponse()`を使えます。

```astro
---
// src/pages/shops/[slug].astro — コレクションのURL patternが /shops/{slug} の場合
export const prerender = false; // 要求ごとに描く（output: 'static' のホストでも）
import { pageResponse } from '@interactive-inc/emdash-plugins/builder/server';
import { SiteRenderer } from '@interactive-inc/emdash-plugins/builder/renderer';
import '@interactive-inc/emdash-plugins/builder/styles.css';
import components from '../../site-components.tsx';
import builder from '../../builder.config.mjs'; // astro.config.mjsと同じ設定

const { page, status } = await pageResponse(Astro.params.slug ?? '', { ...builder, collection: 'shops' }, components);
Astro.response.status = status;
---
{page && <SiteRenderer view={page.view} components={components} />}
```

`pageResponse()`は公開済みのエントリを返し、署名付きのプレビューURLで開かれたときだけ、そのエントリの下書きを返します（`page.isPreview`）。エントリはあるが欄が空のときは`{ page: null, status: 200 }`を返すので、上の例は本文なしでそのまま表示します。エントリがなければ`status`は404です。ホストが`getEmDashEntry()`で読む場合も同じ規則です。

#### プレビューのURLの決まり方

| 対象 | プレビューのURL |
| --- | --- |
| `collection`のコレクション | `{previewPath}/{エントリのID}?_preview=…`（今までどおり。Builderのプレビュールートが描く） |
| `collections`で足したコレクション | EmDashのコレクション設定のURL patternに`{slug}`と`{id}`を当てはめたサイトのURL + `?_preview=…`（ホストのルートが描く） |
| `collections`で足し、`documentPreviewPath`を書いたコレクション | `documentPreviewPath`に`{slug}`と`{id}`を当てはめたサイトのURL + `?_preview=…`（ホストのルートがdocumentだけを描く。後述） |

- 例: URL patternが`/shops/{slug}`で、slugが`corner-shop`なら`/shops/corner-shop?_preview=…`です。slugのないエントリは、`{slug}`にもIDを使います。
- 足したコレクションには、EmDashでURL patternを設定してください。未設定のとき、`{year}`などの日付トークンを含むとき、`/_emdash`で始まるとき、`..`・`\`・クエリーなど通常のパス以外の書き方を含むときは、プレビューURLを発行しません。MCPには理由を返し、管理画面のプレビュー枠には読み込めなかった旨を表示します。
- ロケールの接頭辞（`/en/...`）は付けません。多言語のルートで接頭辞が要るコレクションは、接頭辞なしのURLでも下書きを描けるようにしてください。
- 署名はどのコレクションでも同じです。15分有効で、そのコレクションの1エントリだけを許可します。`collections`にないコレクションのプレビューURLは発行しません。
- あるエントリのIDを、別のエントリのslugにすることもできます。EmDash 1.3.1は、そのIDでの読み込みに別のエントリを返しても、元のエントリの署名を有効とみなします。Builderの読み込み（`pageResponse()`・`documentPreview()`・Builderのルート・データの参照）は、slugで見つかった行を自分のIDで読み直し、その行に発行された署名のときだけ下書きを出します。ほかのエントリの下書きは出ません。そのとき元のエントリのリンクは、EmDashがどちらの行を返すかによって、404になることがあります。ホストが`getEmDashEntry()`で直接読む欄（題など）には、この確認がありません。
- 管理画面のプレビュー枠は、スクリプトを実行しません（`allow-scripts`なし）。ホストのページは、JavaScriptなしでも読める表示にしてください。同じサイトからの埋め込みを禁じるページ（CSPの`frame-ancestors 'none'`や`X-Frame-Options: DENY`）は、枠に表示できません。
- `builderIntegration()`のmiddlewareは、`_preview`付きの要求への応答に`X-Robots-Tag: noindex, nofollow`を付けます（応答が自分で設定している値は、その後ろに残します）。キャッシュの禁止（`Cache-Control: private, no-store`）は、EmDashが有効な署名の応答に付けます。
- MCPの`builder__preview`は`{ collection?, id }`を受け取ります。`collection`を省くと`collection`のコレクションです。

#### documentだけのプレビュー（`documentPreviewPath`）

URL patternのページには、ヘッダー・フッターや、題・アイキャッチ・概要などほかの欄から描く部分も出ます。編集画面ではそれらを上の入力欄で直すので、プレビューと重なり、どこがdocumentかも分かりにくくなります。`collections`の項目に`documentPreviewPath`を書くと、そのコレクションのプレビューのURLを、documentだけを描くホストのルートにできます。

```js
// astro.config.mjs
const builder = {
  collections: [
    { name: 'shops', field: 'document', documentPreviewPath: '/preview/shops/{id}' },
  ],
};
```

- 管理画面のプレビュー枠とMCPの`builder__preview`は、どちらもこのURLを使います。ページ全体は、EmDash標準の「Preview」ボタン（URL pattern）で開けます。
- トップレベルの`previewPath`（既定`/preview`）とは別の設定です。`previewPath`はBuilderのプレビュールートの接頭辞で、`documentPreviewPath`はそのコレクションのエントリ1件のパスです。
- `documentPreviewPath`は`{id}`か`{slug}`を1つ以上含むサイトのパスです。URL patternと同じく、`/_emdash`で始まるパス（EmDashはそこでプレビューを有効にしません）、`..`・`.`、`\`、クエリー・`#`、ほかのトークン（`{year}`など）は使えません。末尾に`/`も付けません。Builderのプレビュールート（`{previewPath}/{id}`、既定`/preview/{id}`）と同じ形も、そのルートが`collection`のコレクションしか描かないため使えません（`/preview/shops/{id}`のように1段深くします）。どれも起動時に理由つきで止まります。
- `collection`のコレクションには書けません（Builderのプレビュールートで描くため）。書くと起動時に止まります。
- 書かないコレクションは、今までどおりURL patternを使います。`documentPreviewPath`を書いたコレクションには、URL patternがなくても構いません。
- 署名・15分・1エントリだけの許可・下書きを読む権限の検査は、URL patternのときと同じです。

ルートはホストが用意します。BuilderのページはサイトのCSSを読まないので、部品の見た目をサイトのCSSに頼るサイトでも崩れないよう、サイトのCSSだけを読む小さなレイアウトで描きます。何を描いてよいかの判断と応答のヘッダーは、`documentPreview()`が受け持ちます。

```astro
---
// src/pages/preview/shops/[id].astro — documentPreviewPath: '/preview/shops/{id}'
export const prerender = false; // 要求ごとに描く（output: 'static' のホストでも）
import { documentPreview } from '@interactive-inc/emdash-plugins/builder/server';
import { SiteRenderer } from '@interactive-inc/emdash-plugins/builder/renderer';
import '@interactive-inc/emdash-plugins/builder/styles.css';
import PreviewLayout from '../../../layouts/PreviewLayout.astro'; // サイトのCSSだけを読むレイアウト
import components from '../../../site-components.tsx';
import builder from '../../../builder.config.mjs'; // astro.config.mjsと同じ設定

const page = await documentPreview(Astro.response, Astro.params.id, { ...builder, collection: 'shops' }, components);
---
<PreviewLayout>{page && <SiteRenderer view={page.view} components={components} />}</PreviewLayout>
```

`documentPreview(response, identifier, options, components)`は次のことをします。

- 署名付きのURLで開かれた、そのエントリの下書きのときだけページを返し、`response.status`を200にします。署名のないURL、ほかのエントリの署名を付けたURL、推測したIDでは、公開済みのエントリでも`null`を返し、404にします。欄が空のエントリも、描くものがないので404です。読み込みに失敗したときは503です。
- どの場合も`Cache-Control: private, no-store`と`X-Robots-Tag: noindex, nofollow`を付けます。
- `identifier`は、slugでもエントリのIDでも構いません（EmDashの`getEmDashEntry()`がどちらでも読みます）。`{id}`のパスならIDが、`{slug}`のパスならslug（slugのない下書きはID）が届きます。`options`には`collection`が必須です。

あわせて、次の点に気をつけてください。

- EmDashの編集モード（Editor以上が自分のセッションで下書きを見る機能）では、EmDashの規則どおり署名なしでも下書きが出ます。Builderのプレビュールートも同じです。管理画面にログインしていると、プレビューにもEmDashの「Edit mode」の帯が出ます。EmDashが付けるもので、BuilderやホストのCSSでは消せません。
- 管理画面は、documentがまだないエントリにはプレビュー枠を出さず、「まだページがありません」と表示します。
- 管理画面の枠はスクリプトを実行しません。サイトのレイアウトもJavaScriptなしで読める表示にしてください。
- サイトのmiddlewareが`/preview/…`を別のURLへ転送している場合は、このパスを転送しないようにしてください。

`componentsModule`はホストのAstroプロジェクトルートからのパスです。独自部品を使うホストには`zod`（このパッケージと同じ4系）を直接依存として追加します。

```tsx
// src/site-components.tsx
import { z } from 'zod';
import { defineComponent } from '@interactive-inc/emdash-plugins/builder/extensions';

export default {
  Notice: defineComponent({
    props: z.object({ text: z.string().max(2000) }),
    description: 'お知らせを表示する部品',
    component: ({ props }) => <aside className="notice">{props.text}</aside>,
  }),
};
```

登録したスキーマはMCPのカタログと保存時・公開時・データ解決後の検証に使われ、同じReact部品が公開とプレビューで描画されます。コンテナには`container: true`を指定し、`children`を描画します。標準部品の名前（`builtinComponents`で外したものも含む）と、イベント・style・生HTML用プロパティは登録できません。未登録の部品や未知のプロパティも拒否します。
独自部品はホストが信頼するコードです。チャットからコードや部品定義を追加する機能ではありません。文字列をコードやHTMLとして実行せず、リンク・画像を扱う場合は同じ公開入口の`safeUrl`でURLを確認してください。部品のCSSはホスト側で読み込みます。ページ全体（`.site`）は`overflow: clip`のため、ページの端からはみ出す表示は切り取られます。

独自のルートを実装する場合は`pageResponse(identifier, builder, components)`でページを解決し、`builderIntegration()`と同じ設定・部品定義を渡します。
HTML全体を標準どおり出す場合は`<PageShell page={page} status={status} />`を使います。部品は`builderIntegration()`経由で`componentsModule`から読むため、`components`は渡しません。モーションも再生します。
既存のレイアウトへ埋め込む場合は`<SiteRenderer view={page.view} components={components} />`を使います。常にモーションなしの完成状態で描画し、スクリプトを出力しません。ホストが独自のstateで描画する場合だけ、`view`の代わりに`document`と`state`を渡します。この場合repeatはstateの一覧をすべて描画し、`builtinComponents`を設定したサイトでは同じ値を`builtinComponents`に渡します。単独で検証するときも`validateDocument(document, components, builder)`を使用します。

### モーション

要素の`props.motion`を指定すると、要素が初めて画面に入ったときに1回だけ入場アニメーションを再生します。MCPクライアントは`builder__catalog`の`motion`（使える値・対象部品・上限）と`guide`で仕様を確認できます。

```json
{ "type": "Heading", "props": { "text": "話すたび、サイトが育つ。", "level": "h1", "motion": { "effect": "fade-up", "duration": "slow" } } }
```

| 設定 | 値 |
| --- | --- |
| `effect`（必須） | `fade`、`fade-up`（24px下から）、`fade-down`（24px上から）、`fade-left`（32px右から）、`fade-right`（32px左から）、`zoom-in`（94%から） |
| `delay` | `none` 0秒（既定）、`short` 0.1秒、`medium` 0.2秒、`long` 0.4秒 |
| `duration` | `fast` 0.3秒、`normal` 0.5秒（既定）、`slow` 0.8秒 |
| `stagger`（Stack・Gridのみ） | `short` 0.05秒、`medium` 0.08秒、`long` 0.12秒 |

イージングは`cubic-bezier(0.22, 1, 0.36, 1)`で固定です。秒数・距離・イージング・CSS・スクリプトをJSONから指定する方法はありません。

- 対象はContainer・Stack・Grid・Heading・Text・Link・Image・Card・Badge・Divider・PortableTextと、`motion: true`で登録した独自部品です。Sectionは動かさず、中の要素に指定します。動く要素（staggerで動く子を含む）の中にもSectionは置けません。
- `src`が安全なURLでないImageは何も描画しないため、表示内容から外します。`alt`もモーションもブラウザーへ渡らず、ほかに動く要素がなければ、ページはスクリプトなしで表示します。
- Stack・Gridの`stagger`は、コンテナ自体を動かさず、直下の子（repeatで増えた項目を含む）を順に表示します。同時に画面へ入った子どうしが間隔ずつ遅れ、遅れは最大0.6秒です。子には`motion`を付けず、子も対象部品にします。
- 動く要素の内側には`motion`を指定できません。`motion`はリテラルのオブジェクトだけで、`$state`・`$item`などのバインディングは使えません。
- 動く要素は1ページ40個までです。staggerの子とrepeatで増える項目は1つずつ数え、repeatはデータの`limit`（未指定なら6件）だけ増えるものとして数えます。違反は保存時の検証で理由付きのエラーになります。

表示の仕組み:

- サーバーは動く要素を最終的な位置に透明（`opacity:0`）で出力し、画面に入ったときに開始状態から再生します。完成状態が一瞬見えてから隠れるちらつきはありません。最初の画面にある要素は読み込み直後に再生します。
- 画面に入ったかどうかは、要素が最終的に収まる位置が見えたかで、ブラウザー（IntersectionObserver）が判定します。はみ出しを切り取るコンテナ（`.site`や独自部品のカード・横スクロールの行など）で隠れている間や、閉じたアコーディオン・`<details>`の中にある間は再生せず、開いたりスクロールしたりして見えた時点で再生します。動くImage（と`Root`が`img`の独自部品）は読み込みとデコードが終わってから判定するため、空の枠で再生してから写真が現れることはありません。画像を包む動く要素（CardやContainerなど）は、画像の読み込みを待たずに再生します。高さや幅が0の要素（中身があふれて表示される独自部品の`Root`など）は、端に触れた時点で入ったとみなすため、閉じたアコーディオンの先頭では見えないまま再生を終えることがあります。
- 独自部品の横スクロールの行や、ボタンで送るスナップ付きのカルーセル（`overflow: hidden`と`scroll-snap-type`）など、要素をスクロールさせるコンテナの中では、移動も拡大縮小も省き、その場でフェードだけを再生します。再生中の変形で、コンテナのスクロール量やスクロールスナップの位置が変わらないようにするためです。フェードだけにするかどうかは再生を始めるときに決め、その後に画面幅が変わっても再生し直しません。
- マーキーのように祖先のアニメーションで運ばれて画面に入る要素や、スライドする窓から見えてくる要素も、見えた時点で再生します。Safariは描画の更新がないと画面に入ったことを判定しないため、待機中の要素がある間は250msごとに、祖先のアニメーションが再生中か、要素の位置が動いたかを確かめ、どちらかなら描画の更新を要求します。CSSアニメーション・一時停止からの再開・Web Animations API・独自部品のシャドウDOM（closedを含む）のどれで動いても同じです。スクロールに連動するアニメーション（`animation-timeline`）はスクロール中しか動かず、スクロール自体が描画を更新するため数えません。止まっているページでは描画の更新を要求しません。読み込み中のSafariは、監視を始めた要素の判定を描画の更新まで最大2秒ほど遅らせるため、監視を始めるたびに1回だけ描画の更新を要求します。
- ラッパー要素は追加しません。各部品の一番外側の要素が動くため、レイアウトはモーションなしと同じです。
- 再読み込み時のスクロール復元やアンカーで、すでに画面より上へ通り過ぎた要素は再生せずに表示します。スクロール位置は動かしません。`display:none`の中などボックスのない要素や、固定配置（`position: fixed`）の中の要素は通り過ぎた扱いにせず、表示されて画面に入ったときに再生します。closedのシャドウルートは中を外から見られないため、その中の固定配置やスクロールするコンテナは判定に入りません。
- JavaScript無効、`prefers-reduced-motion: reduce`、印刷、管理画面のプレビュー枠（スクリプトなし）では、完成状態の静的ページを表示します。読み込み時にreduced motionを設定している訪問者とIntersectionObserver非対応のブラウザーにはislandを読み込まず、そのページは静的なままです。途中で設定を戻しても再生せず、次の読み込みから再生します。
- 表示から1.5秒経ってもislandが要素を引き受けていない場合は、CSSで完成状態へ表示します（JavaScriptの遅延・失敗）。その後にハイドレーションした場合、画面内・画面より上・画面の下1画面分までの要素はそのまま表示し（CSSのフェード中なら最後まで続けます）、それより下の要素はスクロール時に再生します。スクロールできるコンテナ（中身がはみ出している横スクロールの行など）の中の要素は、いちばん外側のコンテナの位置で判定します。行が画面の近くにあれば、行の外へはみ出したスライドもそのまま表示します。ページ全体を独自のコンテナでスクロールさせるレイアウトでは、その中の要素をすべてそのまま表示します。位置はハイドレーションの後にブラウザーが報告した位置で判定するため、ハイドレーション中にページや行をスクロールしていても、表示中の要素が消えることはありません。ブラウザーでアニメーションの描画に失敗した要素は、モーションなしの同じ要素として表示します。
- 要素の中へフォーカスが入った場合（キーボード操作など）は、すぐに完成状態で表示します。ハイドレーション後は、フォーカスが外れても完成状態のままです。ハイドレーション前は、フォーカスがある間だけ完成状態になります。
- ブラウザーへ渡すのは、データバインディング・表示条件・repeatをサーバーで解決し、部品スキーマで再検証した表示内容だけです。バインディングの式、取得したデータのうち表示しない値、スキーマで宣言していないフィールドは含めません（独自部品の緩いスキーマは例外。後述）。

`builderPlugin()`と`builderIntegration()`に`motion: false`を渡すと、すべてのページをスクリプトなしの静的表示にします。保存済みの`motion`は表示に使わず、MCPのガイドもモーションを使わない内容になります。登録されるルートはislandを含まない表示を使うため、islandのコードも`componentsModule`の部品もブラウザー向けにビルドしません。独自ルートで`PageShell.astro`を使う場合はislandのコードがビルドされます（ページには出力しません）。

独自部品は`motion: true`を指定し、一番外側の要素を`Root`で1回だけ描画します。

```tsx
Notice: defineComponent({
  props: z.object({ text: z.string().max(2000) }),
  description: 'お知らせを表示する部品',
  motion: true,
  component: ({ props, Root }) => <Root as="aside" className="notice">{props.text}</Root>,
}),
```

- スキーマに`motion`が追加され、MCPのカタログでも対象として表示されます。`motion`は予約済みのプロパティ名で、独自に定義できません。
- `Root`はモーションがなければ通常のタグを、あれば同じタグをMotionで出力します。部品がMotionをimportする必要はありません。`as`には`div`・`section`・`article`・`aside`・`header`・`footer`・`figure`・`blockquote`・`ul`・`ol`・`li`・`p`・`span`・`a`・`img`・`h2`〜`h6`を指定できます（既定は`div`）。`img`のように子を持たないタグには子を渡しません。
- `Root`の要素へ`opacity`・`transform`のCSSを指定しないでください。待機中の透明と再生中の移動に競合します。
- モーションが有効（既定）な場合、`componentsModule`はislandのためブラウザー向けにもバンドルされます。サーバー専用のAPIや秘密情報をimportしないでください。
- モーションのあるページでは、独自部品のpropsもislandを通じてブラウザーへ渡ります。ネストした`z.object`で宣言していないフィールドは落とします。`z.looseObject`・`.catchall()`・`z.record`・`z.unknown`・`z.any`で宣言したpropは値がそのまま届くため、部品が描画するフィールドだけを宣言してください。値はJSONの形で届き、日付はISO 8601の文字列になり、`$`で始まるキーは除きます。

CSPを独自に設定するホストでは、すべてのページでテーマのstyle属性（`.site`の`style`）を許可してください。モーションのあるページでは、さらに自オリジンのモジュールscript、Astroのislandが出力するインラインの`<script>`と`<style>`、JavaScript無効時用の`<noscript>`内のインライン`<style>`、動く要素のstyle属性を許可してください。モーションのないページと`motion: false`では、islandのscriptと`<noscript>`のstyleを出力しません。パッケージ既定のCSPは`frame-ancestors`・`object-src`・`base-uri`だけを制限します。

`builderIntegration`はmiddlewareで、サイトとEmDashのすべての応答に`X-Content-Type-Options: nosniff`・`Referrer-Policy: no-referrer`・既定のCSPを付けます。`_preview`付きの要求への応答には`X-Robots-Tag: noindex, nofollow`も付けます（ホストが設定した値は、その後ろに残します）。応答がすでに設定しているヘッダーは上書きしません。`Response.redirect()`や`fetch()`の応答のようにヘッダーを変更できない応答は、状態コード・ヘッダー・本文を保ったまま作り直してから付けます。

### 権限と検証

プレビュー発行はEmDashの`content:read_drafts`権限に従います。匿名とSubscriberは拒否し、Contributor・Author・Editor・Adminは許可します。MCPでは加えて`mcp:tools:builder`スコープが必要です。管理画面は標準セッションを使います。EmDash 1.3.1のプラグインRESTルートをPATで直接呼ぶ場合は`admin`スコープも必要ですが、ロールによる権限チェックは引き続き適用されます。署名リンクは発行から15分有効で、コレクションと1ページに限定されます。`collections`で足したコレクションも同じ権限で、設定にないコレクションには発行しません。

- `vp run test`: ビルドなしでソースを検査します。EmDashの読取・署名境界はモックに置き換え、権限・発行対象・通信失敗・不正な保存データ・データ投影・独自部品・SSR・モーションのスキーマとCSSを確認します。
- 小さな変更では、ルートから`vp run test -- tests/builder/document.test.ts`のように関係するテストファイルだけを指定できます。パスはこのパッケージからの相対パスで、複数指定できます。引数なしではすべての高速テストを実行します。
- `vp run test:integration`: 実EmDashの署名対象と15分の有効期間（足したコレクションを含む）、integrationとpluginの設定一致、模擬ブラウザーでのハイドレーションと管理画面のプレビュー欄を確認します。ルートから実行するとサンプルの配布パッケージ利用も検査します。
- `vp run release`（ルート）: 全型検査・普段のテスト・結合テスト・Node/Cloudflareビルド・配布物の導入検査を実行します。PRの軽いCIとは別に、手動または`v*`タグのCIで実行します。[検査の分担と限界](../../.docs/testing.md)を参照してください。
- `vp run smoke`: ローカルAPI/MCPで署名改ざん・期限切れ・別コレクション/ページへの流用・スコープ不足を確認します。`.env`または環境変数に、起動中のサーバーと同じ`EMDASH_PREVIEW_SECRET`が必要です。
- `vp run test:package`: 一時ホストに配布物をインストールし、実ユーザーのロール別HTTP権限、標準構成と独自部品・保存先・URLを変えた構成を開発/本番SSRで確認します。2つ目のコレクションの検証と、ホストのルートでの下書きプレビュー（REST・MCP）、`documentPreviewPath`を書いたコレクションの`documentPreview()`によるdocumentだけのプレビュー（IDで読むこと、ほかのエントリの署名や空の欄では描かないこと）と、あるエントリのIDを別のエントリのslugにしても、その署名で別のエントリの下書きが出ないことも確認します。モーションのあるページだけがislandを読み込み、ほかのページがスクリプトなしで表示されること、`motion: false`ではislandと独自部品がブラウザー向けにビルドされないことも確認します。テスト用ユーザーとトークンは一時ホストのDBにだけ作成します。

### 変更履歴

#### 0.5.0

互換のある追加です。`builtinComponents`と`guide`を書かない設定は、`builder__catalog`・検証・描画とも0.4.0と同じ動きをします。

- 設定に`builtinComponents`を足しました。AIに見せて使わせる標準部品を選べます。外した標準部品は`builder__catalog`に載らず、検証・保存・公開・描画で`unregistered component`として拒否します。すでに保存したページの扱いは「使う標準部品とガイドの追記」を参照してください。
- 設定に`guide`を足しました。`builder__catalog`の`guide`の末尾に、サイトの決まりを書き足せます。
- `validateDocument()`に3つ目の引数（`{ builtinComponents }`。設定をそのまま渡せます）を、`SiteRenderer`に`builtinComponents`を足しました。`componentContract()`は2つ目の引数で標準部品を絞り、結果に子を順に表示できる部品（`stagger`）も返します。

#### 0.4.0

互換のある追加です。`previewWidths`を書かない設定は、プレビュー枠の幅のほかは同じ動きをします。

- 管理画面のプレビュー枠（`builder:page-preview`）は、ページをPCの幅で描いてから編集欄の幅に縮めて表示します。今までは編集欄の幅（PCの画面でも700px前後）で描いていたため、ブレークポイントが768px前後のサイトでは、いつもスマホ向けの表示になっていました。足したコレクション（`documentPreviewPath`の有無を問わず）も同じです。
- 枠の上に「PC」「スマホ」の切り替えと、同じ署名付きURLを開く「新しいタブで開く」を足しました。切り替えてもページは読み込み直しません。
- 設定に`previewWidths`（`{ desktop, mobile }`、既定`1280`と`390`）を足しました。プラグインの`configuration`ルートも`previewWidths`を返します。`builder__catalog`と`builder__preview`は変わりません。

#### 0.3.2

不具合の修正です。設定の変更はいりません。

- `documentPreview()`の1つ目の引数の型を、Astroの`Astro.response`の型（`status`を省ける）に合わせました。0.3.0・0.3.1では、READMEの例のとおり`documentPreview(Astro.response, …)`と書くと`astro check`が型のエラーを出していました。動きは変わりません。

#### 0.3.1

不具合の修正です。設定の変更はいりません。

- あるエントリのIDを別のエントリのslugにすると、元のエントリの署名付きプレビューURLで、別のエントリの下書きが出ることがありました。Builderの読み込みは、slugで見つかった行を自分のIDで読み直し、その行に発行された署名のときだけ下書きを出します（元のエントリのリンクは404になることがあります）。EmDash 1.3.1の判定によるもので、`getEmDashEntry()`を直接使うホストの読み込みには及びません。

#### 0.3.0

互換のある追加です。`documentPreviewPath`を書かない設定は、そのまま同じ動きをします。

- `collections`の項目に`documentPreviewPath`を書けるようにしました。そのコレクションの管理画面のプレビューとMCPの`builder__preview`は、URL patternの代わりにこのパスで署名付きのURLを出します。ホストのルートでdocumentだけを描くために使います（「documentだけのプレビュー」）。
- `builder/server`に`documentPreview()`を足しました。そのホストのルートで、署名されたエントリだけを描く判断と、状態コード・`Cache-Control`・`X-Robots-Tag`の設定をまとめて行います。
- `/_emdash`で始まるパス（`/_emdash-preview/…`など）には、URL patternでもプレビューURLを発行しません。EmDashがそこではプレビューを有効にしないため、今までも下書きは描けませんでした。
- `builder__catalog`の`guide`に、documentだけのプレビューになるコレクションを載せます。`configuration.collections`の項目にも`documentPreviewPath`が出ます。管理画面は、そのコレクションでdocumentがまだないエントリにはプレビュー枠を出しません。

#### 0.2.0

互換のある追加です。既存の設定（`collection`だけ、または省略）は、そのまま同じ動きをします。

- `collections`で、固定ページ以外のコレクションの欄にもページJSONを持たせられるようにしました。足したコレクションの欄は空でも保存・公開でき、`pageResponse()`は本文なしを`{ page: null, status: 200 }`で返します。保存前・公開前の検証、管理画面のプレビュー（`builder:page-preview`）、MCPの`builder__preview`（`collection`を指定）が対象です。
- 足したコレクションのプレビューは、コレクションのURL patternから決まるサイトのURLで描きます。URL patternを読むため、プラグインの宣言に`schema:read`を足しました。
- `builder__catalog`の`guide`と`configuration.collections`に、対象のコレクションをすべて載せます。プラグインの`configuration`ルートも`collections`を返します。
- `_preview`付きの要求への応答に`X-Robots-Tag: noindex, nofollow`を付けます。

## ライセンス

MIT
