import { rangeLines } from "./swing-math.js";

const POINTS = { "in range": 2, close: 1, off: 0 };

export function dayKey(stamp) {
  const date = new Date(stamp);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function labelDay(key) {
  const [year, month, day] = key.split("-").map(Number);
  return `${month}/${day}`;
}

export function scoreSwing(metrics) {
  const rows = [];
  let score = 0;
  let counted = 0;
  for (const line of rangeLines(metrics || {})) {
    const match = String(line).match(/^(.+?) — (in range|close|off|no number)\.?\s*(.*)$/i);
    if (!match || match[2].toLowerCase() === "no number") continue;
    const mark = match[2].toLowerCase();
    score += POINTS[mark] || 0;
    counted += 1;
    rows.push({ name: match[1], mark, detail: match[3] });
  }
  return { score, counted, rows };
}

export function bestOnDay(clips, key) {
  const same = clips.filter((clip) => clip.metrics && dayKey(clip.created) === key);
  if (!same.length) return null;
  return same
    .map((clip) => ({ clip, result: scoreSwing(clip.metrics) }))
    .sort((a, b) => b.result.score - a.result.score || b.clip.created - a.clip.created)[0];
}

function finite(value) {
  return Number.isFinite(value) ? value : null;
}

function inches(value) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)} in`;
}

function moveGap(label, mineName, mineMove, refName, refMove) {
  if (mineMove == null || refMove == null) {
    return `${label}: inches need a height on both swings.`;
  }
  const gap = mineMove - refMove;
  if (Math.abs(gap) < 0.2) {
    return `${label}: ${mineName} moved ${mineMove.toFixed(1)} in. ${refName} moved ${refMove.toFixed(1)} in. Those moves are about the same.`;
  }
  if (gap > 0) {
    return `${label}: ${mineName} moved ${mineMove.toFixed(1)} in. ${refName} moved ${refMove.toFixed(1)} in. ${mineName} moved ${gap.toFixed(1)} in more.`;
  }
  return `${label}: ${mineName} moved ${mineMove.toFixed(1)} in. ${refName} moved ${refMove.toFixed(1)} in. ${refName} moved ${Math.abs(gap).toFixed(1)} in more.`;
}

function signedGap(label, mineName, mineValue, refName, refValue, unit) {
  if (mineValue == null || refValue == null) return `${label}: no number on one of the swings.`;
  const gap = mineValue - refValue;
  const show = (value) => (unit === "in" ? inches(value) : unit === "deg" ? `${Math.round(value)}°` : `${value.toFixed(2)} s`);
  if (Math.abs(gap) < (unit === "s" ? 0.01 : 0.2)) {
    return `${label}: ${mineName} ${show(mineValue)}. ${refName} ${show(refValue)}. About the same.`;
  }
  const more = gap > 0 ? mineName : refName;
  const amount = unit === "in" ? `${Math.abs(gap).toFixed(1)} in` : unit === "deg" ? `${Math.round(Math.abs(gap))}°` : `${Math.abs(gap).toFixed(2)} s`;
  return `${label}: ${mineName} ${show(mineValue)}. ${refName} ${show(refValue)}. ${more} is ${amount} higher.`;
}

export function referenceCompare(mineName, mine, refName, ref) {
  const mineHead = finite(mine?.table?.head?.net);
  const refHead = finite(ref?.table?.head?.net);
  const lines = [
    moveGap("Head", mineName, mineHead == null ? null : Math.abs(mineHead), refName, refHead == null ? null : Math.abs(refHead)),
    signedGap("Load", mineName, finite(mine?.table?.belt?.load), refName, finite(ref?.table?.belt?.load), "in"),
    signedGap("Stride length", mineName, finite(mine?.stride_length), refName, finite(ref?.stride_length), "in"),
    signedGap("Spine tilt", mineName, finite(mine?.spine_angle), refName, finite(ref?.spine_angle), "deg"),
    signedGap("Front leg", mineName, finite(mine?.front_leg_contact), refName, finite(ref?.front_leg_contact), "deg"),
    signedGap("Time to contact", mineName, finite(mine?.time_to_contact), refName, finite(ref?.time_to_contact), "s"),
  ];
  return lines;
}

export function verdict(leftKey, left, rightKey, right) {
  if (!left && !right) return "No saved swings on those dates.";
  if (!left) return `No saved swing on ${labelDay(leftKey)}.`;
  if (!right) return `No saved swing on ${labelDay(rightKey)}.`;
  const leftName = labelDay(leftKey);
  const rightName = labelDay(rightKey);
  if (left.result.score === right.result.score) {
    return `${leftName} and ${rightName} are even. Each scored ${left.result.score} out of ${left.result.counted * 2}.`;
  }
  const winner = left.result.score > right.result.score ? left : right;
  const loser = winner === left ? right : left;
  const winnerName = winner === left ? leftName : rightName;
  const loserName = winner === left ? rightName : leftName;
  const better = [];
  winner.result.rows.forEach((row) => {
    const other = loser.result.rows.find((item) => item.name === row.name);
    if (!other) return;
    if ((POINTS[row.mark] || 0) > (POINTS[other.mark] || 0)) better.push(row.name.toLowerCase());
  });
  const why = better.length ? ` ${winnerName} was closer on ${better.join(", ")}.` : "";
  return `${winnerName} is better. It scored ${winner.result.score}, and ${loserName} scored ${loser.result.score}.${why}`;
}
