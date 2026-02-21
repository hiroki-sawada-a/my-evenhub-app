---
name: voice-assistant
description: G2グラス音声アシスタントのサーバー・クライアント構成。Transcribe Streaming、Bedrock Claude、WebSocket通信。音声認識やAI応答の変更時に使用。
---

# Voice Assistant アーキテクチャ

## 全体構成
```
G2グラス(マイク) → SDK Bridge → WebView(frontend/index.html)
  → WebSocket(ws://{WS_SERVER}/ws) → Backend(Node.js or FastAPI)
  → Amazon Transcribe Streaming(STT)
  → Amazon Bedrock Claude Opus 4.6
  → WebSocket → WebView → SDK Bridge → G2グラス(ディスプレイ)
```

## プロジェクト構成
```
my-evenhub-app/
├── frontend/
│   ├── index.html          ← Glass WebView (SDK連携・UI・WS通信)
│   ├── config.js            ← WS_SERVER定数 (参考用)
│   ├── app.json             ← EvenHub アプリ設定
│   └── package.json         ← SDK依存のみ (@evenrealities/even_hub_sdk)
├── backend/
│   ├── node/
│   │   ├── server.js        ← Express + WS + AWS Transcribe/Bedrock
│   │   ├── package.json     ← バックエンド依存
│   │   ├── .env.example     ← 環境変数テンプレート
│   │   └── Dockerfile
│   └── fastapi/
│       ├── main.py          ← FastAPI + WS (同一プロトコル)
│       ├── requirements.txt
│       ├── .env.example
│       └── Dockerfile
└── qr.png                   ← QR画像 (Even Appスキャン用)
```

## WebSocket プロトコル (フロント⇔バックエンドの契約)

バックエンドを差し替え可能にするための共通プロトコル。

### Client → Server
| 種別 | データ |
|------|--------|
| JSON | `{ type: "start_session" }` |
| JSON | `{ type: "stop_session" }` |
| Binary | PCM 16kHz 16bit LE（3200バイト単位で送信） |

### Server → Client
| type | payload | 説明 |
|------|---------|------|
| `status` | `{ text: "listening" \| "stopped" }` | 状態通知 |
| `transcript_partial` | `{ text: "..." }` | 認識中（部分結果） |
| `transcript_final` | `{ text: "..." }` | 認識確定 |
| `ai_start` | `{ userText: "..." }` | AI応答開始 |
| `ai_delta` | `{ text: "..." }` | AI応答ストリーミング（累積テキスト） |
| `ai_complete` | `{ text: "..." }` | AI応答完了 |
| `error` | `{ text: "..." }` | エラー |

## backend/node/server.js

### 環境変数 (.env.example)
```
PORT=3000
AWS_REGION=us-east-1
AWS_PROFILE=toro
MODEL_ID=us.anthropic.claude-opus-4-6-v1
SILENCE_TIMEOUT_MS=700
```

### 依存パッケージ
```
express, ws, @aws-sdk/client-transcribe-streaming,
@aws-sdk/client-bedrock-runtime, @aws-sdk/credential-provider-sso
```

### 音声処理フロー
1. クライアントからPCMバイナリ受信
2. 3200バイト(100ms)ずつバッファリング → Transcribe Streamingへ
3. Transcribe: PCM 16kHz 16bit LE → 日本語テキスト
4. partial/final transcriptをクライアントへ送信
5. 沈黙検出(0.7秒) → AI応答トリガー

### Bedrock呼び出し
- ConverseStreamCommand使用(Anthropic固有ペイロード不要)
- システムプロンプト: 200文字以内の簡潔な日本語回答を指示
- 会話履歴: 最新20メッセージ保持
- ストリーミング応答(ai_delta)でリアルタイム送信

### 静的ファイル配信
- `FRONTEND_DIR = path.resolve(__dirname, '../../frontend')`
- `express.static(FRONTEND_DIR)` でフロントエンド配信
- `/node_modules` もフロントエンド側のSDKを配信

## backend/fastapi/main.py

### 概要
- Node.jsバックエンドと同一のWebSocketプロトコルをFastAPIで実装
- `amazon-transcribe-streaming-sdk` で Transcribe Streaming
- `boto3` で Bedrock ConverseStream
- VoiceSession クラスで接続ごとの状態管理

### 依存パッケージ
```
fastapi, uvicorn[standard], boto3, amazon-transcribe-streaming-sdk
```

## frontend/index.html

### WS接続先
```html
<script>
  // バックエンド切り替え時はここを変更
  window.WS_SERVER = '192.168.0.7:3000';
</script>
```
- ES module importではなくwindowグローバル変数で設定
- Even AppのWebViewではESM importが失敗するとモジュール全体が動かなくなるため

### 自動開始フロー
1. `waitForEvenAppBridge()` でSDK接続
2. `createStartUpPageContainer()` でグラスUI作成
3. `connectWS()` でWebSocket接続
4. bridge + WS両方ready → 500ms後に自動で`start_session`送信
5. `bridge.audioControl(true)` でグラスマイクON

### グラス表示更新
- `transcript_partial` → `updateGlassUser()` でリアルタイム表示
- `ai_delta` → `updateGlassAi()` でストリーミング表示
- `textContainerUpgrade()` で更新

## 重要な注意点
- `safeSend(ws, data)` で `ws.readyState === 1` チェック必須
- Transcribeセッションは `start_session` で即開始(バッファリング不要)
- AI応答後にTranscribeセッションを再起動
- サーバーはシンプルに保つ(余計なフラグ追加は壊す原因)

## 起動手順

### ローカル (Node.js)
1. `aws sso login --profile toro`
2. `cd backend/node && node server.js`
3. QR画像生成: `node -e "require('qrcode').toFile('../../qr.png', 'http://192.168.0.7:3000', {scale:8}, ()=>{})"`
4. Even AppでQR**画像**をスキャン (ターミナルQRは使わない!)

### ローカル (FastAPI)
1. `aws sso login --profile toro`
2. `cd backend/fastapi && uvicorn main:app --host 0.0.0.0 --port 3000`
3. QR画像でスキャン

### Docker (Node.js)
1. `aws sso login --profile toro`
2. `docker build -t voice-backend -f backend/node/Dockerfile .` (プロジェクトルートで実行)
3. `docker run -d --name voice-backend -p 3000:3000 -v "C:/Users/sawas/.aws:/root/.aws:ro" voice-backend`
4. QR画像でスキャン
- AWS SSO認証情報は `-v` でマウント (`/root/.aws:ro`)
- SSO期限切れ時: ホストで `aws sso login --profile toro` → `docker restart voice-backend`
