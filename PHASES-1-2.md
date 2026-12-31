# WinNotch 2.0 · Phases 1 and 2

## Scope and migration

The checkout already contained Electron lifecycle, tray and window managers, a restricted preload, the PowerShell bridge, the service layer, a nine-state resolver, and React panels. The upgrade keeps their existing interfaces and storage. No dependencies were added or removed. There is no data conversion or reset. The existing JSON store and Electron safeStorage vault stay in the app's user data directory.

The migration order was to audit those modules, keep the existing IPC contracts, guard the receiving frame and initialization, fix event ordering, update the shared island and panel design, then verify launch preferences and interactions.

## Project map and changes

All files below are modified unless explicitly marked new or unchanged. Paths in each section are relative to the heading.

### Repository root

- `vite.config.js` points Vite at the repository PostCSS configuration. Without this, the nested renderer package left Tailwind directives in production CSS.
- `README.md` links this guide and uses the lockfile for installation.
- `PHASES-1-2.md` (new) records this upgrade and the release checklist.
- `test/island-integration.test.js` (new) exercises IPC, event ordering, alert interruption, hydration, and hardware control state with isolated test doubles.

### src

- `main.js` starts the media subscriber before the IPC relay, passes packaged status to the window manager, checks the saved Windows login preference, and logs startup failures before quitting.
- `main/ipcHandlers.js` checks the originating window and top frame, unregisters handlers during disposal, validates boolean commands and timer payloads, and keeps previous playback state separate from the media service. Only toast events interrupt the island. Notification history updates independently.
- `main/services/notificationService.js` preserves the silent flag for island chimes.
- `main/windowManager.js` restricts development URLs to local Vite, ignores them in production, denies redirects, page navigation and new windows, and suspends cursor polling when animations are disabled.
- `main/lifecycle.js` shares the executable and arguments between startup registration and status queries. The packaged target is the installed executable with `--autostart --background`.
- `services/ipcValidator.js` normalizes drive-qualified shelf paths consistently on development hosts.
- Unchanged boundaries include `preload.js`, `main/eventBus.js`, `main/trayManager.js`, `storage/`, `services/bridgeService.js`, `bridge.ps1`, and the other modules in `main/services/`. The renderer uses the limited preload API. Electron retains context isolation, sandboxing and disabled Node integration. Windows media data comes from GSMTC via PowerShell. AI stays interface-only and system-wide notification ingestion remains inactive.

### src/renderer/src

- `App.jsx` gates editing until initial data loads, offers retry, synchronizes tray pinning and applies custom accent variables on the themed element.
- `store/useNotchStore.js` coordinates launch mode and adaptive polling, protects notification previews from hover timers, unmutes when increasing volume and restores toggles after failed IPC.
- `engine/islandStateEngine.js` respects the media visibility preference even when the featured activity is media. Expanded interaction takes precedence over notifications, then hardware overlays, hover and passive content. Dismissing a preview resolves current media or activity state again.
- `components/island/DynamicIslandShell.jsx`, `CompactNotch.jsx`, `ExpandedHub.jsx` and `TransientToast.jsx` implement the floating pill, keyboard expansion, spring geometry, navigation states and accessible previews.
- `components/Waveform.jsx` (new) shares a playback-driven visual indicator between the compact and full media views. Its animation follows play and pause without sampling audio amplitude.
- `components/useQuietMotion.js` (new), `components/mascot/MascotEyes.jsx` and `components/panels/LiveActivitiesPanel.jsx` combine system and app motion preferences and limit repetitive animation.
- In `components/panels/`, `ControlCenterPanel.jsx` exposes animated switches and device availability, `MediaPanel.jsx` uses session capabilities and larger artwork, `NotificationsPanel.jsx` reports DND and history status, and `SettingsPanel.jsx` adds page headings, navigation state and accessible control names.
- `styles/index.css` defines static lighting, focus rings, accent contrast, switch geometry, album and waveform styling, and reduced-motion rules.

## Run and package on Windows

Use Node 24 and PowerShell in the repository root.

```powershell
npm ci
npm test
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
npm start
```

Quit from the tray before testing a different build. Run `npm run pack:win` for the unpacked x64 build or `npm run dist:win` for the NSIS installer at `release/WinNotch-Setup-2.0.0.exe`.

## Validation

On Linux, all 18 Node tests passed and the production renderer built. Headless Chromium opened the compact island, all 13 expanded panels and all seven settings sections. Task add, complete and delete, timer start, pause and reset, accent selection and reduced motion were exercised in memory. For renderer-only inspection use `npm run build:renderer` then `npx vite preview --host 127.0.0.1 --port 4173`. Browser mode lacks the Electron bridge and durable storage.

Electron 35.7.5 started on a Linux virtual display but the renderer crashed with exit code 11. A separate minimal Electron window also crashed. The cause remains unresolved. PowerShell and Windows APIs were unavailable. The Windows installer has not been built or validated here.

## Windows release checks still required

1. Install over a test profile. Confirm notes, tasks, shelf, clipboard, settings and encrypted credential status survive relaunch. Verify a second launch uses the running instance.
2. Enable **Settings → Startup → Launch on Windows Sign-in**. Choose a monitor and offset, sign out and back in, and verify one compact island, no terminal or Control Center, and a working tray. Disable the login item and verify removal. Start Minimized controls manual launches separately.
3. Test click-through, hover, drag and drop, pinning, keyboard shortcuts, focus, multiple displays, and reduced motion. Verify the window returns to the primary display when the saved display is absent.
4. Exercise supported radios, DND, Night Light, audio output, mute, brightness and system utilities. Confirm unsupported devices are handled correctly. Test real playback, artwork, seeking and transport. Use Alerts → Preview Toast while playing music and check restoration. Verify ordinary alerts remain in history without a preview under DND.
5. Test clipboard privacy, file transfers using disposable copies, notification read and dismiss, timers and shutdown. Check the app logs for bridge or IPC errors.
