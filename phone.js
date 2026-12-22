import { FilesetResolver, PoseLandmarker } from "./vendor/vision_bundle.js";
import { detectEvents, looks, measure, rangeLines } from "./swing-math.js";
import { answer } from "./coach.js";
import { bestMatch, readFace } from "./faces.js?v=19";
import { athletes, clipsFor, deleteAthlete, deleteClip, newId, saveAthlete, saveClip } from "./library.js?v=28";
import { bestOnDay, dayKey, labelDay, referenceCompare, verdict } from "./compare.js";
import { askGrok, checkKey, cleanKey, readKey, saveKey } from "./grok.js?v=26";

const status = document.querySelector("#status");
const results = document.querySelector("#results");
const playback = document.querySelector("#playback");
const canvas = document.querySelector("#overlay");
const stage = document.querySelector("#stage");
const recordButton = document.querySelector("#record");

let landmarker = null;
let currentUrl = null;
let drawing = null;
let lastMetrics = null;
let lastFile = null;
let pendingFace = null;
let poseStamp = 0;
let grokHistory = [];
let grokBusy = false;

function setStatus(text, isError = false) {
  status.textContent = text;
  status.classList.toggle("error", isError);
}

function card(line) {
  const safe = String(line).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const match = safe.match(/^(.+?) — (in range|close|off|no number)\.?\s*(.*)$/i);
  if (!match) return `<p class="plain">${safe}</p>`;
  const kind = match[2].toLowerCase().replace(" ", "-");
  return `<article class="score ${kind}"><header><strong>${match[1]}</strong><span class="pill">${match[2]}</span></header><p>${match[3]}</p></article>`;
}

