# G2 Glass AI Voice Assistant

Even Realities G2スマートグラス向けのAI音声アシスタント。
グラスのマイクで音声を拾い、リアルタイムで文字起こし・AI応答をグラスのディスプレイに表示する。

## 構成

```
frontend/          … Glass WebView アプリ (EvenHub SDK)
backend/node/      … Node.js バックエンド (Express + WebSocket)
backend/fastapi/   … FastAPI バックエンド (同一プロトコル、検証用)
```

### 処理フロー

```
G2マイク → SDK → WebView → WebSocket → Backend
  → AWS Transcribe Streaming (STT)
  → AWS Bedrock Claude (LLM)
  → WebSocket → WebView → SDK → G2ディスプレイ
```

## セットアップ

```bash
# フロントエンド (SDK)
cd frontend && npm install

# バックエンド (Node.js)
cd backend/node && npm install
```

### AWS認証

```bash
aws sso login --profile toro
```

## 起動

### ローカル (Node.js)

```bash
cd backend/node
node server.js
```

### ローカル (FastAPI)

```bash
cd backend/fastapi
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 3000
```

### Docker

```bash
# プロジェクトルートで実行
docker build -t voice-backend -f backend/node/Dockerfile .
docker run -d --name voice-backend -p 3000:3000 \
  -v "$HOME/.aws:/root/.aws:ro" voice-backend
```

## グラス接続

QRコードをPNG画像で生成し、Even Realitiesアプリでスキャンする。

```bash
node -e "require('qrcode').toFile('qr.png', 'http://192.168.0.7:3000', {scale:8}, ()=>{})"
```

> ターミナルのQR表示はEven Appで読み取れない場合がある。必ず画像ファイルを使うこと。

## 環境変数

| 変数 | デフォルト | 説明 |
|------|-----------|------|
| `PORT` | `3000` | サーバーポート |
| `AWS_REGION` | `us-east-1` | AWSリージョン |
| `AWS_PROFILE` | `toro` | AWS SSOプロファイル |
| `MODEL_ID` | `us.anthropic.claude-opus-4-6-v1` | Bedrockモデル |
| `SILENCE_TIMEOUT_MS` | `700` | 沈黙検出閾値 (ms) |

## 技術スタック

- **フロントエンド**: EvenHub SDK (`@evenrealities/even_hub_sdk`)
- **Node.js**: Express, ws, AWS SDK (Transcribe Streaming, Bedrock Runtime)
- **FastAPI**: FastAPI, uvicorn, boto3, amazon-transcribe-streaming-sdk
- **音声**: PCM 16kHz 16bit LE, 日本語 (ja-JP)
- **AI**: Claude Opus 4.6 (Bedrock ConverseStream API)
