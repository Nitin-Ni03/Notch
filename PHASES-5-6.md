# WinNotch 2.0 · Phase 5 and 6 release candidate

This unsigned x64 build is for evaluation. Windows acceptance, signing and hardware validation remain open. Keep a copy of your existing profile before installing.

## Installation and first run

1. On Windows 10 or 11 x64, quit any running WinNotch from the tray. Copy the entire existing WinNotch profile under %APPDATA% to a private backup folder. Look for win-notch-data.json. The folder name can vary with the packaged app name.
2. Verify the SHA-256 using Get-FileHash in PowerShell and the accompanying checksum. The build is unsigned. Follow your organization's Windows trust policy. Do not turn off security protections.
3. Run WinNotch-Setup-2.0.0.exe as a standard user. Select a per-user destination. Launch from Start. Windows PowerShell 5.1 and Windows desktop permissions are needed for native controls. No Python or separate vision server is required.
4. Click the island or press Ctrl+Shift+Space. Pin the expanded view for configuration. Settings → Startup controls login launch. Settings → General selects Ctrl+Shift+J or K for Quick Launcher. The previous Alt+Space preference migrates to J to leave the Windows system menu available.
5. Use Settings → Apps → Installed apps in Windows to uninstall. NSIS is configured to preserve the profile. Verify the backup first. To upgrade, quit from the tray and run the new installer under the same account.

## Using the new controls

- **Settings → Appearance → Hand controls** starts an optional camera session. Approve the native prompt for this session only. The red status button stops the camera from any panel. Closing the settings page keeps the session active. Stop explicitly or quit. Each new launch starts off.
- Face the camera with one hand in even light. Hold a pose for about half a second, then remove the hand. Open palm opens Controls. Fist toggles supported playback. Swipe in the mirrored direction for previous or next. Thumb up or down changes available volume by five points. Pinch with the middle finger extended selects Media by default. Two fingers and vertical movement start unassigned. Change each mapping independently. Pinch cannot approve security dialogs. Higher sensitivity reduces swipe distance and relaxes the pinch threshold. Cooldown ranges from 500 to 4000 ms.
- The classifier uses 21 hand landmarks, a rolling 420 ms motion window, pose stability, a held-pose latch and a cooldown. MediaPipe runs locally on demand in the sandboxed renderer at up to 10 inference attempts per second. The app does not save video or send frames over IPC. CPU inference is synchronous and can affect UI latency on weaker machines. Expect false detections until tested with real hands, backgrounds and lighting.
- **Sys → Windows** lists accessible apps. Refresh before switching or moving. Select a screen for left, center or right snapping. Custom bounds use physical desktop pixels, including negative coordinates. Capture layout saves up to 32 visible, non-minimized window rectangles in memory. Restore rechecks process and window identity. It does not reopen closed apps, restore stacking order or remember maximized state. The snapshot ends at quit. Choose a shortcut set and focus a control in this card to use Ctrl+Shift with 1/2/3 or L/C/R. These shortcuts stay inside the card.
- Media bars show recent **default output peaks**, including other audible apps, while supported media plays. They are not an isolated track spectrum. Voice bars use Windows speech input levels during an approved phrase. Enable AI Voice first. Microphone permission is independent from the camera. System speech support depends on installed language packs.
- The eyes react to new activities and alerts alongside existing cursor, blink, voice, AI, muted and DND states. Use Mascot and Animation settings for appearance and reduced motion. Appearance includes pill width, theme, accent, opacity and blur. Startup includes target display and vertical offset. General controls activity visibility. Context suggestions cover countdown start, low battery and completed tracked downloads. Disable them in Appearance. Media and AI progress remain ordinary live activities. DND is never enabled automatically.

## Architecture and defensive review

Electron main owns lifecycle, tray, permissions, storage, window positioning and service coordination. The sandboxed React renderer uses Zustand, Framer Motion and a context-isolated preload with named operations. IPC verifies the island's top frame. Navigation and popup creation are blocked. The renderer policy allows local assets, WebAssembly compilation and local blob reads for the packaged vision runtime. Web camera access requires a video-only request and a native confirmation. Browser microphone requests are denied. Windows dictation runs separately with explicit consent, time limits and cancellation.

PowerShell receives JSON commands on private child-process pipes. The native audio meter reports scalar peaks. Window operations validate actions, handles, owners, monitor indices and bounds. The display context requests per-monitor DPI awareness where available. Shell opening checks shelf membership and prompts with the path. File transfers require a native destination selection. A shelf entry alone is not proof that its file is trustworthy. Review every filename before opening. The bridge uses fixed bundled scripts with execution-policy bypass for that process. Protect the installation directory and follow enterprise policy.

AI providers load when routing a request. The existing adapters pin local Ollama and HTTPS OpenAI origins, reject redirects and gate cloud prompts on consent. Local-only is the default. Tools use named schemas and confirmation for desktop changes. API keys use OS-backed safeStorage. A cloud connection check can contact OpenAI when cloud access is enabled. See PHASES-3-4.md for provider setup. No live provider credentials were used in QA.

The extension API in src/main/extensions.js is a declarative registry for future trusted host modules. Call register with a JSON string and a host-owned Set of approved kinds. Each contribution has kind, name and label. Kinds are activities, commands, widgets, integrations and notificationHandlers. Query list(kind) and invoke the returned disposer to unregister. The registry exposes metadata only. No third-party JavaScript, runtime installer, handler execution or plugin marketplace is enabled.

This is a defensive implementation review. Independent security testing and dependency provenance review remain release work. The bundled MediaPipe hand model comes from ptmaker-vision-models 1.1.0, with its accompanying license in src/renderer/public/vision. Its SHA-256 is fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1. Direct retrieval from the upstream model host was unavailable. Verify upstream provenance and redistribution terms before public distribution.

