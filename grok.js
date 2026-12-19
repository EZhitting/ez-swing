const KEY = "ez-swing-grok-key";

export function readKey() {
  return localStorage.getItem(KEY) || "";
}

export function cleanKey(value) {
  return String(value || "")
    .trim()
    .replace(/^Bearer\s+/i, "")
    .replace(/^["']|["']$/g, "")
    .trim();
}

export function saveKey(value) {
  const key = cleanKey(value);
  if (key) localStorage.setItem(KEY, key);
  else localStorage.removeItem(KEY);
  return key;
}

export async function checkKey(key) {
  const response = await fetch("https://api.x.ai/v1/models", {
    headers: { Authorization: `Bearer ${key}` },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data.error && (data.error.message || data.error);
    throw new Error(detail || "Grok did not accept that key.");
  }
}

export async function askGrok(key, history, question) {
  key = cleanKey(key);
  const messages = [
    {
      role: "system",
      content: "You are a baseball hitting coach. Use the context the person tells you in this chat. Do not invent measurements they did not give you. Speak in plain language.",
    },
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
