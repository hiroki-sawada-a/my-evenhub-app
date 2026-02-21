import { useEffect } from 'react';

export function useSession({
  bridge, ws, sessionActiveRef, pcmCountRef, slog,
  setUserHistory, setAiHistory, setUserPartial, setAiStreaming,
}) {
  useEffect(() => {
    function tryAutoStart() {
      const b = bridge.current?.getBridge();
      const socket = ws.current;
      if (sessionActiveRef.current || !socket || socket.readyState !== 1 || !b) return;

      slog('Auto-start session in 500ms');
      setTimeout(() => {
        const s = ws.current;
        if (sessionActiveRef.current || !s || s.readyState !== 1) return;
        sessionActiveRef.current = true;
        pcmCountRef.current = 0;
        setUserHistory([]); setAiHistory([]);
        setUserPartial(null); setAiStreaming(null);
        slog('audioControl(true)');
        bridge.current.getBridge().audioControl(true).catch((e) => {
          slog('audioControl error: ' + e.message);
        });
        s.send(JSON.stringify({ type: 'start_session' }));
        slog('start_session sent');
      }, 500);
    }

    // Register bridge event handler for PCM + scroll
    bridge.current.onEvent = (ev) => {
      if (ev.audioEvent && ev.audioEvent.audioPcm) {
        pcmCountRef.current++;
        if (pcmCountRef.current <= 3 || pcmCountRef.current % 50 === 0) {
          slog('PCM #' + pcmCountRef.current + ' len=' + ev.audioEvent.audioPcm.length);
        }
        const s = ws.current;
        if (sessionActiveRef.current && s && s.readyState === 1) {
          s.send(ev.audioEvent.audioPcm);
        }
      } else if (ev.textEvent) {
        slog('textEvent cid=' + ev.textEvent.containerID + ' type=' + ev.textEvent.eventType);
        bridge.current.handleGlassScroll(ev.textEvent.containerID, ev.textEvent.eventType);
      } else if (ev.sysEvent) {
        slog('sysEvent: ' + ev.sysEvent.eventType);
      }
    };

    // Poll for readiness
    const interval = setInterval(() => {
      if (!sessionActiveRef.current) tryAutoStart();
    }, 500);

    return () => clearInterval(interval);
  }, []);
}
