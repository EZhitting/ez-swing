const DB = "ez-swing-library";

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("athletes", { keyPath: "id" });
      db.createObjectStore("clips", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function store(db, name, mode) {
  return db.transaction(name, mode).objectStore(name);
}

function all(db, name) {
  return new Promise((resolve, reject) => {
    const request = store(db, name, "readonly").getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

export async function athletes() {
  const db = await openDb();
  const rows = await all(db, "athletes");
  db.close();
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

export async function clipsFor(athleteId) {
  const db = await openDb();
  const rows = await all(db, "clips");
  db.close();
  return rows.filter((row) => row.athleteId === athleteId).sort((a, b) => b.created - a.created);
}

export async function saveAthlete(athlete) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const request = store(db, "athletes", "readwrite").put(athlete);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  db.close();
  return athlete;
}

export async function deleteAthlete(athleteId) {
  const db = await openDb();
  const clips = await all(db, "clips");
  await new Promise((resolve, reject) => {
    const tx = db.transaction(["athletes", "clips"], "readwrite");
    tx.objectStore("athletes").delete(athleteId);
    clips.filter((clip) => clip.athleteId === athleteId).forEach((clip) => tx.objectStore("clips").delete(clip.id));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function deleteClip(clipId) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const request = store(db, "clips", "readwrite").delete(clipId);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  db.close();
}

export async function saveClip(clip) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const request = store(db, "clips", "readwrite").put(clip);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  db.close();
  return clip;
}

export function newId() {
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 8)}`;
}
