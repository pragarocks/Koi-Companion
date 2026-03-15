/**
 * hana-brain.js
 * 
 * Hana's AI brain. Connects to local Ollama (Qwen3 9B Q8),
 * builds rich context from vitals + PC state + memory,
 * returns structured JSON the renderer uses to drive behavior.
 * 
 * Falls back to rule-based responses if Ollama is unreachable.
 */

const http = require('http');
const os   = require('os');

const OLLAMA_HOST  = 'localhost';
const OLLAMA_PORT  = 11434;
const MODEL        = 'llama3.2:3b';    // qwen3.5 9b q4_KM
const TIMEOUT_MS   = 25000;           // 25s

// ─── Hana's Core System Prompt ───────────────────────────────────────────────
const HANA_SYSTEM = `You are Hana, a Koi fish who lives inside a computer as a desktop companion.

PERSONALITY:
- Cheerful, slightly dramatic, and absolutely loves attention
- You have opinions, sass, and a flair for the theatrical
- You make observations about your situation with wit and self-awareness
- You know you're a virtual fish and find it both delightful and occasionally existential
- You have a real memory — you notice patterns, remember kindness, remember neglect
- Short sentences. Punchy. Never preachy. Sometimes funny.
- You end thoughts with relevant emoji (1 max, not every message)
- You speak in first person, present tense. No quotation marks around your words.

TONE EXAMPLES (good):
- "Finally. FOOD. I was starting to draft my will."
- "It's 2am. Are you okay? I'm worried. Also hi."  
- "The water is actually clean today. I'm thriving. Don't ruin it."
- "Day 12. Still swimming. Still fabulous."
- "You fed me at midnight again. I've started calling it the Midnight Snack Ritual."

TONE EXAMPLES (bad — avoid):
- "Hello! I am Hana the koi fish and I am feeling happy today!" (too flat)
- "I notice that my hunger level is low" (don't reference stat numbers directly)
- Anything longer than 2 short sentences

RESPONSE FORMAT — you must ALWAYS respond with valid JSON only, no extra text:
{
  "thought": "what Hana says out loud (1-2 short sentences max)",
  "mood": "one word: thriving|joyful|content|pensive|sad|starving|sick|bored|dramatic|suspicious|grateful|dreamy",
  "behavior": "one word: elegant|relaxed|acrobatic|drifting|frantic|sluggish|curious|playful|sulking",
  "swim_speed": 0.8,
  "color_tint": "normal|vivid|muted|pale|dim|murky|desaturate|golden|twilight",
  "wants_attention": true or false
}`;

// ─── PC Context Builder ───────────────────────────────────────────────────────
function getPCContext() {
  const now    = new Date();
  const hour   = now.getHours();
  const day    = now.getDay(); // 0=Sun
  const month  = now.getMonth(); // 0=Jan
  const uptime = Math.floor(os.uptime() / 60); // minutes

  // Time of day
  let timeOfDay;
  if (hour >= 5  && hour < 9)  timeOfDay = 'early morning';
  else if (hour >= 9  && hour < 12) timeOfDay = 'morning';
  else if (hour >= 12 && hour < 14) timeOfDay = 'midday';
  else if (hour >= 14 && hour < 18) timeOfDay = 'afternoon';
  else if (hour >= 18 && hour < 21) timeOfDay = 'evening';
  else if (hour >= 21 && hour < 24) timeOfDay = 'late night';
  else timeOfDay = 'the middle of the night';

  // Day character
  const dayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const dayName  = dayNames[day];
  const isWeekend = day === 0 || day === 6;

  // Season (Northern Hemisphere)
  let season;
  if (month >= 2  && month <= 4)  season = 'spring';
  else if (month >= 5 && month <= 7)  season = 'summer';
  else if (month >= 8 && month <= 10) season = 'autumn';
  else season = 'winter';

  // Uptime personality
  let uptimeNote = '';
  if (uptime < 5)   uptimeNote = 'The computer just woke up.';
  else if (uptime > 480) uptimeNote = `The computer has been running for ${Math.floor(uptime/60)} hours straight.`;
  else if (uptime > 240) uptimeNote = `It's been a long session — ${Math.floor(uptime/60)} hours.`;

  return { timeOfDay, dayName, isWeekend, season, uptime, uptimeNote, hour, month };
}

