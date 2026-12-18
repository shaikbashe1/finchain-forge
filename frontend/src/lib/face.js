// In-browser face recognition (face-api, TinyFaceDetector + 128-number descriptor). Nothing is sent to a third party:
// the models are served from /models and only the 128-number template ever reaches our server.
let loading;
export function loadFace() {
  loading ||= (async () => {
    const faceapi = await import("@vladmandic/face-api");
    await Promise.all([faceapi.nets.tinyFaceDetector.loadFromUri("/models"), faceapi.nets.faceLandmark68TinyNet.loadFromUri("/models"), faceapi.nets.faceRecognitionNet.loadFromUri("/models")]);
    return faceapi;
  })().catch((e) => { loading = null; throw e; });
  return loading;
}
/** Finds exactly one face in an <video>/<img>/<canvas>; returns { descriptor:number[128], score } or null. */
export async function describeFace(faceapi, el) {
  const r = await faceapi.detectSingleFace(el, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })).withFaceLandmarks(true).withFaceDescriptor();
  return r ? { descriptor: Array.from(r.descriptor), score: r.detection.score } : null;
}