function show(metrics) {
  results.hidden = false;
  document.querySelector("#read").innerHTML = looks(metrics).map(card).join("");
  document.querySelector("#ranges").innerHTML = rangeLines(metrics).map(card).join("");
  stage.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function model() {
  if (landmarker) return landmarker;
  setStatus("Loading the pose model…");
  const files = await FilesetResolver.forVisionTasks(new URL("./vendor", import.meta.url).href);
  const options = {
    baseOptions: {
      modelAssetPath: new URL("./vendor/pose_landmarker_lite.task", import.meta.url).href,
    },
    runningMode: "VIDEO",
    numPoses: 1,
  };
  try {
    landmarker = await PoseLandmarker.createFromOptions(files, { ...options, baseOptions: { ...options.baseOptions, delegate: "GPU" } });
  } catch {
    landmarker = await PoseLandmarker.createFromOptions(files, { ...options, baseOptions: { ...options.baseOptions, delegate: "CPU" } });
  }
  return landmarker;
}

function point(landmarks, index, width, height) {
  const mark = landmarks && landmarks[index];
  if (!mark) return [Number.NaN, Number.NaN];
  return [mark.x * width, mark.y * height];
}

function push(list, value) {
  list.push(Number.isFinite(value) ? value : Number.NaN);
}

async function framesFrom(video) {
  const pose = await model();
  const width = video.videoWidth || 720;
  const height = video.videoHeight || 1280;
  const tracks = {
    headX: [], headY: [], beltX: [], beltY: [], heelX: [], heelY: [], handX: [], handY: [],
    noseY: [], shoulderX: [], shoulderY: [], hipX: [], hipY: [], kneeX: [], kneeY: [], wristX: [], wristY: [],
    times: [],
  };
  const lead = document.querySelector("#hand").value === "L"
    ? { ear: 8, shoulder: 12, wrist: 16, hip: 24, knee: 26, heel: 30, otherHip: 23, otherShoulder: 11 }
    : { ear: 7, shoulder: 11, wrist: 15, hip: 23, knee: 25, heel: 29, otherHip: 24, otherShoulder: 12 };
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const count = Math.min(120, Math.max(16, Math.round(duration * 24)));
  video.pause();
  for (let i = 0; i < count; i += 1) {
    const time = count === 1 ? 0 : Math.min(Math.max(0, duration - 0.04), (duration - 0.04) * (i / (count - 1)));
    if (Math.abs(video.currentTime - time) > 0.01) {
      video.currentTime = time;
      await new Promise((resolve) => video.addEventListener("seeked", () => resolve(), { once: true }));
    }
    poseStamp += 1;
    const result = pose.detectForVideo(video, poseStamp);
    const marks = result.landmarks && result.landmarks[0];
    const nose = point(marks, 0, width, height);
    const ear = point(marks, lead.ear, width, height);
    const shoulder = point(marks, lead.shoulder, width, height);
    const otherShoulder = point(marks, lead.otherShoulder, width, height);
    const wrist = point(marks, lead.wrist, width, height);
    const hip = point(marks, lead.hip, width, height);
    const otherHip = point(marks, lead.otherHip, width, height);
    const knee = point(marks, lead.knee, width, height);
    const heel = point(marks, lead.heel, width, height);
    push(tracks.headX, Number.isFinite(nose[0]) ? (nose[0] * 2 + ear[0]) / 3 : ear[0]);
    push(tracks.headY, Number.isFinite(nose[1]) ? (nose[1] * 2 + ear[1]) / 3 : ear[1]);
    push(tracks.beltX, (hip[0] + otherHip[0]) / 2);
    push(tracks.beltY, (hip[1] + otherHip[1]) / 2);
    push(tracks.heelX, heel[0]);
    push(tracks.heelY, heel[1]);
    push(tracks.handX, wrist[0]);
    push(tracks.handY, wrist[1]);
    push(tracks.noseY, nose[1]);
    push(tracks.shoulderX, (shoulder[0] + otherShoulder[0]) / 2);
    push(tracks.shoulderY, (shoulder[1] + otherShoulder[1]) / 2);
    push(tracks.hipX, (hip[0] + otherHip[0]) / 2);
    push(tracks.hipY, (hip[1] + otherHip[1]) / 2);
    push(tracks.kneeX, knee[0]);
    push(tracks.kneeY, knee[1]);
    push(tracks.wristX, wrist[0]);
    push(tracks.wristY, wrist[1]);
    tracks.times.push(video.currentTime);
    if (i % 8 === 0) setStatus(`Reading the swing… ${i + 1} of ${count}`);
  }
  return tracks;
}

function signedSeries(tracks) {
  const early = tracks.heelX.slice(0, Math.max(3, Math.floor(tracks.heelX.length / 8)));
  const late = tracks.heelX.slice(-Math.max(3, Math.floor(tracks.heelX.length / 5)));
  const avg = (values) => {
    const finite = values.filter(Number.isFinite);
    return finite.length ? finite.reduce((sum, value) => sum + value, 0) / finite.length : 0;
  };
  const sign = avg(late) - avg(early) >= 0 ? 1 : -1;
  const forward = (values) => values.map((value) => (Number.isFinite(value) ? value * sign : Number.NaN));
  const spans = tracks.noseY.map((nose, i) => (Number.isFinite(nose) && Number.isFinite(tracks.heelY[i]) ? Math.abs(nose - tracks.heelY[i]) : Number.NaN)).filter(Number.isFinite);
  spans.sort((a, b) => a - b);
  const heightPx = spans.length ? spans[Math.floor(spans.length / 2)] : 1;
  return {
    heightPx,
    series: {
      head: forward(tracks.headX),
      belt: forward(tracks.beltX),
      foot: forward(tracks.heelX),
      heel: forward(tracks.heelX),
      heelY: tracks.heelY,
      hand: forward(tracks.handX),
      handY: tracks.handY,
      noseY: tracks.noseY,
      shoulder: forward(tracks.shoulderX),
      shoulderY: tracks.shoulderY,
      hip: forward(tracks.hipX),
      hipY: tracks.hipY,
      knee: forward(tracks.kneeX),
      kneeY: tracks.kneeY,
      wrist: forward(tracks.wristX),
      wristY: tracks.wristY,
      heelX: tracks.heelX,
    },
  };
}

async function analyzeClip(file) {
  recordButton.classList.add("disabled");
  const cameraInput = document.querySelector("#camera-file");
  const photosInput = document.querySelector("#file");
  cameraInput.disabled = true;
  photosInput.disabled = true;
  results.hidden = true;
  setStatus("Opening the video…");
  try {
  await readClip(file, cameraInput, photosInput);
  } catch (error) {
    setStatus(error && error.message ? error.message : "That video didn't open.", true);
    recordButton.classList.remove("disabled");
    cameraInput.disabled = false;
    photosInput.disabled = false;
  }
}

async function readClip(file, cameraInput, photosInput) {
  lastFile = file;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(file);
  stage.hidden = false;
  playback.controls = false;
  playback.src = currentUrl;
  playback.muted = true;
  playback.load();
  await new Promise((resolve) => playback.addEventListener("loadedmetadata", () => resolve(), { once: true }));
  fitCanvas();
  await model();
  playback.pause();
  if (playback.currentTime > 0.01) {
    playback.currentTime = 0;
    await new Promise((resolve) => playback.addEventListener("seeked", () => resolve(), { once: true }));
  }
  const tracks = await framesFrom(playback);
  playback.pause();
  if (tracks.beltX.length < 8) {
    setStatus("The hitter wasn't in enough of that clip.", true);
    recordButton.classList.remove("disabled");
    cameraInput.disabled = false;
    photosInput.disabled = false;
    return;
  }
  const built = signedSeries(tracks);
  const events = detectEvents(built.series, built.heightPx);
  const height = Number(document.querySelector("#height").value);
  const fps = playback.duration && tracks.beltX.length ? tracks.beltX.length / playback.duration : 30;
  const metrics = measure(built.series, events, null, fps, height || null);
  lastMetrics = metrics;
  drawing = { tracks, series: built.series, events, px: metrics.px_per_inch, fps, metrics };
  playback.controls = false;
  playback.currentTime = 0;
  fitCanvas();
  paintFrame();
  if (!height) setStatus("Numbers are on the video. Enter a height and run it again if the inches are blank.");
  else setStatus("Numbers are on the video. Tap Play to watch them.");
  show(metrics);
  document.querySelector("#answer").textContent = "";
  await offerAthlete();
  recordButton.classList.remove("disabled");
  cameraInput.disabled = false;
  photosInput.disabled = false;
}

function takeClip(input) {
  const file = input.files && input.files[0];
  if (!file) {
    setStatus("No video was selected.", true);
    return;
  }
  setTimeout(() => {
    input.value = "";
  }, 0);
  analyzeClip(file);
}

document.querySelector("#camera-file").addEventListener("change", (event) => takeClip(event.target));
document.querySelector("#file").addEventListener("change", (event) => takeClip(event.target));

function fitCanvas() {
  if (!playback.videoWidth) return;
  canvas.width = playback.videoWidth;
  canvas.height = playback.videoHeight;
  sizeFrame();
  placeOverlay();
}

function sizeFrame() {
  if (!playback.videoWidth) return;
  const ratio = playback.videoWidth / playback.videoHeight;
  if (stage.classList.contains("is-full")) {
    const view = window.visualViewport;
    const maxW = view ? view.width : window.innerWidth;
    const maxH = (view ? view.height : window.innerHeight) - 88;
    let width = maxW;
    let height = width / ratio;
    if (height > maxH) {
      height = maxH;
      width = height * ratio;
    }
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
  } else {
    frame.style.width = "";
    frame.style.height = "";
    frame.style.aspectRatio = "";
  }
}

function placeOverlay() {
  if (!playback.videoWidth) return;
  const frameRect = frame.getBoundingClientRect();
  const videoRect = playback.getBoundingClientRect();
  if (!videoRect.width || !videoRect.height) return;
  canvas.style.left = `${videoRect.left - frameRect.left}px`;
  canvas.style.top = `${videoRect.top - frameRect.top}px`;
  canvas.style.width = `${videoRect.width}px`;
  canvas.style.height = `${videoRect.height}px`;
}

function frameAt(time) {
  if (!drawing) return 0;
  const times = drawing.tracks.times;
  let index = 0;
  for (let i = 0; i < times.length; i += 1) {
    if (times[i] <= time + 0.03) index = i;
    else break;
  }
  return index;
}

function middle(values) {
  const finite = values.filter(Number.isFinite).sort((a, b) => a - b);
  return finite.length ? finite[Math.floor(finite.length / 2)] : null;
}

function originAt(values, events) {
  const start = events.first < 10 ? 0 : Math.max(0, events.first - 10);
  return middle(values.slice(start, Math.max(start + 1, events.first)));
}

function inchText(values, originValue, index, px) {
  if (!px || originValue == null || !Number.isFinite(values[index])) return "—";
  const value = (values[index] - originValue) / px;
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
}

function phaseName(index, events) {
  if (index < events.first) return "SETUP";
  if (index < events.load) return "GATHER";
  if (index < events.heelDown) return "STRIDE";
  if (index < events.downswing) return "PLANT";
  if (index < events.contact) return "SWING";
  if (index === events.contact) return "CONTACT";
  return "FINISH";
}

function tiltAt(series, index) {
  const dx = series.shoulder[index] - series.hip[index];
  const dy = -(series.shoulderY[index] - series.hipY[index]);
  if (![dx, dy].every(Number.isFinite)) return null;
  return Math.round((Math.atan2(dx, dy) * 180) / Math.PI);
}

function drawTrail(ctx, xs, ys, end, start, color) {
  ctx.beginPath();
  let moved = false;
  for (let i = Math.max(0, start); i <= end; i += 1) {
    if (!Number.isFinite(xs[i]) || !Number.isFinite(ys[i])) continue;
    if (!moved) {
      ctx.moveTo(xs[i], ys[i]);
      moved = true;
    } else ctx.lineTo(xs[i], ys[i]);
  }
  if (!moved) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, canvas.width / 420);
  ctx.lineJoin = "round";
  ctx.stroke();
}