## Storage and recovery

The versioned JSON store now migrates to schema 3. It preserves prior tasks, notes, shelf, clipboard, assistant data and recognized preferences. Writes stage a temporary file and retain the previous version as win-notch-data.json.bak. An unreadable main file is copied to a timestamped corrupt backup when possible. Loading then attempts the previous generation before defaults. Newer schema files are opened read-only. Keep independent backups.

Quit before restoring. Copy the current files aside, then copy a known-good backup over win-notch-data.json and relaunch. Keep win-notch-secrets.json on the same Windows account. Notes, clipboard, optional assistant history, memory, notifications, backups and logs can contain sensitive plaintext. Clearing an entry can leave a copy in a previous backup. Restrict access and manage retention accordingly. The renderer retries at most twice per minute after a crash. The existing bridge has bounded exponential restart delays. Save failures and integration diagnostics go to logs/win-notch.log. Unsaved edits in the debounce window can be lost.

## Development

Use Node 24 and npm with the committed lockfile. From the repository root run

~~~powershell
npm ci
npm test
npm run test:electron
npm run test:recovery
npm start
npm run dist:win
~~~

The recovery test deliberately terminates its own test renderer. Both Playwright suites use temporary profiles. Run them on a disposable desktop with no real app instance active. The Linux test launch uses a virtual display and test-only sandbox flags. Normal packaged sandbox settings remain enabled. The vision runtime files are copied by Vite at build time. Use the built renderer for camera testing. The Windows build uses Electron Builder with interactive NSIS, desktop and Start menu shortcuts, an application icon, asInvoker and profile retention. This Linux cross-build used the verified Windows Electron ZIP and Electron Builder's built-in direct NSIS uninstaller reader in place of Wine. Use the standard Windows build command for release.

Direct dependencies resolved by package-lock.json

| Group | Packages |
|---|---|
| Runtime | React and React DOM 18.3.1, Framer Motion 15.0.3, lucide-react 1.96.0, Zustand 5.1.1 |
| Desktop and vision | Electron 43.10.1, @mediapipe/tasks-vision 0.10.22-rc.20250304 bundled at build time |
| Build and test | electron-builder 26.18.0, Vite 8.4.6, @vitejs/plugin-react 6.4.0, Tailwind CSS 3.4.19, PostCSS 8.5.35, Autoprefixer 10.7.1, playwright-core 1.66.1, Node test runner |

## Measured QA results

Debian 13 x64, Electron 43.10.1, Node 24.22.3, Xvfb at 1440 × 900. PowerShell and real Windows integrations were unavailable. These are individual Linux samples under automation. They do not establish Windows performance or a speedup.

| Check | Observation |
|---|---|
| Node suite | 38 passed, 0 failed. Includes migration, backup recovery, gesture gating, permissions, layout restore, AI routing, mock providers, IPC, startup and prior regressions. |
| Built renderer | 580 ms from Playwright launch request to compact selector in one run. Camera bundle loaded separately. |
| Five-second compact sample | Electron process CPU readings were 0.27% browser, 0.80% GPU process, 0% utility and 0.87% renderer. Renderer working set 148,512 KiB. GPU process CPU is not hardware GPU utilization. |
| Camera | Fake video device with mocked deny and allow responses. Verified model initialization, tracking state and ended video track after Stop. Renderer working set immediately after Stop was 382,608 KiB. Long-term return to baseline was not measured. |
| Leak check | Four AI → Media → Sys → Controls cycles with garbage collection. DOM nodes held at 309 and listeners at 215. JS heap grew from 5,582,764 to 5,894,380 bytes. This short run cannot rule out long-term leaks. |
| Recovery | Forced renderer crash restored the saved note. Full quit and relaunch with the same temporary profile also restored it. |
| UI | Electron smoke navigation and screenshot review covered Controls, Media, Live, Alerts, AI, Tasks, Timer, Shelf, Clips, Notes, Sys, Launcher and Settings. Fixed a light-theme background inheritance error. Tests dispatched DOM clicks and checked settings reload. Physical pointer hit testing and accessibility remain manual. |

## Windows acceptance checklist · outstanding

- On a clean standard account verify installer publisher policy, directory choice, shortcuts, first launch, tray quit, duplicate launch, startup on/off across login, shutdown and restart.
- Upgrade a copy of a real version 2 profile. Compare tasks, notes, clipboard, settings, history and encrypted key access. Uninstall and reinstall under the same account. Verify data survives and stale startup entries disappear.
- Test at 100%, 125%, 150% and 200% on mixed-DPI displays, including a left-side display. Check hot-plug, keyboard traversal, focus, contrast, dark/light modes, narrow work areas, compact clicks, shortcut collisions, snap and restore.
- Deny, grant, unplug and stop a real camera. Check the hardware indicator after Stop, crash, sleep and quit. Test each gesture and negative examples. Repeat with microphone permissions, recognition languages and speech cancellation.
- Verify output peaks against silence and playback, output device changes and missing integrations. Exercise focus/DND, battery transitions, download completion, alerts and media switching.
- Disconnect the network, stop Ollama, reject cloud and tool prompts, then recover. Verify no unintended transmissions. Profile cold startup, idle, active vision and memory over a long session on target Windows hardware before signing.

## Artifact verification

7-Zip tested the outer NSIS archive and the 80-file embedded x64 payload. The installer includes an uninstaller. The extracted app.asar and both PowerShell scripts matched the staged files byte for byte. The staged app.asar also passed the navigation, simulated camera and reload smoke suite under Linux Electron. No Windows executable was launched in these checks.
