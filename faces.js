import { FaceDetector, FaceLandmarker, FilesetResolver } from "./vendor/vision_bundle.js";

const POINTS = [1, 10, 152, 33, 263, 61, 291, 234, 454, 13, 14, 78, 308];
let detector = null;
let landmarker = null;

async function models() {
  if (detector && landmarker) return;
  const files = await FilesetResolver.forVisionTasks(new URL("./vendor", import.meta.url).href);
  detector = await FaceDetector.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: new URL("./vendor/blaze_face_short_range.tflite", import.meta.url).href,
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    minDetectionConfidence: 0.35,
  });
  landmarker = await FaceLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: new URL("./vendor/face_landmarker.task", import.meta.url).href,
      delegate: "CPU",
    },
    runningMode: "IMAGE",
    numFaces: 1,
    minFaceDetectionConfidence: 0.3,
  });
}

function descriptor(marks) {
  const top = marks[10];
  const chin = marks[152];
  const nose = marks[1];
  const scale = Math.hypot(chin.x - top.x, chin.y - top.y);
  if (!(scale > 0.02)) return null;
  const values = [];
  for (const index of POINTS) {
    const point = marks[index];
    if (!point) return null;
    values.push((point.x - nose.x) / scale, (point.y - nose.y) / scale);
  }
  return values;
}

function average(rows) {
  const out = new Array(rows[0].length).fill(0);
  rows.forEach((row) => row.forEach((value, i) => { out[i] += value; }));
  return out.map((value) => value / rows.length);
}

function distance(a, b) {
  if (!a || !b || a.length !== b.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum / a.length);
}

function seek(video, time) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - time) < 0.01) {
      resolve();
      return;
    }
    const done = () => {
      video.removeEventListener("seeked", done);
      resolve();
    };
    video.addEventListener("seeked", done);
    video.currentTime = time;
  });
}

function cropFace(video, box) {
  const pad = Math.max(box.width, box.height) * 0.35;
  const left = Math.max(0, box.originX - pad);
  const top = Math.max(0, box.originY - pad);
  const size = Math.max(box.width, box.height) + pad * 2;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  canvas.getContext("2d").drawImage(video, left, top, size, size, 0, 0, 256, 256);
  return canvas;
}

export async function readFace(video) {
  await models();
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const stamps = [0.08, 0.22, 0.4, 0.62, 0.82].map((part) => Math.min(Math.max(0, duration - 0.05), duration * part));
  const found = [];
  let picture = null;
  const resume = video.currentTime || 0;
  for (const time of stamps) {
    await seek(video, time);
    const detected = detector.detect(video);
    const box = detected.detections && detected.detections[0] && detected.detections[0].boundingBox;
    if (!box) continue;
    const crop = cropFace(video, box);
    const result = landmarker.detect(crop);
    const marks = result.faceLandmarks && result.faceLandmarks[0];
    const print = marks && descriptor(marks);
    if (!print) continue;
    found.push(print);
    if (!picture) picture = crop.toDataURL("image/jpeg", 0.7);
  }
  await seek(video, resume);
  if (!found.length) return null;
  return { descriptor: average(found), thumb: picture };
}

export function bestMatch(print, athletes) {
  const ranked = athletes
    .filter((athlete) => athlete.descriptor)
    .map((athlete) => ({ athlete, distance: distance(print, athlete.descriptor) }))
    .sort((a, b) => a.distance - b.distance);
  if (!ranked.length) return null;
  const best = ranked[0];
  const next = ranked[1];
  const sure = best.distance < 0.12 && (!next || next.distance - best.distance > 0.03);
  return { athlete: best.athlete, distance: best.distance, sure };
}