function drawDot(ctx, x, y, color) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const radius = Math.max(6, canvas.width / 160);
  ctx.beginPath();
  ctx.fillStyle = "#0c0c0c";
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.arc(x, y, Math.max(3, radius - 3), 0, Math.PI * 2);
  ctx.fill();
}

function grade(value, low, high, digits, unit) {
  if (!Number.isFinite(value)) return null;
  if (value >= low && value <= high) return { ok: true, text: "✓" };
  const under = value < low;
  const gap = under ? low - value : value - high;
  return { ok: false, text: `${gap.toFixed(digits)}${unit} ${under ? "under" : "over"}` };
}

function row(text, gradeResult) {
  return gradeResult ? { text, mark: gradeResult.text, ok: gradeResult.ok } : { text };
}

function drawBox(ctx, lines) {
  const scale = Math.max(1, canvas.width / 1000);
  ctx.font = `700 ${18 * scale}px sans-serif`;
  ctx.textBaseline = "alphabetic";
  let maxW = 0;
  lines.forEach((line) => {
    const text = typeof line === "string" ? line : line.text;
    const extra = line && line.mark ? `  ${line.mark}` : "";
    maxW = Math.max(maxW, ctx.measureText(text + extra).width);
  });
  const margin = 10 * scale;
  const lineH = 24 * scale;
  const boxW = maxW + margin * 2;
  const boxH = margin * 2 + lines.length * lineH;
  const x0 = Math.max(margin, canvas.width - boxW - margin);
  const y0 = margin;
  ctx.fillStyle = "rgba(8, 8, 8, 0.82)";
  ctx.fillRect(x0, y0, boxW, boxH);
  ctx.strokeStyle = "#3d8bfd";
  ctx.lineWidth = Math.max(2, 2 * scale);
  ctx.strokeRect(x0, y0, boxW, boxH);
  lines.forEach((line, i) => {
    const text = typeof line === "string" ? line : line.text;
    const y = y0 + margin + (i + 0.8) * lineH;
    ctx.fillStyle = i === 0 || i === lines.length - 1 ? "#3d8bfd" : "#f4f4f4";
    ctx.fillText(text, x0 + margin, y);
    if (line && line.mark) {
      ctx.fillStyle = line.ok ? "#3ddc84" : "#c5ccd6";
      ctx.fillText(`  ${line.mark}`, x0 + margin + ctx.measureText(text).width, y);
    }
  });
}

