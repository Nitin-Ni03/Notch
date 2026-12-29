# Win-Notch 2.0 — Smart Dynamic Island & Productivity Hub for Windows

A sleek, lightweight Dynamic Island / Notch for Windows laptops featuring frosted glassmorphism, **Smart Live Activities**, native **in-notch controls** (no external Windows Settings redirects), spring-physics micro-interactions, and a cute animated mascot face.

## New in Win-Notch 2.0 — Module A: Smart Live Activities

- **Modular Activity Manager** (`src/activity-manager.js`): Registration, partial updates, priority tiers (`Critical`, `High`, `Medium`, `Low`, `Ambient`), pinning, cycling, completion auto-dismissal, and smart dismiss-signature suppression.
- **Live Activity Sources** (`src/activity-watchers.js` + native bridge):
  - **Media Playback** — Reuses existing WinRT GSMTC session with album art, live status, and inline Play/Pause/Next.
  - **Downloads Watcher** — Monitors `~/Downloads` for active `.crdownload`, `.part`, `.partial`, `.opdownload`, `.download`, and `.ut!` downloads with live size, speed (`MB/s`), and completion detection.
  - **File Copy & Move Progress** — Streaming file transfers with real-time `%`, speed (`MB/s`), ETA, and Explorer reveal (from both the `Live` tab and the File Shelf!).
  - **Focus Timer / Stopwatch** — Automatically synced from the existing Timer tab with inline Pause/Resume and `+1m`.
  - **Battery Charging & Low-Battery Status** — Live charging progress and low-battery warnings (elevated automatically on plug/unplug and low battery).
  - **Background Tasks** — Register custom live countdown/progress tasks directly inside the notch (`+ Activity`).
  - **Application-Specific Activity** — Tracks the active foreground window/app (ambient priority, toggleable in Preferences).
- **Compact Pill Multi-Activity Switcher**: Features the highest-priority active activity with a thin bottom progress strip and `+N` stack badge (click `+N` or `Shift + Scroll` to cycle activities).
- **Expanded `Live` Tab**: Stacked priority-sorted activity cards with filter pills (`All`, `Active`, `Done`), inline contextual controls, Pin-to-pill, and Dismiss (`×`).

## What's Inside

- **macOS Glassmorphism Aesthetic**: Translucent frosted glass tint with `backdrop-filter` blur, delicate `1px` inner rim highlight, specular top sheen, ambient shadows, smooth morphing pill corners, fallback styling when blur is disabled, and adaptable **Auto / Dark / Light** theme modes.
- **Cute Animated Mascot Face**: Centered in the collapsed pill (and minimized into a clickable corner badge when expanded) with natural random blinking (+ occasional double-blinks), idle drifting, **cursor-tracking eyes**, hover perk-up + smile, happy `^ ^` click reaction, music blush & groove, sleepy closed-eye DND mode with floating `z`, surprised `o o` look at 100% volume, and quiet muted expression.
- **Built-In Control Center (`Controls` tab)** — zero external Windows Settings redirects:
  - Silent native toggles for **Wi-Fi**, **Bluetooth**, **Airplane Mode**, **Do Not Disturb**, and **Night Light**
  - Magnetic **Volume** and **Screen Brightness** sliders with live floating percentage tooltips
  - Built-in **Audio Output Device Switcher** dropdown
  - Quick mini media controls
- **In-Notch Preferences Panel** (gear icon): Live sliders for **Glass Opacity**, **Blur Intensity**, and **Auto-Hide Delay**, plus **Animation Speed** (`Off`, `Fast`, `Smooth`, `Spring`), **Theme Mode** (`Auto`, `Dark`, `Light`), **Mascot Face** toggle, accent colors, startup toggle, hover-to-expand, always-on-top, OSD, clock/media pill options, Re-center, and Quit.
- **All Productivity Tabs**: `Media` (WinRT GSMTC + album art + scrubber), `Tasks`, `Timer` (Pomodoro ring + stopwatch + chime), `Shelf` (drag & drop file stash), `Clips` (clipboard history with search & pin), `Notes` (auto-save scratchpad), and `Sys` (CPU/RAM/battery gauges + safe utilities: Snip, Lock, Task Manager, Calc, Explorer, Trash).

## Running WinNotch

Double-click `Start-WinNotch.vbs` to launch silently with no console window, or run:
```powershell
npm start
```

## Shortcuts

- **Hover or Click** the notch — Expand / Collapse (click mascot for a happy reaction!)
- **Scroll wheel on collapsed pill** — Adjust system volume immediately
- **Drag a file onto the notch** — Auto-opens File Shelf and pins the file
- **`Ctrl + Shift + Space`** — Toggle expand from anywhere
- **`Esc`** — Close dropdown / Preferences / collapse notch (when unpinned)

Data is stored locally at `%APPDATA%\win-notch\win-notch-data.json`.
