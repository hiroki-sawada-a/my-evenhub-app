---
name: glass-image
description: G2グラスへの画像表示。ImageContainer作成、updateImageRawData、PNG/BMPバイナリ送信。グラスに画像を表示したい時に使用。
---

# G2 Glass 画像表示

## 対象ファイル
- `frontend/index.html` - Glass WebViewアプリ

## 制約
- **ImageContainer サイズ**: width 20-200, height 20-100 (TextContainerより厳しい)
- `createStartUpPageContainer` では画像コンテナ使用不可(起動時は転送量が大きすぎる)
- `rebuildPageContainer` でのみ画像コンテナ作成可能
- 画像の連続送信不可 - 前の送信完了を待ってから次を送る
- グラスは**4階調グレースケール**表示(imageToGray4変換)

## ワークフロー

### Step 1: コンテナ作成
```javascript
// 連続rebuildは失敗するので、先にテキストのみにリセット
await bridge.rebuildPageContainer({
  containerTotalNum: 1,
  textObject: [
    { xPosition:0, yPosition:0, width:576, height:40,
      borderWidth:1, borderColor:15, borderRdaius:3, paddingLength:6,
      containerID:1, containerName:'reset', content:'Loading...', isEventCapture:1 },
  ],
});
await new Promise(ok => setTimeout(ok, 1000)); // 1秒待機必須

// テキスト+画像で再構築
var r = await bridge.rebuildPageContainer({
  containerTotalNum: 2,
  textObject: [
    { xPosition:0, yPosition:0, width:576, height:40,
      borderWidth:1, borderColor:15, borderRdaius:3, paddingLength:6,
      containerID:1, containerName:'info', content:'Title', isEventCapture:1 },
  ],
  imageObject: [
    { xPosition:100, yPosition:50, width:100, height:80,
      containerID:2, containerName:'img1' },
  ],
});
```

### Step 2: 画像データ送信
```javascript
// Canvas → PNGバイナリ → number[] で送信
const cvs = document.createElement('canvas');
cvs.width = 100; cvs.height = 80;
const ctx = cvs.getContext('2d');
// ... canvasに描画 ...

const blob = await new Promise(r => cvs.toBlob(r, 'image/png'));
const ab = await blob.arrayBuffer();
const pngBytes = Array.from(new Uint8Array(ab));

var result = await bridge.updateImageRawData({
  containerID: 2,
  containerName: 'img1',
  imageData: pngBytes,  // PNG/BMPファイルバイナリのnumber[]
});
```

## imageData形式 (重要!)
| 形式 | 結果 |
|------|------|
| base64 PNG文字列 | **sendFailed** |
| 生ピクセル(RGBA) number[] | successだが**表示されない** |
| 生ピクセル(grayscale) number[] | successだが**表示されない** |
| **PNGファイルバイト number[]** | **success + 表示OK** |
| **PNGファイル Uint8Array** | **success + 表示OK** |
| **BMPファイルバイト number[]** | **success + 表示OK** |

## BMP生成例 (Canvas不要)
```javascript
const w = 100, h = 80;
const rgba = ctx.getImageData(0,0,w,h).data;
const rowSize = Math.ceil(w*3/4)*4;
const imgSize = rowSize * h;
const fileSize = 54 + imgSize;
const bmp = new Uint8Array(fileSize);
const dv = new DataView(bmp.buffer);
bmp[0]=0x42; bmp[1]=0x4D;
dv.setUint32(2, fileSize, true);
dv.setUint32(10, 54, true);
dv.setUint32(14, 40, true);
dv.setInt32(18, w, true);
dv.setInt32(22, h, true);
dv.setUint16(26, 1, true);
dv.setUint16(28, 24, true);
dv.setUint32(34, imgSize, true);
for (let y = 0; y < h; y++) {
  const srcRow = (h-1-y)*w*4;
  const dstRow = 54 + y*rowSize;
  for (let x = 0; x < w; x++) {
    bmp[dstRow+x*3]   = rgba[srcRow+x*4+2]; // B
    bmp[dstRow+x*3+1] = rgba[srcRow+x*4+1]; // G
    bmp[dstRow+x*3+2] = rgba[srcRow+x*4];   // R
  }
}
const bmpArr = Array.from(bmp);
```

## ImageRawDataUpdateResult
- `success` - 成功
- `imageException` - 画像異常
- `imageSizeInvalid` - サイズ不正
- `imageToGray4Failed` - グレースケール変換失敗
- `sendFailed` - 送信失敗