function clearOverlay() {
  if (!canvas.width || !canvas.height) return;
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
}

function paintFrame() {
  if (!drawing || !canvas.width) return;
  placeOverlay();
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const index = frameAt(playback.currentTime || 0);
  const { tracks, series, events, px, fps, metrics } = drawing;
  drawTrail(ctx, tracks.headX, tracks.headY, index, events.first, "#3d8bfd");
  drawTrail(ctx, tracks.beltX, tracks.beltY, index, events.first, "#f5f5f5");
  drawTrail(ctx, tracks.heelX, tracks.heelY, index, events.first, "#3d8bfd");
  drawDot(ctx, tracks.headX[index], tracks.headY[index], "#3d8bfd");
  drawDot(ctx, tracks.beltX[index], tracks.beltY[index], "#f5f5f5");
  drawDot(ctx, tracks.heelX[index], tracks.heelY[index], "#3d8bfd");
  const headOrigin = originAt(series.head, events);
  const beltOrigin = originAt(series.belt, events);
  const footOrigin = originAt(series.foot, events);
  const headNow = px && headOrigin != null && Number.isFinite(series.head[index]) ? (series.head[index] - headOrigin) / px : null;
  const lines = [
    "EZ SWING",
    row(`HEAD  ${inchText(series.head, headOrigin, index, px)}`, grade(headNow, -1, 1, 1, "")),
    `BELT  ${inchText(series.belt, beltOrigin, index, px)}`,
    `FOOT  ${inchText(series.foot, footOrigin, index, px)}`,
  ];
  if (index >= events.first) {
    const stepAt = Math.min(index, events.heelDown);
    lines.push(`STEP  ${inchText(series.foot, footOrigin, stepAt, px)}`);
    const tilt = tiltAt(series, index);
    lines.push(row(`TILT  ${tilt == null ? "—" : `${tilt > 0 ? "+" : ""}${tilt}`}`, grade(tilt, 10, 30, 0, "°")));
  }
  const clock = (later, earlier) => (fps > 0 ? Math.max(0, later - earlier) / fps : 0);
  if (index < events.downswing) lines.push(`MOVE  ${clock(index, events.first).toFixed(2)}s`);
  else if (index <= events.contact) lines.push(`SWING  ${clock(index, events.downswing).toFixed(2)}s`);
  else lines.push(`TO CONTACT  ${clock(events.contact, events.downswing).toFixed(2)}s`);
  const load = metrics && metrics.table && metrics.table.belt ? metrics.table.belt.load : null;
  const stride = metrics ? metrics.stride_length : null;
  const ttc = metrics ? metrics.time_to_contact : null;
  if (Number.isFinite(load)) lines.push(row(`LOAD  ${load > 0 ? "+" : ""}${load.toFixed(1)}`, grade(load, -4, -1, 1, "")));
  if (Number.isFinite(stride)) lines.push(row(`STRIDE  ${stride > 0 ? "+" : ""}${stride.toFixed(1)}`, grade(stride, 6, 14, 1, "")));
  if (Number.isFinite(ttc)) lines.push(row(`TTC  ${ttc.toFixed(2)}s`, grade(ttc, 0.14, 0.18, 2, "s")));
  lines.push(phaseName(index, events));
  drawBox(ctx, lines);
}

