# MediaPipe local face-position dependency

- Runtime: `@mediapipe/tasks-vision` **0.10.32**, from the npm distribution. `vision_bundle.cjs` is included as `vision.js`; SIMD and non-SIMD WASM loader/binaries are included unchanged.
- Model: BlazeFace short-range, float16, pinned bucket version **1**.
- Model URL: https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite
- Model SHA-256: `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f`.
- License: Apache 2.0; see `LICENSE` in this directory.
- API reference: https://developers.google.com/edge/mediapipe/solutions/vision/face_detector?tab=Web
- Model card and documented limitations: https://huggingface.co/litert-community/MediaPipe-FaceDetector-BlazeFace-Short-Range

The worker uses the model only to locate faces for cropping and suggest group-photo candidates. It does not recognize identities. Small, distant, occluded and turned-away faces may be missed; a user can keep a photo whole or choose a representative manually. The full-range model failed with a tensor shape mismatch (2304 vs. 896) in this runtime. The short-range model matches the package’s official example. See `web/QA-2026-12-11.md` for browser validation. This model is best suited to close, front-facing faces; distant group faces may be missed.
