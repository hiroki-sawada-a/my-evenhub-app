const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');
const {
  TranscribeStreamingClient,
  StartStreamTranscriptionCommand,
} = require('@aws-sdk/client-transcribe-streaming');
const {
  BedrockRuntimeClient,
  ConverseStreamCommand,
} = require('@aws-sdk/client-bedrock-runtime');
const { fromSSO } = require('@aws-sdk/credential-provider-sso');

const PORT = process.env.PORT || 3000;
const AWS_REGION = process.env.AWS_REGION || 'us-east-1';
const AWS_PROFILE = process.env.AWS_PROFILE || 'toro';
const MODEL_ID = process.env.MODEL_ID || 'us.anthropic.claude-opus-4-6-v1';
const SILENCE_TIMEOUT_MS = parseInt(process.env.SILENCE_TIMEOUT_MS || '700', 10);

const FRONTEND_DIR = process.env.NODE_ENV === 'production'
  ? path.resolve(__dirname, '../../frontend/dist')
  : path.resolve(__dirname, '../../frontend');

const credentials = fromSSO({ profile: AWS_PROFILE });

const transcribeClient = new TranscribeStreamingClient({
  region: AWS_REGION,
  credentials,
});

const bedrockClient = new BedrockRuntimeClient({
  region: AWS_REGION,
  credentials,
});