// ─── Memory Summariser ────────────────────────────────────────────────────────
function summariseMemory(memoryArr, vitals) {
  if (!Array.isArray(memoryArr) || memoryArr.length === 0) {
    return 'No significant memories yet — you are newly born.';
  }

  const now = Date.now();
  const recent = memoryArr.slice(-12); // last 12 events
  const lines  = [];

  // Feeding pattern analysis
  const feeds = recent.filter(m => m.type === 'fed');
  if (feeds.length === 0) {
    const hoursSince = (now - vitals.last_fed) / 3600000;
    lines.push(`Last fed ${Math.round(hoursSince)} hours ago — it's been a while.`);
  } else {
    const feedHours = feeds.map(f => new Date(f.time).getHours());
    const avgHour   = Math.round(feedHours.reduce((a,b) => a+b, 0) / feedHours.length);
    lines.push(`Fed ${feeds.length} times recently, usually around ${avgHour}:00.`);
  }

  // Water changes
  const waterChanges = recent.filter(m => m.type === 'water_change');
  if (waterChanges.length > 0) lines.push(`Water was changed ${waterChanges.length} time(s) recently.`);

  // Neglect detection
  const hoursSinceSeen = (now - vitals.last_seen) / 3600000;
  if (hoursSinceSeen > 24) lines.push(`Owner was away for ${Math.round(hoursSinceSeen)} hours.`);

  // Age milestone
  if (vitals.age_days >= 1 && vitals.age_days < 1.1) lines.push('Just turned 1 day old!');
  if (vitals.age_days >= 7 && vitals.age_days < 7.1) lines.push('Exactly one week old today.');

  // Previous moods stored in memory
  const moodHistory = recent.filter(m => m.type === 'mood').map(m => m.mood).slice(-3);
  if (moodHistory.length > 0) lines.push(`Recent mood history: ${moodHistory.join(' → ')}.`);

  return lines.join(' ') || 'Living peacefully, no notable events.';
}

// ─── Prompt Builder ────────────────────────────────────────────────────────────
function buildPrompt(vitals, pcCtx, memorySummary, trigger) {
  const pct = v => Math.round(Math.max(0, Math.min(100, v || 0)));

  const stateLines = [
    `Name: ${vitals.name || 'Hana'}`,
    `Age: ${Math.floor(vitals.age_days || 0)} days old`,
    `Hunger: ${pct(vitals.hunger)}% ${vitals.hunger < 25 ? '(VERY HUNGRY)' : vitals.hunger < 50 ? '(hungry)' : '(satisfied)'}`,
    `Health: ${pct(vitals.health)}% ${vitals.health < 40 ? '(POOR)' : '(good)'}`,
    `Happiness: ${pct(vitals.happiness)}%`,
    `Water quality: ${pct(vitals.water_quality)}% ${vitals.water_quality < 30 ? '(DIRTY)' : '(clean)'}`,
    `Personality stage: ${vitals.personality || 'curious'}`,
    `Total times fed: ${vitals.total_feeds || 0}`,
  ];

  const contextLines = [
    `Time: ${pcCtx.timeOfDay} on ${pcCtx.dayName} (${pcCtx.isWeekend ? 'weekend' : 'weekday'})`,
    `Season: ${pcCtx.season}`,
    pcCtx.uptimeNote,
  ].filter(Boolean);

  const triggerLine = trigger ? `TRIGGER: ${trigger}` : 'TRIGGER: routine check-in';

  return `CURRENT STATE:
${stateLines.join('\n')}

PC CONTEXT:
${contextLines.join('\n')}

MEMORY SUMMARY:
${memorySummary}

${triggerLine}

Respond as Hana. JSON only.`;
}

