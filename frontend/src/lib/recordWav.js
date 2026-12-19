// Records a few seconds from the microphone and returns it as base64 16 kHz mono WAV
export async function recordWav(seconds = 4) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const chunks = [], recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const stopped = new Promise((r) => { recorder.onstop = r; });
  recorder.start();
  await new Promise((r) => setTimeout(r, seconds * 1000));
  recorder.stop(); await stopped;
  stream.getTracks().forEach((t) => t.stop());
  const ctx = new AudioContext();
  const audio = await ctx.decodeAudioData(await new Blob(chunks).arrayBuffer());
  ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(audio.duration * 16000), 16000);
  const src = off.createBufferSource(); src.buffer = audio; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const word = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF"); view.setUint32(4, 36 + pcm.length * 2, true); word(8, "WAVE"); word(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  word(36, "data"); view.setUint32(40, pcm.length * 2, true);
  pcm.forEach((x, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 0x7fff, true));
  const bytes = new Uint8Array(view.buffer);
  let bin = ""; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
}
