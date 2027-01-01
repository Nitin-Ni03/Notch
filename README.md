# WinNotch 2.0 — Futuristic Dynamic Island & Windows Productivity Companion

[Phase 1 and 2 change log, architecture and release checks](PHASES-1-2.md)
[Phase 3 and 4 setup, architecture, privacy and validation](PHASES-3-4.md)
[Phase 5 and 6 user guide, QA report and release limitations](PHASES-5-6.md)


WinNotch 2.0 upgrades the Dynamic Island experience for Windows with a modular Electron architecture, a state-driven Framer Motion Dynamic Island engine, Zustand shared state, Tailwind glassmorphism HUD design, minimal cursor-tracking mascot eyes, native Windows controls via PowerShell, and Windows login startup support.

---

## Architecture Overview

### Main Process (`src/main.js` & `src/main/`)
- **Central Event Bus** (`src/main/eventBus.js`): Decoupled publish/subscribe bus with fault-isolated subscriber handling.
- **Window Manager** (`src/main/windowManager.js`): Transparent, frameless, always-on-top Dynamic Island window (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`), multi-monitor positioning, and configurable cursor tracking.
- **Tray Manager** (`src/main/trayManager.js`): Windows system tray icon and dynamic context menu synced with Pin/Unpin and Startup toggles.
- **Lifecycle & Windows Startup** (`src/main/lifecycle.js`): Single-instance lock, Electron `app.setLoginItemSettings` integration for Windows sign-in startup in background compact mode (`--autostart --background`), and global shortcuts (`Ctrl+Shift+Space`, `Ctrl+Shift+J` or `Ctrl+Shift+K`).
- **Centralized Validated IPC** (`src/main/ipcHandlers.js` + `src/services/ipcValidator.js`): Strict schema validation, path checks, and allowlists across every IPC channel; restricted `src/preload.js` bridge.
- **Modular Services** (`src/main/services/`):
  - `windowsSystemService.js` — Core Audio volume/mute/output device switcher, brightness, WinRT Wi-Fi/Bluetooth/Airplane radios, DND, Night Light, CPU/RAM/Battery metrics, active app detection, and clipboard history.
  - `mediaService.js` — Real-time WinRT GSMTC session reader, album art extraction, and transport actions.
  - `activityService.js` — Smart Live Activities manager, Downloads folder watcher, streaming file copy/move progress, and timer sync.
  - `notificationService.js` — Notification Center queue, read/unread & grouping, DND awareness, Electron native toasts, and opt-in WinRT `UserNotificationListener` polling on authorized hosts.
  - `launcherService.js` — Async Start Menu app indexer and safe allowlisted launcher execution.
  - `aiService.js` — Streaming Ollama and OpenAI orchestration with Windows DPAPI (`safeStorage`) encrypted credential handling and Local-Only privacy guard.

### Renderer (`src/renderer/src/`)
- **Dynamic Island State Engine** (`src/renderer/src/engine/islandStateEngine.js`): Resolves `idle`, `hover`, `media`, `notification`, `live_activity`, `ai_assistant`, `control_center`, `quick_launcher`, and `pinned_expanded`, preserving underlying activity state across transient notification interruptions.
- **Zustand Store** (`src/renderer/src/store/useNotchStore.js`): Shared state for hardware controls, live activities, notifications, tasks, timer, file shelf, clipboard, notes, mascot expressions, and settings.
- **React + Framer Motion + Tailwind + Lucide HUD**:
  - `MascotEyes.jsx` — Minimal SVG eye mascot with `useMotionValue` + `useSpring` cursor tracking and 9 expression states (`idle`, `blinking`, `following_cursor`, `listening`, `thinking`, `speaking`, `happy`, `error`, `sleeping`).
  - `DynamicIslandShell.jsx`, `CompactNotch.jsx`, `TransientToast.jsx`, `ExpandedHub.jsx`.
  - Panels: `ControlCenterPanel`, `MediaPanel`, `LiveActivitiesPanel`, `NotificationsPanel`, `QuickLauncherPanel`, `AiAssistantPanel`, `TasksPanel`, `TimerPanel`, `ShelfPanel`, `ClipboardPanel`, `NotesPanel`, `SystemPanel`, and 7-page `SettingsPanel`.

---

## Running WinNotch 2.0

```powershell
# Install dependencies
npm ci

# Run automated unit tests
npm test

# Build renderer & launch WinNotch 2.0
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
npm start

# Launch silently in background compact mode (no console window)
wscript.exe Start-WinNotch.vbs
```

### Development Mode (Vite HMR + Electron)
```powershell
# Terminal 1: start Vite dev server
npm run dev:renderer

# Terminal 2: launch Electron pointing at Vite
$env:VITE_DEV_SERVER_URL = "http://localhost:5173"
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
npx electron .
```

---

## Building the Windows Installer

```powershell
# Build renderer + unpacked directory test build in release/win-unpacked
npm run pack:win

# Build Windows NSIS installer (release/WinNotch-Setup-2.0.0.exe)
npm run dist:win
```

User data is preserved across upgrades at `%APPDATA%\win-notch\win-notch-data.json`, encrypted secrets at `%APPDATA%\win-notch\win-notch-secrets.json`, and rotating diagnostics logs at `%APPDATA%\win-notch\logs\win-notch.log`.
