/** On-phone swing math. Same event and range rules as the laptop analyzer. */

export function smooth(values, window = 5) {
  if (window < 3 || values.length < window) return values.slice();
  if (window % 2 === 0) window += 1;
  const half = Math.floor(window / 2);
  const out = new Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    let sum = 0;
    let count = 0;
    for (let k = i - half; k <= i + half; k += 1) {
      const index = Math.min(values.length - 1, Math.max(0, k));
      const value = values[index];
      if (Number.isFinite(value)) {
        sum += value;
        count += 1;
      }
    }
    out[i] = count ? sum / count : values[i];
  }
  return out;
}

function nanMinIndex(values) {
  let best = Infinity;
  let index = 0;
  values.forEach((value, i) => {
    if (Number.isFinite(value) && value < best) {
      best = value;
      index = i;
    }
  });
  return Number.isFinite(best) ? index : 0;
}

function nanMaxIndex(values) {
  let best = -Infinity;
  let index = 0;
  values.forEach((value, i) => {
    if (Number.isFinite(value) && value > best) {
      best = value;
      index = i;
    }
  });
  return Number.isFinite(best) ? index : 0;
}

function allBad(values) {
  return values.every((value) => !Number.isFinite(value));
}

function firstRun(mask, run) {
  let count = 0;
  for (let i = 0; i < mask.length; i += 1) {
    count = mask[i] ? count + 1 : 0;
    if (count >= run) return i - run + 1;
  }
  return null;
}

function speed(values) {
  return values.map((value, i) => (i === 0 ? 0 : Math.abs(value - values[i - 1])));
}

function plantFromStride(heelForward, first, heightPx) {
  const seg = heelForward.slice(first);
  if (seg.length < 3 || allBad(seg)) return Math.min(heelForward.length - 1, first + 1);
  const start = seg.find((value) => Number.isFinite(value)) ?? 0;
  let traveled = 0;
  let last = start;
  for (let i = 1; i < seg.length; i += 1) {
    if (!Number.isFinite(seg[i])) continue;
    const vel = seg[i] - last;
    last = seg[i];
    traveled = Math.max(traveled, seg[i] - start);
    if (traveled > 0.04 * heightPx && vel < 0.004 * heightPx) return first + i;
  }
  return first + nanMaxIndex(seg);
}

function heelDown(heelY, heelForward, first, heightPx) {
  const n = heelY.length;
  const y = heelY.slice(first);
  if (y.length < 4 || allBad(y)) return Math.min(n - 1, first + 1);
  const lift = nanMinIndex(y);
  const after = y.slice(lift);
  if (after.length < 2 || allBad(after)) return first + lift;
  const ground = Math.max(...after.filter((value) => Number.isFinite(value)));
  const rise = ground - y[lift];
  if (rise < 0.012 * heightPx) return plantFromStride(heelForward, first, heightPx);
  const target = y[lift] + 0.72 * rise;
  const stable = 0.012 * heightPx;
  for (let i = lift; i < y.length - 2; i += 1) {
    if (![y[i], y[i + 1], y[i + 2]].every(Number.isFinite)) continue;
    if (y[i] >= target && Math.abs(y[i + 1] - y[i]) < stable && Math.abs(y[i + 2] - y[i]) < stable * 1.4) {
      return first + i;
    }
  }
  return first + lift + nanMaxIndex(after);
}

function downswing(handForward, first, heightPx) {
  const seg = handForward.slice(first);
  if (seg.length < 4 || allBad(seg)) return first;
  const travel = 0.025 * heightPx;
  let chosen = 0;
  for (let i = 0; i < seg.length - 1; i += 1) {
    if (!Number.isFinite(seg[i])) continue;
    const future = seg.slice(i + 1, Math.min(seg.length, i + 14)).filter(Number.isFinite);
    if (!future.length || Math.max(...future) - seg[i] <= travel) continue;
    const look = seg.slice(Math.max(0, i - 6), i + 1).filter(Number.isFinite);
    if (look.length && seg[i] <= Math.min(...look) + 0.006 * heightPx) chosen = i;
  }
  return first + chosen;
}

function contactFrame(handForward, start, heightPx) {
  const n = handForward.length;
  const seg = handForward.slice(start);
  if (seg.length < 3 || allBad(seg)) return Math.min(n - 1, start + 1);
  const raw = seg.map((value, i) => (i === 0 || !Number.isFinite(value) || !Number.isFinite(seg[i - 1]) ? 0 : value - seg[i - 1]));
  const vel = smooth(raw, 5);
  let peakI = 0;
  vel.forEach((value, i) => {
    if (value > vel[peakI]) peakI = i;
  });
  const peak = vel[peakI];
  if (peak <= 0.002 * heightPx) return Math.min(n - 1, start + nanMaxIndex(seg));
  let frame = peakI;
  while (frame + 1 < vel.length && vel[frame + 1] > 0.45 * peak) frame += 1;
  return Math.min(n - 1, start + frame);
}

