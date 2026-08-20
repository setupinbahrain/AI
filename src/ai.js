const { writeFile, mkdir } = require("node:fs/promises");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");

function aiConfigured() {
  return Boolean(process.env.OPENAI_API_KEY);
}

async function openai(path, body) {
  if (!aiConfigured()) {
    const err = new Error("Add OPENAI_API_KEY on the server to enable AI drafting.");
    err.status = 400;
    throw err;
  }
  const response = await fetch(`https://api.openai.com/v1${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error?.message || "The AI provider rejected this request.");
    err.status = 502;
    throw err;
  }
  return data;
}

async function draftCaption({ brief, category, campaign, existingCaption, brandMemory, topics }) {
  const prompt = [
    "Write one Facebook Page caption. No hashtag stuffing. No banned AI tells (delve, seamless, robust, leverage, unlock, game-changer).",
    "Do not invent fees, timelines, or legal outcomes. If a figure is unknown, omit it.",
    category ? `Category: ${category}` : "",
    campaign ? `Campaign: ${campaign}` : "",
    topics ? `Topics: ${topics}` : "",
    brandMemory ? `Brand notes: ${brandMemory}` : "",
    existingCaption ? `Revise this caption: ${existingCaption}` : "",
    `Brief: ${brief}`,
  ]
    .filter(Boolean)
    .join("\n");

  const data = await openai("/chat/completions", {
    model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
    temperature: 0.7,
    messages: [
      { role: "system", content: "You draft restrained, specific social captions for a company-formation consultancy." },
      { role: "user", content: prompt },
    ],
  });
  const caption = data.choices?.[0]?.message?.content?.trim();
  if (!caption) {
    const err = new Error("The AI draft came back empty.");
    err.status = 502;
    throw err;
  }
  return caption;
}

async function generateImage(prompt) {
  const data = await openai("/images/generations", {
    model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-1",
    prompt: `${prompt}. Square social post, 1024px, no watermark, no unreadable text.`,
    size: "1024x1024",
  });
  const b64 = data.data?.[0]?.b64_json;
  const url = data.data?.[0]?.url;
  await mkdir(join(process.cwd(), "public", "uploads"), { recursive: true });
  const name = `${randomUUID()}.png`;
  const file = join(process.cwd(), "public", "uploads", name);
  if (b64) {
    await writeFile(file, Buffer.from(b64, "base64"));
  } else if (url) {
    const img = await fetch(url);
    await writeFile(file, Buffer.from(await img.arrayBuffer()));
  } else {
    return "";
  }
  return `/uploads/${name}`;
}

async function fetchHeadlines(topics) {
  const q = encodeURIComponent(topics || "Bahrain business");
  try {
    const res = await fetch(`https://hn.algolia.com/api/v1/search?query=${q}&tags=story&hitsPerPage=5`);
    const data = await res.json();
    return (data.hits || []).map((h) => h.title).filter(Boolean).slice(0, 5);
  } catch {
    return [];
  }
}

module.exports = { aiConfigured, draftCaption, generateImage, fetchHeadlines };