function loop() {
  paintFrame();
  requestAnimationFrame(loop);
}
loop();

const slowButton = document.querySelector("#slow");
let slow = false;

function playAt(rate, fromStart) {
  slow = rate < 1;
  slowButton.textContent = slow ? "Normal speed" : "Slow motion";
  if (fromStart) playback.currentTime = 0;
  playback.play().then(() => {
    playback.playbackRate = rate;
  }).catch(() => {});
}

document.querySelector("#play").addEventListener("click", () => {
  if (playback.paused) playAt(slow ? 0.25 : 1, false);
  else playback.pause();
});

document.querySelector("#replay").addEventListener("click", () => {
  playAt(slow ? 0.25 : 1, true);
});

slowButton.addEventListener("click", () => {
  playAt(slow ? 1 : 0.25, true);
});

const fullButton = document.querySelector("#full");
const frame = document.querySelector(".frame");

function fitFull() {
  if (!playback.videoWidth) return;
  sizeFrame();
  placeOverlay();
}

function exitFull() {
  stage.classList.remove("is-full");
  frame.style.width = "";
  frame.style.height = "";
  fullButton.textContent = "Full screen";
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

async function enterFull() {
  stage.classList.add("is-full");
  fullButton.textContent = "Exit";
  fitFull();
  const request = stage.requestFullscreen || stage.webkitRequestFullscreen;
  if (request) {
    try { await request.call(stage); } catch { /* The page still fills the screen. */ }
  }
}

fullButton.addEventListener("click", () => {
  if (stage.classList.contains("is-full")) exitFull();
  else enterFull();
});

document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && stage.classList.contains("is-full")) exitFull();
});
window.addEventListener("resize", fitFull);
if (window.visualViewport) window.visualViewport.addEventListener("resize", fitFull);

document.querySelector("#ask").addEventListener("submit", (event) => {
  event.preventDefault();
  const question = document.querySelector("#question").value.trim() || "What can I do to fix those things?";
  document.querySelector("#answer").textContent = answer(lastMetrics, question);
});

async function offerAthlete() {
  const box = document.querySelector("#athlete-box");
  const note = document.querySelector("#athlete-note");
  const nameInput = document.querySelector("#athlete-name");
  box.hidden = false;
  nameInput.value = "";
  pendingFace = null;
  note.textContent = "Looking for the athlete…";
  try {
    pendingFace = await readFace(playback);
  } catch {
    pendingFace = null;
  }
  paintFrame();
  const saved = (await athletes()).filter((row) => row.kind !== "reference");
  if (pendingFace) {
    const match = bestMatch(pendingFace.descriptor, saved);
    if (match && match.sure) {
      nameInput.value = match.athlete.name;
      note.textContent = `This looks like ${match.athlete.name}. Check the name, then save the video to that folder.`;
      return;
    }
    if (match) {
      nameInput.value = match.athlete.name;
      note.textContent = `This might be ${match.athlete.name}. If that is wrong, type the right name.`;
      return;
    }
    note.textContent = "I can see a face, but this athlete is new. Type the name and save the video.";
    return;
  }
  note.textContent = "The face was hard to see on this clip. Type the athlete's name and save the video.";
}