export function detectEvents(series, heightPx) {
  const { belt, heel, heelY, hand, handY } = series;
  const n = belt.length;
  const height = Math.max(heightPx, 1);
  const thresh = 0.0035 * height;
  const beltSpeed = speed(belt);
  const handSpeed = speed(hand);
  const heelSpeed = speed(heel);
  const moving = belt.map((value, i) => i > 1 && Number.isFinite(value) && (beltSpeed[i] > thresh || handSpeed[i] > thresh || heelSpeed[i] > thresh));
  let first = firstRun(moving, 4);
  if (first == null) first = Math.min(2, n - 1);
  const setup = Math.max(0, first - 1);
  let plant = heelDown(heelY, heel, first, height);
  plant = Math.min(n - 1, Math.max(plant, first));
  const region = belt.slice(first, plant + 1);
  const load = !region.length || allBad(region) ? first : Math.min(first + nanMinIndex(region), plant);
  let swing = downswing(hand, first, height);
  swing = Math.min(Math.max(swing, first), n > 1 ? n - 2 : 0);
  let contact = contactFrame(hand, swing, height);
  contact = Math.min(n - 1, Math.max(contact, swing));
  const window = handY.slice(swing, contact + 1);
  const slot = !window.length || allBad(window) ? swing : swing + nanMaxIndex(window);
  return { setup, first, load, heelDown: plant, downswing: swing, contact, slot };
}

function median(values) {
  const finite = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!finite.length) return null;
  return finite[Math.floor(finite.length / 2)];
}

function deltaInches(values, origin, frame, pxPerInch) {
  if (!pxPerInch || origin == null || frame >= values.length || !Number.isFinite(values[frame])) return null;
  return (values[frame] - origin) / pxPerInch;
}

export function measure(series, events, pxPerInch, fps, heightInches) {
  const start = events.first < 10 ? 0 : Math.max(0, events.first - 10);
  const table = {};
  for (const name of ["head", "belt", "foot"]) {
    const values = series[name];
    const origin = median(values.slice(start, Math.max(start + 1, events.first))) ?? values[events.setup];
    const load = deltaInches(values, origin, events.load, pxPerInch);
    const net = deltaInches(values, origin, events.heelDown, pxPerInch);
    table[name] = { load, stride: load == null || net == null ? null : net - load, net };
  }
  const seconds = (later, earlier) => (fps > 0 ? Math.max(0, later - earlier) / fps : null);
  let px = pxPerInch;
  if (!px && heightInches) {
    const spans = series.noseY.map((nose, i) => (Number.isFinite(nose) && Number.isFinite(series.heelY[i]) ? Math.abs(nose - series.heelY[i]) : null)).filter(Number.isFinite);
    const body = median(spans);
    if (body > 10) px = (body / 0.78) / heightInches;
  }
  if (px && !pxPerInch) {
    for (const name of ["head", "belt", "foot"]) {
      const values = series[name];
      const origin = median(values.slice(start, Math.max(start + 1, events.first))) ?? values[events.setup];
      const load = deltaInches(values, origin, events.load, px);
      const net = deltaInches(values, origin, events.heelDown, px);
      table[name] = { load, stride: load == null || net == null ? null : net - load, net };
    }
  }
  const leg = (frame) => jointAngle(series.hip, series.hipY, series.knee, series.kneeY, series.heelX, series.heelY, frame);
  const tilt = spine(series, events.contact);
  const armAt = (frame) => {
    const shoulder = series.shoulder[frame];
    const wrist = series.wrist[frame];
    const sy = series.shoulderY[frame];
    const wy = series.wristY[frame];
    if (![shoulder, wrist, sy, wy].every(Number.isFinite)) return null;
    return Math.hypot(wrist - shoulder, wy - sy);
  };
  let extension = null;
  const lengths = [];
  for (let i = events.downswing; i <= Math.min(series.wrist.length - 1, events.contact + 4); i += 1) lengths.push(armAt(i));
  const peak = Math.max(...lengths.filter(Number.isFinite));
  const atContact = lengths[events.contact - events.downswing];
  if (peak > 1 && Number.isFinite(atContact)) extension = atContact / peak;
  const beltAt = series.belt[events.downswing];
  const heelAt = series.foot[events.downswing];
  let behind = null;
  let gap = null;
  if (Number.isFinite(beltAt) && Number.isFinite(heelAt)) {
    const gapPx = heelAt - beltAt;
    const body = median(series.noseY.map((nose, i) => (Number.isFinite(nose) && Number.isFinite(series.heelY[i]) ? Math.abs(nose - series.heelY[i]) : null)).filter(Number.isFinite)) || 1;
    behind = gapPx > 0.03 * body;
    if (px) gap = gapPx / px;
  }
  return {
    view: "open_side",
    table,
    stride_length: table.foot.net,
    spine_angle: tilt,
    attack_angle: null,
    front_leg_plant: leg(events.heelDown),
    front_leg_contact: leg(events.contact),
    extension_ratio: extension,
    torso_behind_front_leg: behind,
    launch_gap_inches: gap,
    time_to_contact: seconds(events.contact, events.downswing),
    scale_source: pxPerInch ? "mat" : px ? "height" : "none",
    px_per_inch: px,
  };
}

