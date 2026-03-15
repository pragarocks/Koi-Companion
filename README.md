# 🐟 Koi Companion

> A living Koi fish that swims across your Windows desktop — powered by a real AI brain, real time, and real consequences.

---

## What is this?

Koi Companion is a **virtual pet fish** that lives on your desktop as a transparent overlay. She swims across your screen, reacts to care (or neglect), and has a personality that evolves over time. Unlike old virtual pets, this one:

- Uses **real system time** — she knows exactly how long since you last fed her
- Has a **rule-based AI brain** that drives her mood, behavior, and speech
- Can actually **die** from neglect (and be reborn as a new fish)
- **Boots on Windows startup** automatically
- Floats over all your windows and apps
- Never interrupts your work — just drifts peacefully in the background

---

## Requirements

- **Windows 10 or 11** (64-bit)
- **Node.js 18+** — Download from https://nodejs.org (choose LTS)
- That's it!

---

## Setup (First Time)

1. **Unzip** this folder anywhere you like (e.g. `C:\KoiCompanion\`)
2. **Double-click `START.bat`** (first time)
3. Wait ~1 minute for npm to install dependencies
4. The fish will appear on your desktop!

Next time, just run **`LAUNCH.bat`** to start quickly, or `START.bat` if you need to update dependencies.

---

## How to Use

### Basic Controls
| Action | How |
|---|---|
| **See vitals** | Hover your mouse over the fish |
| **Open settings** | Click the fish, or double-click the tray icon |
| **Feed** | Tray icon → 🍚 Feed Now, or open Settings |
| **Change water** | Tray icon → 💧 Change Water |
| **Hide / Show** | Tray icon → 👁️ Show/Hide Fish |
| **Quit** | Tray icon → ❌ Quit |

### The Tray Icon
Look for the fish icon in your **system tray** (bottom-right corner of taskbar). Right-click it for quick actions.

---

## Fish Life System

### Hunger
- Decreases over ~24 hours
- Feed her once a day to keep her happy
- Below 20%: she swims erratically and loses health

### Water Quality
- Degrades over ~5 days
- Change water when it drops below 30%
- Dirty water causes illness and health loss

### Health
- Affected by hunger and water quality
- If health reaches 0: she dies ☠️
- Can be revived by welcoming a new Koi

### Happiness
- Drops when hungry or neglected for days
- Rises when well-fed and cared for
- Affects swim style and how she talks to you

### Age & Personality
- She grows older each day
- Personality evolves: `curious` → `playful` (if happy) → `wise` (after 30+ days)
- Frail, desperate, and other states emerge from neglect

---

## Mood & Behavior

| Mood | Swim Style | Color |
|---|---|---|
| Thriving | Elegant, graceful | Vivid orange |
| Joyful | Acrobatic, fast | Bright |
| Content | Relaxed, flowing | Normal |
| Pensive | Drifting slowly | Muted |
| Sad | Lethargic | Dim |
| Starving | Frantic | Desaturated |
| Sick | Sluggish | Murky green |
| Dead | Floating upside-down | Grey |

---

## Fish Patterns (Koi Varieties)

Rename and re-skin your Koi in Settings:

| Pattern | Description |
|---|---|
| **Classic** | Orange with white patches — traditional Koi |
| **Kohaku** | White with red markings |
| **Showa** | Black with red and white |
| **Asagi** | Blue-grey with red accents |
| **Yamabuki** | Golden yellow |

---

## Data & Privacy

All fish data is stored locally on your PC:
- **Location:** `%APPDATA%\koi-companion\koi-data\`
- No internet connection required
- No data ever leaves your machine

---

## Troubleshooting

**Fish doesn't appear?**
- Make sure you ran `npm install` first (START.bat does this automatically)
- Check the tray icon isn't hidden — click the `^` arrow in the taskbar

**Fish is always on top of everything?**
- This is by design! Use `Show/Hide` from the tray to temporarily hide her

**npm install fails?**
- Check your internet connection
- Try running `START.bat` as Administrator

**She died :(**
- Open Settings → click "🌸 Welcome a new Koi"
- The new fish starts fresh with full health

---

## Building a Standalone .exe

If you want a proper installer:
```
npm install
npm run build
```
The installer will be in the `dist/` folder.

---

## File Structure

```
koi-companion/
├── START.bat              ← First-time setup & start
├── LAUNCH.bat             ← Quick start (npx electron .)
├── package.json
└── src/
    ├── main/
    │   ├── main.js        ← Electron main process, fish vitals engine
    │   └── preload.js     ← Secure IPC bridge
    ├── renderer/
    │   ├── index.html     ← 3D fish overlay (Three.js)
    │   └── settings.html  ← Care & settings panel
    └── assets/            ← Icons (optional)
```

---

*Made with care. Treat her well.* 🌸
