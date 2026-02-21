import { useEffect, useRef } from 'react';
import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';

export function useBridge({ slog, setStatus }) {
  const bridgeRef = useRef(null);
  const glassReadyRef = useRef(false);
  const glassTextsRef = useRef({ 1: 'You:', 2: 'AI: 話しかけてください' });
  const glassOffsetsRef = useRef({ 1: 0, 2: 0 });

  const api = useRef({
    onEvent: null,
    getBridge() { return bridgeRef.current; },
    isGlassReady() { return glassReadyRef.current; },
    updateGlassUser(text) {},
    updateGlassAi(text) {},
    handleGlassScroll(cid, eventType) {},
  });

  // Wire up methods (always use latest refs)
  api.current.updateGlassUser = (text) => {
    if (!bridgeRef.current || !glassReadyRef.current) return;
    glassTextsRef.current[1] = 'You: ' + text;
    glassOffsetsRef.current[1] = 0;
    bridgeRef.current.textContainerUpgrade({
      containerID: 1, containerName: 'user', content: glassTextsRef.current[1],
    }).catch(() => {});
  };

  api.current.updateGlassAi = (text) => {
    if (!bridgeRef.current || !glassReadyRef.current) return;
    glassTextsRef.current[2] = 'AI: ' + text;
    glassOffsetsRef.current[2] = 0;
    bridgeRef.current.textContainerUpgrade({
      containerID: 2, containerName: 'ai', content: glassTextsRef.current[2],
    }).catch(() => {});
  };

  api.current.handleGlassScroll = (cid, eventType) => {
    if (!bridgeRef.current || !glassReadyRef.current) return;
    const step = 80;
    if (eventType === 1) glassOffsetsRef.current[cid] += step;
    else if (eventType === 2) glassOffsetsRef.current[cid] = Math.max(0, glassOffsetsRef.current[cid] - step);
    const name = cid === 1 ? 'user' : 'ai';
    slog('scroll cid=' + cid + ' offset=' + glassOffsetsRef.current[cid]);
    bridgeRef.current.textContainerUpgrade({
      containerID: cid, containerName: name,
      content: glassTextsRef.current[cid], contentOffset: glassOffsetsRef.current[cid],
    }).catch(() => {});
  };

  useEffect(() => {
    let cancelled = false;
    async function init() {
      slog('init start');
      try {
        const bridge = await waitForEvenAppBridge();
        if (cancelled) return;
        bridgeRef.current = bridge;
        slog('bridge ready');
        setStatus({ cls: 'connected', text: 'SDK接続済み' });

        // Glass UI setup
        const r = await bridge.createStartUpPageContainer({
          containerTotalNum: 2,
          textObject: [
            { xPosition: 0, yPosition: 0, width: 576, height: 80,
              borderWidth: 1, borderColor: 15, borderRdaius: 5, paddingLength: 8,
              containerID: 1, containerName: 'user', content: 'You:', isEventCapture: 0 },
            { xPosition: 0, yPosition: 88, width: 576, height: 190,
              borderWidth: 1, borderColor: 15, borderRdaius: 5, paddingLength: 8,
              containerID: 2, containerName: 'ai', content: 'AI: 話しかけてください', isEventCapture: 1 },
          ],
        });
        glassReadyRef.current = (r === 0);
        slog('Glass UI created: result=' + r + (r === 0 ? ' OK' : ' FAIL'));

        // Event listener
        bridge.onEvenHubEvent((ev) => {
          if (api.current.onEvent) api.current.onEvent(ev);
        });
        slog('event listeners set');
      } catch (e) {
        slog('init error: ' + e.message);
        setStatus({ cls: '', text: 'SDK未接続' });
      }
    }
    init();
    return () => { cancelled = true; };
  }, []);

  return api;
}
