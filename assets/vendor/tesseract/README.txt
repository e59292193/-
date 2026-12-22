货单照片识别用到的本地组件（全部随仓库发布，不依赖外部 CDN）

- tesseract.min.js / worker.min.js：Tesseract.js 5.1.1（Apache-2.0）
  https://github.com/naptha/tesseract.js
- core/：tesseract.js-core 5.1.1（Apache-2.0），LSTM 识别内核（含 SIMD 与普通两个版本，浏览器自动选用）
- lang/chi_sim.traineddata.gz：tesseract-ocr/tessdata_best 简体中文模型（Apache-2.0）
  https://github.com/tesseract-ocr/tessdata_best

说明：识别完全在浏览器里进行（WebAssembly），照片不会上传到任何服务器。