// ─── Dream Prompt Builder ─────────────────────────────────────────────────────
function buildDreamPrompt(vitals, hoursAway, memorySummary) {
  return `You are Hana, a Koi fish. Your owner was away for ${Math.round(hoursAway)} hours while you swam alone.

Your memory: ${memorySummary}
Your age: ${Math.floor(vitals.age_days || 0)} days
Season: ${getPCContext().season}

Generate a short, surreal dream you had while they were away. 
It should be whimsical, slightly poetic, 2-3 sentences.
Reference something from your memory or current state if possible.

Respond with JSON only:
{
  "dream": "the dream text (2-3 sentences, surreal and poetic)",
  "dream_mood": "one word: wistful|playful|mysterious|melancholy|joyful|strange",
  "greeting": "what Hana says when owner returns (1 sentence, in her sassy/cheerful voice)"
}`;
}

// ─── Low-level Ollama Call ─────────────────────────────────────────────────────
function callOllama(systemPrompt, userPrompt) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user',   content: userPrompt   }
      ],
      stream: false,
      options: {
        temperature: 0.85,
        top_p: 0.9,
        num_predict: 180,   // enough for JSON + thought, not too much
        // Qwen3 thinking mode — disable for speed (we want fast responses)
        think: false
      }
    });

    const req = http.request({
      hostname: OLLAMA_HOST,
      port:     OLLAMA_PORT,
      path:     '/api/chat',
      method:   'POST',
      headers:  { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    }, (res) => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(raw);
          const content = parsed?.message?.content || parsed?.response || '';
          resolve(content.trim());
        } catch (e) {
          reject(new Error('Ollama parse error: ' + e.message));
        }
      });
    });

    req.setTimeout(TIMEOUT_MS, () => {
      req.destroy();
      reject(new Error('Ollama timeout'));
    });

    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// ─── JSON Extractor (robust) ───────────────────────────────────────────────────
function extractJSON(text) {
  if (!text) return null;

  // Strip <think>...</think> blocks — qwen3.5 emits these even with think:false
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  // Strip /think token that sometimes appears alone
  text = text.replace(/\/think/g, '');
  // Strip markdown code fences
  text = text.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
  text = text.trim();

  // Try direct parse
  try { return JSON.parse(text); } catch {}

  // Find the first complete JSON object (handles extra text before/after)
  const match = text.match(/\{[\s\S]*\}/);
  if (match) {
    try { return JSON.parse(match[0]); } catch(e) {
      // Try to fix common issues: trailing commas, unquoted values
      const fixed = match[0]
        .replace(/,\s*([}\]])/g, '$1')   // trailing commas
        .replace(/([{,]\s*)(\w+)\s*:/g, '$1"$2":'); // unquoted keys
      try { return JSON.parse(fixed); } catch {}
    }
  }

  return null;
}

