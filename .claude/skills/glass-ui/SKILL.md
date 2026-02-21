---
name: glass-ui
description: G2グラスのUI作成・更新。TextContainer、レイアウト、スクロール、isEventCapture設定。グラスの画面表示に関する質問や変更時に使用。
---

# G2 Glass UI (EvenHub SDK)

## 対象ファイル
- `frontend/index.html` - Glass WebViewアプリ

## SDK基本
- `@evenrealities/even_hub_sdk` v0.0.7 (`frontend/node_modules/` にインストール)
- `bridge = await waitForEvenAppBridge()`
- `bridge.audioControl(true/false)` - グラスマイクON/OFF
- `bridge.onEvenHubEvent(callback)` - PCM音声、テキストイベント、システムイベント受信

## キャンバス
- **576 x 288 px** (これを超えるとcreateStartUpPageContainer失敗)

## コンテナ作成

### 初回起動時 (1回のみ)
```javascript
await bridge.createStartUpPageContainer({
  containerTotalNum: 2,
  textObject: [
    { xPosition:0, yPosition:0, width:576, height:80,
      borderWidth:1, borderColor:15, borderRdaius:5, paddingLength:8,
      containerID:1, containerName:'user', content:'You:', isEventCapture:0 },
    { xPosition:0, yPosition:88, width:576, height:190,
      borderWidth:1, borderColor:15, borderRdaius:5, paddingLength:8,
      containerID:2, containerName:'ai', content:'AI:', isEventCapture:1 }
  ],
});
```

### 再構築
```javascript
await bridge.rebuildPageContainer({ containerTotalNum, textObject, imageObject });
```

## 重要ルール
- **isEventCapture:1 は1つのコンテナだけ** - 2つに付けると表示が壊れる
- **containerTotalNum は最大4**
- **borderColor**: 0=黒, 15=白
- **yPosition + height <= 288** を厳守

## テキスト更新
```javascript
bridge.textContainerUpgrade({
  containerID: 2, containerName: 'ai',
  content: 'テキスト内容', contentOffset: 0
});
```

## スクロール
- `isEventCapture:1` のコンテナでタッチスクロール有効
- `textEvent.eventType`: 1=SCROLL_TOP(上), 2=SCROLL_BOTTOM(下)
- `contentOffset` パラメータでスクロール位置制御
- スクロールステップ: 80px/スワイプ

## WebView注意
- Even Realitiesアプリがポート8080でプロキシする
- `location.host` は `192.168.0.7:8080` を返す(サーバーは3000)
- WebSocket接続先は `window.WS_SERVER` で `frontend/index.html` 内に設定:
  ```html
  <script>
    window.WS_SERVER = '192.168.0.7:3000';
  </script>
  ```
- ES module importではなくwindowグローバル変数を使用（ESM import失敗時にモジュール全体が動かなくなるため）

## QRコード
- **ターミナルQRはEven Appで読み取れないことがある → PNG画像を使う**
- `node -e "require('qrcode').toFile('qr.png', 'http://192.168.0.7:3000', {scale:8}, ()=>{})"`
