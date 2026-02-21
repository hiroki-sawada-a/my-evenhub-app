"""
G2 Glass AI Voice Assistant - FastAPI Backend

Same WebSocket protocol as the Node.js backend.
Handles: PCM audio -> AWS Transcribe Streaming -> Bedrock Claude -> response
"""

import asyncio
import json
import os
from pathlib import Path

import boto3
from amazon_transcribe.client import TranscribeStreamingClient
from amazon_transcribe.handlers import TranscriptResultStreamHandler
from amazon_transcribe.model import TranscriptEvent
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

PORT = int(os.environ.get("PORT", "3000"))
AWS_REGION = os.environ.get("AWS_REGION", "us-east-1")
AWS_PROFILE = os.environ.get("AWS_PROFILE", "toro")
MODEL_ID = os.environ.get("MODEL_ID", "us.anthropic.claude-opus-4-6-v1")
SILENCE_TIMEOUT_MS = int(os.environ.get("SILENCE_TIMEOUT_MS", "700"))

FRONTEND_DIR = Path(__file__).resolve().parent.parent.parent / "frontend"

# AWS clients
session = boto3.Session(profile_name=AWS_PROFILE, region_name=AWS_REGION)
bedrock_client = session.client("bedrock-runtime", region_name=AWS_REGION)
transcribe_client = TranscribeStreamingClient(region=AWS_REGION)

app = FastAPI()

# Serve frontend static files
app.mount("/node_modules", StaticFiles(directory=str(FRONTEND_DIR / "node_modules")), name="node_modules")


class TranscribeHandler(TranscriptResultStreamHandler):
    """Handles Transcribe streaming results and forwards to WebSocket."""

    def __init__(self, stream, ws_send, on_final):
        super().__init__(stream)
        self._ws_send = ws_send
        self._on_final = on_final
        self.pending_transcript = ""

    async def handle_transcript_event(self, transcript_event: TranscriptEvent):
        results = transcript_event.transcript.results
        for result in results:
            if not result.alternatives:
                continue
            transcript = result.alternatives[0].transcript
            if result.is_partial:
                await self._ws_send(json.dumps({
                    "type": "transcript_partial",
                    "text": self.pending_transcript + transcript,
                }))
            else:
                self.pending_transcript += transcript
                await self._ws_send(json.dumps({
                    "type": "transcript_final",
                    "text": self.pending_transcript,
                }))
                await self._on_final(self.pending_transcript)