const app = express();
app.use(express.static(FRONTEND_DIR));
app.use('/node_modules', express.static(path.join(FRONTEND_DIR, 'node_modules')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function safeSend(ws, data) {
  if (ws.readyState === 1) ws.send(data);
}

wss.on('connection', (ws) => {
  console.log('[WS] Client connected');

  let pcmBuffer = Buffer.alloc(0);
  let isRecording = false;
  let audioGenerator = null;
  let silenceTimer = null;
  let pendingTranscript = '';
  let isProcessingAI = false;
  let conversationHistory = [];

  function createAudioStream() {
    const queue = [];
    let resolve = null;
    let done = false;
    return {
      push(chunk) {
        if (resolve) { const r = resolve; resolve = null; r({ value: { AudioEvent: { AudioChunk: chunk } }, done: false }); }
        else { queue.push(chunk); }
      },
      end() {
        done = true;
        if (resolve) { const r = resolve; resolve = null; r({ value: undefined, done: true }); }
      },
      iterator: {
        next() {
          if (queue.length > 0) { const c = queue.shift(); return Promise.resolve({ value: { AudioEvent: { AudioChunk: c } }, done: false }); }
          if (done) return Promise.resolve({ value: undefined, done: true });
          return new Promise((r) => { resolve = r; });
        },
        [Symbol.asyncIterator]() { return this; },
      },
    };
  }

  function resetSilenceTimer() {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      if (pendingTranscript.trim() && !isProcessingAI) {
        triggerAI(pendingTranscript.trim());
      }
    }, SILENCE_TIMEOUT_MS);
  }

  async function startTranscribeSession() {
    const audioStream = createAudioStream();
    audioGenerator = audioStream;
    pendingTranscript = '';

    const command = new StartStreamTranscriptionCommand({
      LanguageCode: 'ja-JP',
      MediaEncoding: 'pcm',
      MediaSampleRateHertz: 16000,
      AudioStream: audioStream.iterator,
    });

    try {
      const response = await transcribeClient.send(command);
      console.log('[Transcribe] Session started');

      for await (const event of response.TranscriptResultStream) {
        if (event.TranscriptEvent) {
          const results = event.TranscriptEvent.Transcript.Results;
          for (const result of results) {
            if (!result.Alternatives || result.Alternatives.length === 0) continue;
            const transcript = result.Alternatives[0].Transcript;
            if (result.IsPartial) {
              safeSend(ws, JSON.stringify({ type: 'transcript_partial', text: pendingTranscript + transcript }));
            } else {
              pendingTranscript += transcript;
              safeSend(ws, JSON.stringify({ type: 'transcript_final', text: pendingTranscript }));
              resetSilenceTimer();
            }
          }
        }
      }
      console.log('[Transcribe] Session ended');
    } catch (err) {
      console.error('[Transcribe] Error:', err.message);
    }
  }

  async function triggerAI(userText) {
    if (silenceTimer) clearTimeout(silenceTimer);
    isProcessingAI = true;
    pendingTranscript = '';

    console.log('[AI] User:', userText);
    safeSend(ws, JSON.stringify({ type: 'ai_start', userText }));

    if (audioGenerator) { audioGenerator.end(); audioGenerator = null; }

    conversationHistory.push({ role: 'user', content: [{ text: userText }] });
    if (conversationHistory.length > 20) conversationHistory = conversationHistory.slice(-20);

    await callBedrock();

    isProcessingAI = false;

    // Restart transcribe for next utterance
    if (isRecording) {
      pcmBuffer = Buffer.alloc(0);
      startTranscribeSession();
      safeSend(ws, JSON.stringify({ type: 'status', text: 'listening' }));
    }
  }

  async function callBedrock() {
    const sysPrompt = 'あなたはスマートグラスに表示するAIアシスタントです。回答は200文字以内で簡潔に。日本語で回答。箇条書きや記号は最小限に。会話の流れを意識して自然に応答。';

    try {
      const response = await bedrockClient.send(new ConverseStreamCommand({
        modelId: MODEL_ID,
        system: [{ text: sysPrompt }],
        messages: conversationHistory,
        inferenceConfig: { maxTokens: 512, temperature: 0.7 },
      }));
      let full = '';
      for await (const event of response.stream) {
        if (event.contentBlockDelta?.delta?.text) {
          full += event.contentBlockDelta.delta.text;
          safeSend(ws, JSON.stringify({ type: 'ai_delta', text: full }));
        }
      }
      conversationHistory.push({ role: 'assistant', content: [{ text: full }] });
      safeSend(ws, JSON.stringify({ type: 'ai_complete', text: full }));
      console.log('[AI] Response:', full.substring(0, 80));
    } catch (err) {
      console.error('[Bedrock] Error:', err.message);
      if (err.name === 'ValidationException' || err.name === 'AccessDeniedException') {
        try {
          const response = await bedrockClient.send(new ConverseStreamCommand({
            modelId: 'anthropic.claude-opus-4-6-v1',
            system: [{ text: sysPrompt }],
            messages: conversationHistory,
            inferenceConfig: { maxTokens: 512, temperature: 0.7 },
          }));
          let full = '';
          for await (const event of response.stream) {
            if (event.contentBlockDelta?.delta?.text) {
              full += event.contentBlockDelta.delta.text;
              safeSend(ws, JSON.stringify({ type: 'ai_delta', text: full }));
            }
          }
          conversationHistory.push({ role: 'assistant', content: [{ text: full }] });
          safeSend(ws, JSON.stringify({ type: 'ai_complete', text: full }));
        } catch (e2) {
          safeSend(ws, JSON.stringify({ type: 'error', text: 'Bedrockエラー: ' + e2.message }));
        }
      } else {
        safeSend(ws, JSON.stringify({ type: 'error', text: 'Bedrockエラー: ' + err.message }));
      }
    }
  }

  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      if (!isRecording || !audioGenerator || isProcessingAI) return;
      pcmBuffer = Buffer.concat([pcmBuffer, Buffer.from(data)]);
      while (pcmBuffer.length >= 3200) {
        const chunk = pcmBuffer.subarray(0, 3200);
        pcmBuffer = pcmBuffer.subarray(3200);
        audioGenerator.push(chunk);
      }
    } else {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'start_session') {
          console.log('[WS] Start session');
          isRecording = true;
          isProcessingAI = false;
          pcmBuffer = Buffer.alloc(0);
          pendingTranscript = '';
          conversationHistory = [];
          startTranscribeSession();
          safeSend(ws, JSON.stringify({ type: 'status', text: 'listening' }));
        } else if (msg.type === 'stop_session') {
          console.log('[WS] Stop session');
          isRecording = false;
          if (silenceTimer) clearTimeout(silenceTimer);
          if (pendingTranscript.trim() && !isProcessingAI) {
            triggerAI(pendingTranscript.trim());
          } else if (audioGenerator) {
            audioGenerator.end(); audioGenerator = null;
          }
          safeSend(ws, JSON.stringify({ type: 'status', text: 'stopped' }));
        }
      } catch (err) {
        console.error('[WS] Invalid message:', err);
      }
    }
  });

  ws.on('close', () => {
    console.log('[WS] Client disconnected');
    isRecording = false;
    if (silenceTimer) clearTimeout(silenceTimer);
    if (audioGenerator) { audioGenerator.end(); audioGenerator = null; }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[Server] Listening on http://0.0.0.0:${PORT}`);
  console.log(`[Server] Serving frontend from: ${FRONTEND_DIR}`);
});