document.querySelector("#save-athlete").addEventListener("click", async () => {
  const name = document.querySelector("#athlete-name").value.trim();
  if (!name || !lastFile) {
    setStatus("Type the athlete's name before saving.", true);
    return;
  }
  const saved = await athletes();
  let athlete = saved.find((row) => row.name.toLowerCase() === name.toLowerCase());
  if (athlete && athlete.kind === "reference") {
    setStatus("That name is a reference swing. Use Save as reference swing, or type your hitter's name.", true);
    return;
  }
  if (!athlete) {
    athlete = { id: newId(), name, kind: "athlete", descriptor: pendingFace ? pendingFace.descriptor : null, thumb: pendingFace ? pendingFace.thumb : "" };
  } else if (pendingFace) {
    athlete.descriptor = pendingFace.descriptor;
    if (pendingFace.thumb) athlete.thumb = pendingFace.thumb;
  }
  await saveAthlete(athlete);
  await saveClip({
    id: newId(),
    athleteId: athlete.id,
    created: Date.now(),
    video: lastFile,
    metrics: lastMetrics,
  });
  document.querySelector("#athlete-box").hidden = true;
  setStatus(`Saved to ${athlete.name}.`);
  await renderLibrary();
});

document.querySelector("#save-reference").addEventListener("click", async () => {
  const name = document.querySelector("#athlete-name").value.trim();
  if (!name || !lastFile || !lastMetrics) {
    setStatus("Type a name for the reference swing before saving.", true);
    return;
  }
  const saved = await athletes();
  let athlete = saved.find((row) => row.name.toLowerCase() === name.toLowerCase());
  if (athlete && athlete.kind !== "reference") {
    setStatus("That name is already one of your hitters. Use a different name for the reference.", true);
    return;
  }
  if (!athlete) {
    athlete = { id: newId(), name, kind: "reference", descriptor: null, thumb: pendingFace ? pendingFace.thumb : "" };
  }
  await saveAthlete(athlete);
  await saveClip({
    id: newId(),
    athleteId: athlete.id,
    created: Date.now(),
    video: lastFile,
    metrics: lastMetrics,
  });
  document.querySelector("#athlete-box").hidden = true;
  setStatus(`Saved ${athlete.name} as a reference swing.`);
  await renderLibrary();
});

async function renderLibrary() {
  const root = document.querySelector("#folders");
  let saved = [];
  try {
    saved = await athletes();
  } catch {
    root.innerHTML = `<p class="plain">The athlete folders could not be opened on this phone.</p>`;
    return;
  }
  const players = saved.filter((row) => row.kind !== "reference");
  const references = saved.filter((row) => row.kind === "reference");
  if (!players.length) {
    root.innerHTML = `<p class="plain">No athlete folders yet. Run a swing, then save it with a name.</p>`;
    document.querySelector("#compare-athlete").innerHTML = "";
  } else {
    root.innerHTML = await folderHtml(players);
    bindFolderButtons(root, saved);
  }
  const referenceRoot = document.querySelector("#references");
  referenceRoot.innerHTML = references.length
    ? await folderHtml(references, true)
    : `<p class="plain">No reference swings yet. Run a model swing, type a name, and tap Save as reference swing.</p>`;
  bindFolderButtons(referenceRoot, saved);
  await fillCompare(players);
  await fillReference(players, references);
}

async function folderHtml(rows, canDeleteHitter = false) {
  const blocks = [];
  for (const athlete of rows) {
    const clips = await clipsFor(athlete.id);
    const clipRows = clips.map((clip) => {
      const when = new Date(clip.created).toLocaleString();
      return `<div class="clip"><span>${when}</span><button type="button" data-clip="${clip.id}">Open</button><button type="button" class="delete" data-delete="${clip.id}">Delete</button></div>`;
    }).join("");
    const picture = athlete.thumb ? `<img alt="" src="${athlete.thumb}">` : "";
    const safeName = athlete.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const remove = canDeleteHitter ? `<button type="button" class="delete" data-delete-hitter="${athlete.id}">Delete hitter</button>` : "";
    blocks.push(`<article class="folder"><header>${picture}<strong>${safeName}</strong>${remove}</header>${clipRows || "<p class='plain'>No videos yet.</p>"}</article>`);
  }
  return blocks.join("");
}

function bindFolderButtons(root, saved) {
  root.querySelectorAll("button[data-clip]").forEach((button) => {
    button.addEventListener("click", () => openSaved(button.dataset.clip, saved));
  });
  root.querySelectorAll("button[data-delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!confirm("Delete this video from the folder?")) return;
      await deleteClip(button.dataset.delete);
      await renderLibrary();
    });
  });
  root.querySelectorAll("button[data-delete-hitter]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!confirm("Delete this reference hitter and every swing in the folder?")) return;
      await deleteAthlete(button.dataset.deleteHitter);
      await renderLibrary();
    });
  });
}

