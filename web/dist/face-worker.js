// Model and runtime are served with the app. Image pixels never leave this worker.
self.exports = {}
let detector
self.onmessage = async ({data}) => {
  const {id,bitmap}=data
  try {
    if(!detector) {
      importScripts('vendor/mediapipe/vision.js')
      const vision=await self.exports.FilesetResolver.forVisionTasks(new URL('vendor/mediapipe/wasm',self.location).href)
      detector=await self.exports.FaceDetector.createFromOptions(vision,{
        baseOptions:{modelAssetPath:new URL('vendor/mediapipe/face.tflite?v=short-range-1',self.location).href,delegate:'CPU'},
        runningMode:'IMAGE',minDetectionConfidence:.65,minSuppressionThreshold:.3
      })
    }
    const {detections}=detector.detect(bitmap)
    const faces=detections.map(({boundingBox:b})=>({
      x:b.originX/bitmap.width,y:b.originY/bitmap.height,w:b.width/bitmap.width,h:b.height/bitmap.height
    }))
    self.postMessage({id,faces})
  } catch(error) { self.postMessage({id,error:String(error.message||error)}) }
  finally { bitmap?.close() }
}