function jointAngle(ax, ay, bx, by, cx, cy, frame) {
  const vals = [ax[frame], ay[frame], bx[frame], by[frame], cx[frame], cy[frame]];
  if (!vals.every(Number.isFinite)) return null;
  const ab = [ax[frame] - bx[frame], ay[frame] - by[frame]];
  const cb = [cx[frame] - bx[frame], cy[frame] - by[frame]];
  const abLen = Math.hypot(...ab);
  const cbLen = Math.hypot(...cb);
  if (abLen < 1 || cbLen < 1) return null;
  const cos = Math.max(-1, Math.min(1, (ab[0] * cb[0] + ab[1] * cb[1]) / (abLen * cbLen)));
  return Math.round((Math.acos(cos) * 180) / Math.PI);
}

function spine(series, frame) {
  const dx = series.shoulder[frame] - series.hip[frame];
  const dy = -(series.shoulderY[frame] - series.hipY[frame]);
  if (![dx, dy].every(Number.isFinite)) return null;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return null;
  return Math.round((Math.atan2(dx, dy) * 180) / Math.PI);
}

function num(value) {
  return Number.isFinite(value) ? value : null;
}

function markWindow(value, low, high, closeLow, closeHigh) {
  if (value >= low && value <= high) return "in range";
  if (value >= closeLow && value <= closeHigh) return "close";
  return "off";
}

function line(name, mark, measured, target) {
  if (!mark) return `${name} — no number. ${target}`;
  return `${name} — ${mark}. ${measured} ${target}`;
}

function signed(value, digits) {
  const text = value.toFixed(digits);
  return value > 0 ? `+${text}` : text;
}

export function rangeLines(metrics) {
  if (metrics.view !== "open_side") {
    return ["The good-number check is for an open-side clip. Behind the plate does not show stride length, load toward the pitcher, or attack angle."];
  }
  const belt = metrics.table.belt || {};
  const head = metrics.table.head || {};
  const lines = ["How close this swing is to a usual good number. Positive inches are toward the pitcher."];
  const load = num(belt.load);
  let loadMark = null;
  if (load != null) loadMark = load > -0.5 || load < -5 ? "off" : markWindow(load, -4, -1, -5, -0.5);
  lines.push(line("Load", loadMark, load == null ? "—" : `${signed(load, 1)} in.`, "A good load is −1 to −4 in. Around −2 is solid. 0 means no gather. Past −5 is usually drifting."));
  const step = num(metrics.stride_length);
  lines.push(line("Stride length", step == null ? null : markWindow(step, 6, 14, 4, 16), step == null ? "—" : `${signed(step, 1)} in.`, "A good step of the front foot is 6 to 14 in toward the pitcher."));
  const headNet = num(head.net);
  lines.push(line("Head", headNet == null ? null : markWindow(headNet, -1, 1, -2, 2), headNet == null ? "—" : `${signed(headNet, 1)} in.`, "A good head stays stacked, about −1 to +1 in."));
  const beltStride = num(belt.stride);
  lines.push(line("Belt after the load", beltStride == null ? null : markWindow(beltStride, 1, 4, 0.4, 5), beltStride == null ? "—" : `${signed(beltStride, 1)} in.`, "A good move into foot plant is +1 to +4 in. 0 means the belt never came forward."));
  const beltNet = num(belt.net);
  lines.push(line("Belt at foot plant", beltNet == null ? null : markWindow(beltNet, 0, 3, -1, 5), beltNet == null ? "—" : `${signed(beltNet, 1)} in.`, "A good net is 0 to +3 in. Past +5 is a lunge."));
  const tilt = num(metrics.spine_angle);
  lines.push(line("Spine tilt", tilt == null ? null : markWindow(tilt, 10, 30, 8, 35), tilt == null ? "—" : `${Math.round(tilt)}°.`, "A good tilt is 10° to 30° toward the pitcher."));
  const braced = num(metrics.front_leg_contact);
  const planted = num(metrics.front_leg_plant);
  let legMark = null;
  if (braced != null) {
    if (braced >= 160 && braced <= 175) legMark = "in range";
    else if (planted != null && braced + 6 < planted) legMark = "off";
    else if ((braced >= 155 && braced < 160) || (braced > 175 && braced <= 180) || (planted != null && braced >= planted + 8)) legMark = "close";
    else legMark = "off";
  }
  lines.push(line("Front leg", legMark, braced == null ? "—" : `${Math.round(braced)}° at contact.`, "A good front leg finishes about 160° to 175°, or at least straighter than at foot plant."));
  lines.push(line("Attack angle", null, "—", "The phone camera does not trace the barrel yet. A good barrel is up, about +5° to +20°."));
  const ttc = num(metrics.time_to_contact);
  let ttcNote = "A good time to contact is 0.14 to 0.18 s. 0.16 s is the middle.";
  if (ttc != null && ttc < 0.12) ttcNote += " Under 0.12 s is usually the frame rate, not a faster swing.";
  if (ttc != null && ttc > 0.22) ttcNote += " Over 0.22 s is long.";
  lines.push(line("Time to contact", ttc == null ? null : markWindow(ttc, 0.14, 0.18, 0.12, 0.22), ttc == null ? "—" : `${ttc.toFixed(2)} s.`, ttcNote));
  const extension = num(metrics.extension_ratio);
  let extMark = null;
  let extText = "—";
  if (extension != null) {
    const percent = extension * 100;
    extText = `${Math.round(percent)}%.`;
    extMark = percent >= 90 ? "in range" : percent >= 80 ? "close" : "off";
  }
  lines.push(line("Extension", extMark, extText, "A good lead arm at contact is at least 90% of its longest reach."));
  return lines;
}