async function fillCompare(saved) {
  const select = document.querySelector("#compare-athlete");
  const current = select.value;
  select.innerHTML = saved.map((athlete) => `<option value="${athlete.id}">${athlete.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</option>`).join("");
  if (saved.some((athlete) => athlete.id === current)) select.value = current;
  const athleteId = select.value;
  if (!athleteId) return;
  const clips = await clipsFor(athleteId);
  const days = [...new Set(clips.map((clip) => dayKey(clip.created)))].sort();
  if (days.length) {
    document.querySelector("#compare-b").value = days[days.length - 1];
    document.querySelector("#compare-a").value = days[Math.max(0, days.length - 2)];
  }
}

async function fillReference(players, references) {
  const athleteSelect = document.querySelector("#reference-athlete");
  const mineSelect = document.querySelector("#reference-mine");
  const refSelect = document.querySelector("#reference-clip");
  const currentAthlete = athleteSelect.value;
  athleteSelect.innerHTML = players.map((athlete) => `<option value="${athlete.id}">${athlete.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</option>`).join("");
  if (players.some((athlete) => athlete.id === currentAthlete)) athleteSelect.value = currentAthlete;
  const mineClips = athleteSelect.value ? await clipsFor(athleteSelect.value) : [];
  mineSelect.innerHTML = mineClips.map((clip) => `<option value="${clip.id}">${new Date(clip.created).toLocaleString()}</option>`).join("");
  const refOptions = [];
  for (const athlete of references) {
    const clips = await clipsFor(athlete.id);
    for (const clip of clips) {
      const safe = athlete.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
      refOptions.push(`<option value="${clip.id}">${safe} · ${new Date(clip.created).toLocaleString()}</option>`);
    }
  }
  refSelect.innerHTML = refOptions.join("");
}

async function clipById(clipId) {
  const saved = await athletes();
  for (const athlete of saved) {
    const clips = await clipsFor(athlete.id);
    const clip = clips.find((row) => row.id === clipId);
    if (clip) return { athlete, clip };
  }
  return null;
}

function showSide(prefix, key, picked) {
  document.querySelector(`#compare-${prefix}-title`).textContent = picked
    ? `${labelDay(key)} · ${picked.result.score} pts`
    : labelDay(key);
  const video = document.querySelector(`#compare-${prefix}`);
  const nums = document.querySelector(`#compare-${prefix}-nums`);
  if (!picked) {
    video.removeAttribute("src");
    nums.innerHTML = "<p>No swing saved on this date.</p>";
    return;
  }
  video.src = URL.createObjectURL(picked.clip.video);
  nums.innerHTML = picked.result.rows.map((row) => `<p class="${row.mark.replace(" ", "-")}">${row.name}: ${row.mark}</p>`).join("");
}

document.querySelector("#compare-athlete").addEventListener("change", async () => {
  const saved = await athletes();
  await fillCompare(saved);
});

document.querySelector("#compare-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const athleteId = document.querySelector("#compare-athlete").value;
  const leftKey = document.querySelector("#compare-a").value;
  const rightKey = document.querySelector("#compare-b").value;
  const verdictLine = document.querySelector("#compare-verdict");
  if (!athleteId) {
    verdictLine.textContent = "Save a swing to an athlete first. Then compare two dates.";
    return;
  }
  if (!leftKey || !rightKey) {
    verdictLine.textContent = "Pick two dates.";
    return;
  }
  const clips = await clipsFor(athleteId);
  const left = bestOnDay(clips, leftKey);
  const right = bestOnDay(clips, rightKey);
  verdictLine.textContent = verdict(leftKey, left, rightKey, right);
  document.querySelector("#compare-view").hidden = false;
  showSide("left", leftKey, left);
  showSide("right", rightKey, right);
});

document.querySelector("#reference-athlete").addEventListener("change", async () => {
  const saved = await athletes();
  await fillReference(saved.filter((row) => row.kind !== "reference"), saved.filter((row) => row.kind === "reference"));
});