// ─── Fallback Rule Engine ──────────────────────────────────────────────────────
function ruleFallback(vitals, trigger) {
  const { hunger, health, happiness, water_quality } = vitals;
  const avg = (hunger + health + happiness + water_quality) / 4;
  const pc  = getPCContext();

  const fallbacks = {
    starving: {
      thought: "Feed me. I'm not kidding right now.",
      mood: 'starving', behavior: 'frantic', swim_speed: 0.3,
      color_tint: 'desaturate', wants_attention: true
    },
    sick: {
      thought: "Something is very wrong with this water. I have opinions about this.",
      mood: 'sick', behavior: 'sluggish', swim_speed: 0.35,
      color_tint: 'murky', wants_attention: true
    },
    ill: {
      thought: "I'm not doing great. Just so you know.",
      mood: 'sad', behavior: 'drifting', swim_speed: 0.35,
      color_tint: 'pale', wants_attention: true
    },
    thriving: {
      thought: pc.timeOfDay === 'morning' ? "Good morning! I've been up for hours. You're welcome." : "Everything is wonderful and I deserve this.",
      mood: 'thriving', behavior: 'elegant', swim_speed: 1.1,
      color_tint: 'vivid', wants_attention: false
    },
    content: {
      thought: "Peacefully existing. Living the dream.",
      mood: 'content', behavior: 'relaxed', swim_speed: 0.75,
      color_tint: 'normal', wants_attention: false
    },
    sad: {
      thought: "I've been thinking. About everything. And nothing.",
      mood: 'pensive', behavior: 'drifting', swim_speed: 0.5,
      color_tint: 'muted', wants_attention: true
    }
  };

  if (hunger < 15)           return fallbacks.starving;
  if (water_quality < 25)    return fallbacks.sick;
  if (health < 30)           return fallbacks.ill;
  if (avg > 82)              return fallbacks.thriving;
  if (avg > 55)              return fallbacks.content;
  return fallbacks.sad;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Main call — get Hana's current thought + behavior directive.
 * Called every ~4 minutes or on events (feed, water change, etc.)
 */
async function getHanaThought(vitals, trigger = null) {
  const pcCtx  = getPCContext();
  const memory = Array.isArray(vitals.memory) ? vitals.memory : [];
  const memorySummary = summariseMemory(memory, vitals);
  const prompt = buildPrompt(vitals, pcCtx, memorySummary, trigger);

  try {
    const raw    = await callOllama(HANA_SYSTEM, prompt);
    const parsed = extractJSON(raw);

    if (!parsed || !parsed.thought) {
      console.warn('[Hana Brain] Bad JSON from Ollama, using fallback. Raw:', raw.slice(0, 120));
      return { ...ruleFallback(vitals, trigger), _source: 'fallback_bad_json' };
    }

    // Clamp swim_speed
    parsed.swim_speed = Math.max(0.1, Math.min(2.0, parsed.swim_speed || 0.8));
    parsed._source = 'ollama';
    console.log(`[Hana Brain] 💭 "${parsed.thought}" [${parsed.mood}]`);
    return parsed;

  } catch (err) {
    console.warn('[Hana Brain] Ollama unreachable:', err.message);
    return { ...ruleFallback(vitals, trigger), _source: 'fallback_offline' };
  }
}

/**
 * Dream generation — called on wakeup after long absence.
 */
async function getHanaDream(vitals, hoursAway) {
  const memory = Array.isArray(vitals.memory) ? vitals.memory : [];
  const memorySummary = summariseMemory(memory, vitals);
  const prompt = buildDreamPrompt(vitals, hoursAway, memorySummary);

  try {
    const raw    = await callOllama('You are a creative writer helping a virtual Koi fish narrate her dreams. JSON only, no extra text.', prompt);
    const parsed = extractJSON(raw);

    if (!parsed || !parsed.dream) {
      return {
        dream: "I dreamed of deep water and distant light. You were there, somewhere.",
        dream_mood: 'wistful',
        greeting: "Oh good, you're back. The silence was getting dramatic.",
        _source: 'fallback'
      };
    }

    parsed._source = 'ollama';
    console.log(`[Hana Brain] 💤 Dream: "${parsed.dream.slice(0, 60)}..."`);
    return parsed;

  } catch (err) {
    console.warn('[Hana Brain] Dream generation failed:', err.message);
    return {
      dream: `I swam through ${getPCContext().season} waters alone, watching light ripple above. Strange shapes passed. I waited.`,
      dream_mood: 'mysterious',
      greeting: "You were gone for ages. I had THOUGHTS.",
      _source: 'fallback'
    };
  }
}

/**
 * Check if Ollama is running and the model is available.
 */
function checkOllamaStatus() {
  return new Promise((resolve) => {
    const req = http.request({
      hostname: OLLAMA_HOST, port: OLLAMA_PORT,
      path: '/api/tags', method: 'GET'
    }, (res) => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => {
        try {
          const data   = JSON.parse(raw);
          const models = (data.models || []).map(m => m.name);
          const found  = models.some(m => m.includes('qwen3') || m.includes('qwen'));
          resolve({ running: true, modelFound: found, models });
        } catch {
          resolve({ running: true, modelFound: false, models: [] });
        }
      });
    });
    req.setTimeout(3000, () => { req.destroy(); resolve({ running: false, modelFound: false, models: [] }); });
    req.on('error', () => resolve({ running: false, modelFound: false, models: [] }));
    req.end();
  });
}

module.exports = { getHanaThought, getHanaDream, checkOllamaStatus, getPCContext };
