// Server kecil: nyimpen API key di sisi server, browser gak pernah lihat key-nya.
import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const {
  PORT = 3000,
  APP_PASSWORD = "",
  ANTHROPIC_API_KEY = "",
  ANTHROPIC_MODEL = "claude-sonnet-5-5",
  AZURE_SPEECH_KEY = "",
  AZURE_SPEECH_REGION = "japaneast",
} = process.env;

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "200kb" }));

// Password sederhana (HTTP Basic). Username bebas, password = APP_PASSWORD.
// Tanpa ini siapa pun yang tahu URL-nya bisa makai kuota/biaya API kamu.
app.use((req, res, next) => {
  if (!APP_PASSWORD) return next();
  const h = req.headers.authorization || "";
  const given = Buffer.from(h.replace(/^Basic /, ""), "base64").toString().split(":").slice(1).join(":");
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(APP_PASSWORD).digest();
  if (crypto.timingSafeEqual(a, b)) return next();
  res.set("WWW-Authenticate", 'Basic realm="Kaiwa Dojo"').status(401).send("Perlu password");
});

// Batas kasar biar gak jebol kalau ada yang nyasar: 60 request per menit per IP.
const hits = new Map();
app.use("/api", (req, res, next) => {
  const k = req.ip, now = Date.now();
  const arr = (hits.get(k) || []).filter(t => now - t < 60000);
  arr.push(now); hits.set(k, arr);
  if (arr.length > 60) return res.status(429).json({ code: "rate_limited" });
  next();
});

app.get("/api/health", (_req, res) =>
  res.json({ ok: true, ai: !!ANTHROPIC_API_KEY, tts: !!AZURE_SPEECH_KEY, region: AZURE_SPEECH_REGION }));

app.post("/api/chat", async (req, res) => {
  if (!ANTHROPIC_API_KEY) return res.status(503).json({ code: "unavailable", message: "ANTHROPIC_API_KEY belum diisi" });
  const prompt = String(req.body?.prompt || "").slice(0, 60000);
  if (!prompt) return res.status(400).json({ code: "bad_request" });
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: ANTHROPIC_MODEL, max_tokens: 4096, messages: [{ role: "user", content: prompt }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error("anthropic", r.status, JSON.stringify(j).slice(0, 300));
      return res.status(r.status === 429 ? 429 : 502).json({ code: r.status === 429 ? "rate_limited" : "unavailable", message: j?.error?.message });
    }
    const text = (j.content || []).filter(c => c.type === "text").map(c => c.text).join("");
    res.json({ text });
  } catch (e) {
    console.error("chat error", e);
    res.status(502).json({ code: "unavailable" });
  }
});

// Suara cewek Jepang. "nanami" = Neural biasa (masuk jatah gratis Azure), "nanamihd" = Dragon HD (berbayar).
const VOICES = {
  nanami: "ja-JP-NanamiNeural",
  nanamihd: "ja-JP-Nanami:DragonHDLatestNeural",
  aoi: "ja-JP-AoiNeural",
  mayu: "ja-JP-MayuNeural",
  shiori: "ja-JP-ShioriNeural",
};
const esc = s => s.replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]));
const ttsCache = new Map();

app.post("/api/tts", async (req, res) => {
  if (!AZURE_SPEECH_KEY) return res.status(503).json({ code: "unavailable", message: "AZURE_SPEECH_KEY belum diisi" });
  const text = String(req.body?.text || "").slice(0, 1500).trim();
  if (!text) return res.status(400).json({ code: "bad_request" });
  const voice = VOICES[req.body?.voice] || VOICES.nanami;
  const rate = Math.min(1.5, Math.max(0.5, Number(req.body?.rate) || 1));
  const key = crypto.createHash("sha1").update([voice, rate, text].join("|")).digest("hex");
  const send = buf => res.set({ "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" }).send(buf);
  if (ttsCache.has(key)) return send(ttsCache.get(key));
  const ssml = `<speak version="1.0" xml:lang="ja-JP" xmlns="http://www.w3.org/2001/10/synthesis"><voice name="${voice}"><prosody rate="${rate}">${esc(text)}</prosody></voice></speak>`;
  try {
    const r = await fetch(`https://${AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": AZURE_SPEECH_KEY,
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3",
        "User-Agent": "kaiwa-dojo",
      },
      body: ssml,
    });
    if (!r.ok) {
      console.error("azure", r.status, (await r.text()).slice(0, 300));
      return res.status(502).json({ code: "unavailable", status: r.status });
    }
    const buf = Buffer.from(await r.arrayBuffer());
    ttsCache.set(key, buf);
    if (ttsCache.size > 300) ttsCache.delete(ttsCache.keys().next().value);
    send(buf);
  } catch (e) {
    console.error("tts error", e);
    res.status(502).json({ code: "unavailable" });
  }
});

app.use(express.static(path.join(__dirname, "public")));
app.listen(PORT, () => console.log(`Kaiwa Dojo jalan di http://localhost:${PORT}  (AI: ${!!ANTHROPIC_API_KEY}, suara: ${!!AZURE_SPEECH_KEY}, password: ${!!APP_PASSWORD})`));
