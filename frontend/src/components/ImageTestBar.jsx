export default function ImageTestBar({ bridge, slog }) {
  async function handleImageTest() {
    const b = bridge.current?.getBridge();
    if (!b) { slog('bridge not ready'); return; }
    slog('=== Image Test Start ===');
    try {
      // Reset to text-only layout first
      slog('Step0: reset to text layout first...');
      await b.rebuildPageContainer({
        containerTotalNum: 1,
        textObject: [
          { xPosition: 0, yPosition: 0, width: 576, height: 40,
            borderWidth: 1, borderColor: 15, borderRdaius: 3, paddingLength: 6,
            containerID: 1, containerName: 'reset', content: 'Resetting...', isEventCapture: 1 },
        ],
      });
      await new Promise(ok => setTimeout(ok, 1000));

      // Rebuild with text + image
      slog('Step1: rebuildPageContainer text+image...');
      const r = await b.rebuildPageContainer({
        containerTotalNum: 2,
        textObject: [
          { xPosition: 0, yPosition: 0, width: 576, height: 40,
            borderWidth: 1, borderColor: 15, borderRdaius: 3, paddingLength: 6,
            containerID: 1, containerName: 'info', content: 'Image Test', isEventCapture: 1 },
        ],
        imageObject: [
          { xPosition: 100, yPosition: 50, width: 100, height: 80,
            containerID: 2, containerName: 'img1' },
        ],
      });
      slog('Step1 result: ' + JSON.stringify(r) + ' type=' + typeof r);

      // Generate test image via Canvas
      const w = 100, h = 80;
      const cvs = document.createElement('canvas');
      cvs.width = w; cvs.height = h;
      const ctx = cvs.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#000';
      ctx.fillRect(10, 10, 80, 60);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(15, 15); ctx.lineTo(85, 65); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(85, 15); ctx.lineTo(15, 65); ctx.stroke();

      // PNG file bytes
      slog('Step2D: PNG file bytes...');
      try {
        const blob = await new Promise(r => cvs.toBlob(r, 'image/png'));
        const ab = await blob.arrayBuffer();
        const pngBytes = Array.from(new Uint8Array(ab));
        slog('PNG bytes len=' + pngBytes.length);
        const irD = await b.updateImageRawData({
          containerID: 2, containerName: 'img1',
          imageData: pngBytes,
        });
        slog('Step2D result: ' + JSON.stringify(irD));
      } catch (eD) { slog('Step2D error: ' + eD.message); }

      // PNG Uint8Array
      slog('Step2E: PNG Uint8Array...');
      try {
        const blob2 = await new Promise(r => cvs.toBlob(r, 'image/png'));
        const ab2 = await blob2.arrayBuffer();
        const uint8 = new Uint8Array(ab2);
        slog('Uint8Array len=' + uint8.length);
        const irE = await b.updateImageRawData({
          containerID: 2, containerName: 'img1',
          imageData: uint8,
        });
        slog('Step2E result: ' + JSON.stringify(irE));
      } catch (eE) { slog('Step2E error: ' + eE.message); }

      // BMP bytes
      slog('Step2F: BMP bytes...');
      try {
        const rgba = ctx.getImageData(0, 0, w, h).data;
        const rowSize = Math.ceil(w * 3 / 4) * 4;
        const imgSize = rowSize * h;
        const fileSize = 54 + imgSize;
        const bmp = new Uint8Array(fileSize);
        const dv = new DataView(bmp.buffer);
        bmp[0] = 0x42; bmp[1] = 0x4D;
        dv.setUint32(2, fileSize, true);
        dv.setUint32(10, 54, true);
        dv.setUint32(14, 40, true);
        dv.setInt32(18, w, true);
        dv.setInt32(22, h, true);
        dv.setUint16(26, 1, true);
        dv.setUint16(28, 24, true);
        dv.setUint32(34, imgSize, true);
        for (let y = 0; y < h; y++) {
          const srcRow = (h - 1 - y) * w * 4;
          const dstRow = 54 + y * rowSize;
          for (let x = 0; x < w; x++) {
            const si = srcRow + x * 4;
            const di = dstRow + x * 3;
            bmp[di] = rgba[si + 2];
            bmp[di + 1] = rgba[si + 1];
            bmp[di + 2] = rgba[si];
          }
        }
        const bmpArr = Array.from(bmp);
        slog('BMP bytes len=' + bmpArr.length);
        const irF = await b.updateImageRawData({
          containerID: 2, containerName: 'img1',
          imageData: bmpArr,
        });
        slog('Step2F result: ' + JSON.stringify(irF));
      } catch (eF) { slog('Step2F error: ' + eF.message); }
    } catch (e) {
      slog('Image test error: ' + e.message);
      slog('Stack: ' + (e.stack || 'none').substring(0, 200));
    }
    slog('=== Image Test End ===');
  }

  async function handleReset() {
    const b = bridge.current?.getBridge();
    if (!b) return;
    slog('Resetting to normal layout...');
    try {
      const r = await b.rebuildPageContainer({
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
      slog('Reset result: ' + r);
    } catch (e) { slog('Reset error: ' + e.message); }
  }

  const btnStyle = {
    fontSize: '11px', padding: '4px 12px', background: '#333',
    color: '#fff', border: '1px solid #555', borderRadius: '4px',
  };

  return (
    <div id="test-bar" style={{ padding: '4px 10px', borderTop: '1px solid #222', flexShrink: 0 }}>
      <button onClick={handleImageTest} style={btnStyle}>画像テスト</button>
      <button onClick={handleReset} style={{ ...btnStyle, marginLeft: '4px' }}>元に戻す</button>
    </div>
  );
}