export function looks(metrics) {
  const headNet = num(metrics.table.head?.net);
  const beltLoad = num(metrics.table.belt?.load);
  let stacked = null;
  if (headNet != null && beltLoad != null) {
    if (headNet <= 1 && beltLoad <= -0.5) stacked = "in range";
    else if (headNet <= 2 && beltLoad <= 0) stacked = "close";
    else stacked = "off";
  }
  const lines = ["Each one is in range, close, or off."];
  lines.push(line("Stacked and coiled", stacked, `Head ${headNet == null ? "—" : `${signed(headNet, 1)} in`}. Belt load ${beltLoad == null ? "—" : `${signed(beltLoad, 1)} in`}.`, "Stacked means the head stays back. Coiled means the belt gathers away from the pitcher."));
  const behind = metrics.torso_behind_front_leg;
  const gap = num(metrics.launch_gap_inches);
  let launch = null;
  if (behind === true) launch = "in range";
  else if (behind === false) launch = gap != null && gap >= -1 ? "close" : "off";
  lines.push(line("Torso behind the front leg", launch, gap == null ? "The belt and front foot were hard to see." : `At the start of the downswing, the belt is ${signed(gap, 1)} in behind the front foot.`, "A good swing is still behind the front leg when it launches."));
  const tilt = num(metrics.spine_angle);
  const planted = num(metrics.front_leg_plant);
  const braced = num(metrics.front_leg_contact);
  let tiltMark = null;
  if (tilt != null && braced != null) {
    const tiltOk = tilt >= 10 && tilt <= 30;
    const tiltNear = tilt >= 8 && tilt <= 35;
    const caught = braced >= 160 || (planted != null && braced >= planted + 8);
    const caughtNear = braced >= 155;
    const collapsed = planted != null && braced + 6 < planted;
    if (tiltOk && caught && !collapsed) tiltMark = "in range";
    else if (collapsed) tiltMark = "off";
    else if (tiltNear && caughtNear) tiltMark = "close";
    else tiltMark = "off";
  }
  lines.push(line("Tilt and the front leg", tiltMark, `${tilt == null ? "tilt wasn't visible" : `tilt ${Math.round(tilt)}°`}, ${braced == null ? "front leg wasn't visible" : `front leg ${Math.round(braced)}° at contact`}.`, "A good swing tilts about 10° to 30°, and the front leg firms up to catch the weight."));
  lines.push(line("Barrel turning up", null, "No barrel path from the phone camera yet.", "A good barrel is up through the ball, about +5° to +20°."));
  const extension = num(metrics.extension_ratio);
  let extMark = null;
  let extText = "The lead arm wasn't tracked.";
  if (extension != null) {
    const percent = extension * 100;
    extText = `Lead arm is ${Math.round(percent)}% of its longest reach.`;
    extMark = percent >= 90 ? "in range" : percent >= 80 ? "close" : "off";
  }
  lines.push(line("Extension through the middle", extMark, extText, "A good swing has the lead arm about 90% of the way out at contact."));
  return lines;
}
