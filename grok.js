const KEY = "ez-swing-grok-key";

export function readKey() {
  return localStorage.getItem(KEY) || "";
}

export function saveKey(value) {
  const key = String(value || "").trim();
  if (key) localStorage.setItem(KEY, key);
  else localStorage.removeItem(KEY);
}

function linesFor(metrics, rangeLines, looks) {
  if (!metrics) return "No swing numbers are open yet.";
  return [...looks(metrics), ...rangeLines(metrics)].join("\n");
}

export function swingContext({ hand, height, metrics, rangeLines, looks, athleteName, clips, compareNote }) {
  const parts = [
    "EZ Swing Analyzer context.",
    `Hitter: ${hand === "L" ? "left-handed" : "right-handed"}.`,
    height ? `Height: ${height} in.` : "Height was not entered.",
    athleteName ? `Athlete: ${athleteName}.` : "No athlete folder is selected.",
    "Current swing:",
    linesFor(metrics, rangeLines, looks),
  ];
  if (clips && clips.length) {
    parts.push("Saved swings for this athlete:");
    for (const clip of clips.slice(0, 8)) {
      const when = new Date(clip.created).toLocaleString();
      parts.push(`${when}\n${linesFor(clip.metrics, rangeLines, looks)}`);
    }
  }
  if (compareNote) parts.push(`Date compare: ${compareNote}`);
  return parts.join("\n\n");
}

export async function askGrok(key, history, context, question) {
  const messages = [
    {
      role: "system",
      content: "You are a baseball hitting coach. Use only the swing context you are given. Do not invent measurements. Speak in plain language. Say what is good, what is off, and what the hitter can work on.",
    },
    { role: "user", content: `Context for this conversation:\n${context}` },
    ...history,
    { role: "user", content: question },
  ];
  const response = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: "grok-4.7", messages, temperature: 0.4 }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data.error && (data.error.message || data.error);
    throw new Error(detail || "Grok could not answer just now.");
  }
  const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!text) throw new Error("Grok sent back an empty answer.");
  return text;
}
