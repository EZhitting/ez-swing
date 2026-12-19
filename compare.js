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
