import { useState, useRef, useCallback } from 'react';
import { useBridge } from './hooks/useBridge';
import { useWebSocket } from './hooks/useWebSocket';
import { useSession } from './hooks/useSession';
import StatusBar from './components/StatusBar';
import TranscriptPanel from './components/TranscriptPanel';
import LiveIndicator from './components/LiveIndicator';
import ImageTestBar from './components/ImageTestBar';
import SystemLog from './components/SystemLog';

export default function App() {
  const [status, setStatus] = useState({ cls: '', text: '初期化中...' });
  const [userHistory, setUserHistory] = useState([]);
  const [aiHistory, setAiHistory] = useState([]);
  const [userPartial, setUserPartial] = useState(null);
  const [aiStreaming, setAiStreaming] = useState(null);
  const [liveText, setLiveText] = useState('');
  const [logs, setLogs] = useState([]);

  const sessionActiveRef = useRef(false);
  const pcmCountRef = useRef(0);

  const slog = useCallback((msg) => {
    setLogs(prev => {
      const t = new Date();
      const entry = t.toLocaleTimeString() + '.' + String(t.getMilliseconds()).padStart(3, '0') + ' ' + msg;
      const next = [...prev, entry];
      return next.length > 50 ? next.slice(-50) : next;
    });
  }, []);

  const bridge = useBridge({ slog, setStatus });

  const onMessage = useCallback((m) => {
    switch (m.type) {
      case 'status':
        if (m.text === 'listening') { setStatus({ cls: 'listening', text: '聞いています...' }); setLiveText(''); }
        break;
      case 'transcript_partial':
        setUserPartial(m.text); setLiveText('...認識中');
        bridge.current?.updateGlassUser(m.text);
        break;
      case 'transcript_final':
        setUserPartial(m.text); setLiveText('');
        break;
      case 'ai_start':
        if (m.userText) {
          setUserHistory(prev => [...prev, m.userText]);
          setUserPartial(null);
          bridge.current?.updateGlassUser(m.userText);
        }
        setLiveText(''); setStatus({ cls: 'processing', text: 'AI応答中...' });
        setAiStreaming('...');
        break;
      case 'ai_delta':
        setAiStreaming(m.text);
        bridge.current?.updateGlassAi(m.text);
        break;
      case 'ai_complete':
        setAiHistory(prev => [...prev, m.text]);
        setAiStreaming(null);
        break;
      case 'error':
        slog('ERROR: ' + m.text);
        setStatus({ cls: 'connected', text: 'エラー' });
        break;
    }
  }, [slog, bridge]);

  const ws = useWebSocket({ slog, setStatus, onMessage });

  useSession({
    bridge, ws, sessionActiveRef, pcmCountRef, slog,
    setUserHistory, setAiHistory, setUserPartial, setAiStreaming,
  });

  return (
    <>
      <div id="header"><h1>AI Voice Assistant</h1></div>
      <StatusBar cls={status.cls} text={status.text} />
      <div id="panels">
        <TranscriptPanel label="YOU" history={userHistory} partial={userPartial}
          placeholderText="話しかけてください..." variant="user" />
        <LiveIndicator text={liveText} />
        <TranscriptPanel label="AI" history={aiHistory} streaming={aiStreaming}
          placeholderText="応答がここに表示されます" variant="ai" />
      </div>
      <ImageTestBar bridge={bridge} slog={slog} />
      <SystemLog logs={logs} />
    </>
  );
}