document.querySelector("#reference-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const lines = document.querySelector("#reference-lines");
  const mine = await clipById(document.querySelector("#reference-mine").value);
  const reference = await clipById(document.querySelector("#reference-clip").value);
  if (!mine || !reference) {
    lines.innerHTML = `<p class="plain">Save your hitter's swing and a reference swing first.</p>`;
    document.querySelector("#reference-view").hidden = true;
    return;
  }
  const rows = referenceCompare(mine.athlete.name, mine.clip.metrics, reference.athlete.name, reference.clip.metrics);
  lines.innerHTML = rows.map((row) => `<p class="plain">${escapeHtml(row)}</p>`).join("");
  document.querySelector("#reference-view").hidden = false;
  document.querySelector("#reference-left-title").textContent = mine.athlete.name;
  document.querySelector("#reference-right-title").textContent = reference.athlete.name;
  document.querySelector("#reference-left").src = URL.createObjectURL(mine.clip.video);
  document.querySelector("#reference-right").src = URL.createObjectURL(reference.clip.video);
});

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function setGrokStatus(text, isError = false) {
  const line = document.querySelector("#grok-status");
  line.textContent = text;
  line.classList.toggle("error", isError);
}

function setKeyStatus(text, isError = false) {
  const line = document.querySelector("#grok-key-status");
  line.textContent = text;
  line.classList.toggle("error", isError);
}

function addGrokLine(kind, text) {
  const log = document.querySelector("#grok-log");
  log.insertAdjacentHTML("beforeend", `<p class="${kind}">${escapeHtml(text)}</p>`);
  log.lastElementChild.scrollIntoView({ block: "nearest" });
}

document.querySelector("#grok-key-row").addEventListener("submit", async (event) => {
  event.preventDefault();
  const field = document.querySelector("#grok-key");
  const typed = cleanKey(field.value);
  const key = typed || readKey();
  if (!key) {
    setKeyStatus("Paste the API key first, then tap Save key.", true);
    return;
  }
  saveKey(key);
  field.value = "";
  setKeyStatus("Checking the key with Grok…");
  try {
    await checkKey(key);
    setKeyStatus("Grok accepted the key. You can chat now.");
  } catch (error) {
    setKeyStatus(error.message || "Grok did not accept that key.", true);
  }
});

document.querySelector("#grok-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (grokBusy) return;
  const question = document.querySelector("#grok-question").value.trim();
  if (!question) {
    setGrokStatus("Type a question for Grok.", true);
    return;
  }
  const key = readKey();
  if (!key) {
    setGrokStatus("Save a Grok API key first. It stays on this phone.", true);
    return;
  }
  grokBusy = true;
  addGrokLine("you", question);
  document.querySelector("#grok-question").value = "";
  setGrokStatus("Grok is answering…");
  try {
    const reply = await askGrok(key, grokHistory, question);
    grokHistory.push({ role: "user", content: question }, { role: "assistant", content: reply });
    addGrokLine("grok", reply);
    setGrokStatus("");
  } catch (error) {
    setGrokStatus(error.message || "Grok could not answer just now.", true);
  }
  grokBusy = false;
});

if (readKey()) setKeyStatus("A key is saved on this phone. Tap Save key to check it.");

async function openSaved(clipId, saved) {
  for (const athlete of saved) {
    const clips = await clipsFor(athlete.id);
    const clip = clips.find((row) => row.id === clipId);
    if (!clip) continue;
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    currentUrl = URL.createObjectURL(clip.video);
    lastFile = clip.video;
    lastMetrics = clip.metrics;
    stage.hidden = false;
    drawing = null;
    clearOverlay();
    playback.pause();
    playback.src = currentUrl;
    playback.load();
    await new Promise((resolve) => playback.addEventListener("loadedmetadata", () => resolve(), { once: true }));
    fitCanvas();
    clearOverlay();
    if (clip.metrics) show(clip.metrics);
    setStatus(`Opening ${athlete.name}'s swing…`);
    stage.scrollIntoView({ behavior: "smooth", block: "start" });
    try {
      await model();
      const tracks = await framesFrom(playback);
      if (tracks.beltX.length >= 8) {
        const built = signedSeries(tracks);
        const events = detectEvents(built.series, built.heightPx);
        const fps = playback.duration && tracks.beltX.length ? tracks.beltX.length / playback.duration : 30;
        drawing = {
          tracks,
          series: built.series,
          events,
          px: clip.metrics && clip.metrics.px_per_inch,
          fps,
          metrics: clip.metrics,
        };
        playback.currentTime = 0;
        fitCanvas();
        paintFrame();
      }
      setStatus(`Opened a swing from ${athlete.name}.`);
    } catch {
      drawing = null;
      clearOverlay();
      setStatus(`Opened a swing from ${athlete.name}. The lines could not be drawn on this clip.`);
    }
    return;
  }
}

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
renderLibrary();