class VoiceSession:
    """Manages a single voice assistant session per WebSocket connection."""

    def __init__(self, ws: WebSocket):
        self.ws = ws
        self.is_recording = False
        self.is_processing_ai = False
        self.pending_transcript = ""
        self.conversation_history: list[dict] = []
        self.silence_task: asyncio.Task | None = None
        self.audio_queue: asyncio.Queue[bytes | None] = asyncio.Queue()
        self.transcribe_task: asyncio.Task | None = None

    async def safe_send(self, data: str):
        try:
            await self.ws.send_text(data)
        except Exception:
            pass

    def reset_silence_timer(self):
        if self.silence_task and not self.silence_task.done():
            self.silence_task.cancel()
        self.silence_task = asyncio.create_task(self._silence_timeout())

    async def _silence_timeout(self):
        await asyncio.sleep(SILENCE_TIMEOUT_MS / 1000.0)
        if self.pending_transcript.strip() and not self.is_processing_ai:
            await self.trigger_ai(self.pending_transcript.strip())

    async def start_session(self):
        self.is_recording = True
        self.is_processing_ai = False
        self.pending_transcript = ""
        self.conversation_history = []
        self.audio_queue = asyncio.Queue()
        self.transcribe_task = asyncio.create_task(self._run_transcribe())
        await self.safe_send(json.dumps({"type": "status", "text": "listening"}))
        print("[WS] Start session")

    async def stop_session(self):
        self.is_recording = False
        if self.silence_task and not self.silence_task.done():
            self.silence_task.cancel()
        if self.pending_transcript.strip() and not self.is_processing_ai:
            await self.trigger_ai(self.pending_transcript.strip())
        else:
            await self._stop_transcribe()
        await self.safe_send(json.dumps({"type": "status", "text": "stopped"}))
        print("[WS] Stop session")

    async def _stop_transcribe(self):
        if self.audio_queue:
            await self.audio_queue.put(None)  # Signal end
        if self.transcribe_task and not self.transcribe_task.done():
            try:
                await asyncio.wait_for(self.transcribe_task, timeout=5.0)
            except (asyncio.TimeoutError, Exception):
                self.transcribe_task.cancel()

    async def _run_transcribe(self):
        """Run AWS Transcribe Streaming session."""
        self.pending_transcript = ""

        async def audio_stream():
            while True:
                chunk = await self.audio_queue.get()
                if chunk is None:
                    break
                yield chunk

        async def on_final(text: str):
            self.pending_transcript = text
            self.reset_silence_timer()

        try:
            stream = await transcribe_client.start_stream_transcription(
                language_code="ja-JP",
                media_encoding="pcm",
                media_sample_rate_hz=16000,
            )
            handler = TranscribeHandler(
                stream.output_stream,
                self.safe_send,
                on_final,
            )
            handler.pending_transcript = ""

            async def send_audio():
                async for chunk in audio_stream():
                    await stream.input_stream.send_audio_event(audio_chunk=chunk)
                await stream.input_stream.end_stream()

            await asyncio.gather(send_audio(), handler.handle_events())
            # Sync pending transcript from handler
            self.pending_transcript = handler.pending_transcript
            print("[Transcribe] Session ended")
        except Exception as e:
            print(f"[Transcribe] Error: {e}")

    def push_audio(self, data: bytes):
        if not self.is_recording or self.is_processing_ai:
            return
        # Send in 3200-byte chunks (100ms of 16kHz 16bit mono)
        self._pcm_buffer = getattr(self, "_pcm_buffer", b"") + data
        while len(self._pcm_buffer) >= 3200:
            chunk = self._pcm_buffer[:3200]
            self._pcm_buffer = self._pcm_buffer[3200:]
            try:
                self.audio_queue.put_nowait(chunk)
            except asyncio.QueueFull:
                pass

    async def trigger_ai(self, user_text: str):
        if self.silence_task and not self.silence_task.done():
            self.silence_task.cancel()
        self.is_processing_ai = True
        self.pending_transcript = ""

        print(f"[AI] User: {user_text}")
        await self.safe_send(json.dumps({"type": "ai_start", "userText": user_text}))

        # Stop current transcribe session
        await self._stop_transcribe()

        self.conversation_history.append({
            "role": "user",
            "content": [{"text": user_text}],
        })
        if len(self.conversation_history) > 20:
            self.conversation_history = self.conversation_history[-20:]

        await self._call_bedrock()

        self.is_processing_ai = False

        # Restart transcribe for next utterance
        if self.is_recording:
            self._pcm_buffer = b""
            self.audio_queue = asyncio.Queue()
            self.transcribe_task = asyncio.create_task(self._run_transcribe())
            await self.safe_send(json.dumps({"type": "status", "text": "listening"}))

    async def _call_bedrock(self):
        sys_prompt = "あなたはスマートグラスに表示するAIアシスタントです。回答は200文字以内で簡潔に。日本語で回答。箇条書きや記号は最小限に。会話の流れを意識して自然に応答。"

        model_ids = [MODEL_ID, "anthropic.claude-opus-4-6-v1"]

        for i, model_id in enumerate(model_ids):
            try:
                response = bedrock_client.converse_stream(
                    modelId=model_id,
                    system=[{"text": sys_prompt}],
                    messages=self.conversation_history,
                    inferenceConfig={"maxTokens": 512, "temperature": 0.7},
                )
                full = ""
                for event in response["stream"]:
                    if "contentBlockDelta" in event:
                        delta = event["contentBlockDelta"].get("delta", {})
                        if "text" in delta:
                            full += delta["text"]
                            await self.safe_send(json.dumps({
                                "type": "ai_delta",
                                "text": full,
                            }))

                self.conversation_history.append({
                    "role": "assistant",
                    "content": [{"text": full}],
                })
                await self.safe_send(json.dumps({
                    "type": "ai_complete",
                    "text": full,
                }))
                print(f"[AI] Response: {full[:80]}")
                return  # Success
            except Exception as e:
                if i == 0 and ("ValidationException" in str(type(e).__name__) or "AccessDeniedException" in str(type(e).__name__)):
                    print(f"[Bedrock] Fallback from {model_id}: {e}")
                    continue
                await self.safe_send(json.dumps({
                    "type": "error",
                    "text": f"Bedrockエラー: {e}",
                }))
                return

    async def cleanup(self):
        self.is_recording = False
        if self.silence_task and not self.silence_task.done():
            self.silence_task.cancel()
        await self._stop_transcribe()


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    print("[WS] Client connected")
    voice_session = VoiceSession(ws)

    try:
        while True:
            message = await ws.receive()

            if message["type"] == "websocket.receive":
                if "bytes" in message and message["bytes"]:
                    voice_session.push_audio(message["bytes"])
                elif "text" in message and message["text"]:
                    try:
                        msg = json.loads(message["text"])
                        if msg.get("type") == "start_session":
                            await voice_session.start_session()
                        elif msg.get("type") == "stop_session":
                            await voice_session.stop_session()
                    except json.JSONDecodeError:
                        print("[WS] Invalid message")
            elif message["type"] == "websocket.disconnect":
                break
    except WebSocketDisconnect:
        pass
    finally:
        await voice_session.cleanup()
        print("[WS] Client disconnected")


# Serve frontend index.html for root path
@app.get("/")
async def serve_index():
    from fastapi.responses import FileResponse
    return FileResponse(str(FRONTEND_DIR / "index.html"))


# Serve frontend static files (config.js etc.)
@app.get("/{file_path:path}")
async def serve_static(file_path: str):
    from fastapi.responses import FileResponse
    full_path = FRONTEND_DIR / file_path
    if full_path.is_file():
        return FileResponse(str(full_path))
    from fastapi.responses import JSONResponse
    return JSONResponse({"error": "Not found"}, status_code=404)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=PORT)
