import { useEffect, useRef } from 'react';

export function useWebSocket({ slog, setStatus, onMessage }) {
  const wsRef = useRef(null);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => {
    let reconnectTimer = null;
    let cancelled = false;

    function connect() {
      const url = 'ws://' + window.WS_SERVER + '/ws';
      slog('WS connecting: ' + url);
      const socket = new WebSocket(url);
      wsRef.current = socket;

      socket.onopen = () => {
        slog('WS connected');
        setStatus({ cls: 'connected', text: 'サーバー接続済み' });
      };

      socket.onmessage = (e) => {
        try {
          const m = JSON.parse(e.data);
          slog('WS recv: ' + m.type);
          onMessageRef.current(m);
        } catch (x) { slog('WS parse error'); }
      };

      socket.onclose = () => {
        slog('WS closed');
        setStatus({ cls: '', text: '再接続中...' });
        wsRef.current = null;
        if (!cancelled) reconnectTimer = setTimeout(connect, 3000);
      };

      socket.onerror = () => { slog('WS error'); };
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  return wsRef;
}
