# WinNotch Studio

This update extends the Electron and React shell, Zustand store, Framer Motion transitions, Windows PowerShell bridge and existing activity manager. The profile remains at schema 3. The app keeps legacy appearance preferences until you select a palette.

## Getting started

Use the x64 installer in release/WinNotch or launch win-unpacked/WinNotch.exe from the complete unpacked directory. The build is unsigned. For development use npm ci, npm test, npm run test:electron and npm run dist:win. Use --software-rendering if transparent windows render incorrectly.

* In Settings > Appearance, select a palette for immediate preview. Save preset exports a JSON file through Chromium downloads. Import with the file chooser. Geometry, motion and mascot contains spring, stroke and size controls. Customize quick settings controls tile order, visibility and width. These apply to the five quick toggles.
* Drag the pill background and release to move it within the selected display. Right-click for navigation and re-centering. Set a double-click destination in Appearance. Ctrl+PageUp and Ctrl+PageDown switch panels. Shift+wheel cycles activities. The tray and settings expose the launcher shortcut.
* Use Tasks > Calendar for up to 50 local events. Live shows reminders from 15 minutes before until one minute after the scheduled start. Remove old entries manually. There is no cloud calendar sync. Focus uses manual 25 and 5 minute presets. Any running countdown hides the mascot.
* In the launcher, select a Start Menu app or type an HTTP(S) URL and choose Pin. Pins and calendar entries are saved locally in the profile. Avoid URLs containing private tokens. Selected folder indexes and recent documents last only for the session.
* The Windows player uses the selected system media session. Its waveform reflects master output peaks. The album tint uses the current thumbnail. Other applications can contribute to the waveform.
* In Media > Spotify, use the public client ID from your Spotify developer app. Register http://127.0.0.1:43871/callback exactly. Sign in via the system browser. No client secret is needed. OAuth PKCE requests playback read/control, recent history, private playlists and library write access. Disconnect removes the local session. To revoke authorization, use Spotify account settings. Player commands target the active Spotify device, which can differ from the Windows session. Start playback first. Controls may require Premium, app allowlisting and a compatible device. Lists display the first 30 playlists and 20 recent tracks. Refresh after changing devices.
* AI supports local Ollama and optional OpenAI access. Configure a provider and permissions in AI. Paste text yourself and use Text tools to prepare a prompt. Review it before sending. No automatic selection capture. Windows dictation depends on installed speech support.
* Clipboard history is enabled by default for compatibility. Disable it under Privacy if needed. New profile saves encrypt clipboard entries through Electron safeStorage on Windows. Old backups can contain plaintext. Other profile content including optional chat history, notes, pins and agenda remains local plaintext. Older releases cannot read encrypted clips. Keep a private backup before downgrading.
* Camera preview needs explicit permission. Leaving Controls stops capture. Windows Settings links open the mixer, power and privacy pages. Hardware sensors depend on Windows drivers and, for temperatures, LibreHardwareMonitor WMI. A dash indicates missing data. GPU metrics require the monitor view. Load alerts start at 95 percent and clear below 85 percent. Jobs and downloads use existing Windows and folder watchers.

## Coverage and limits

Glass is rendered with translucent CSS layers. Desktop blur behind the transparent Electron window is compositor dependent. Native Mica and Acrylic are not enabled. Adaptive samples the Windows cached wallpaper when selected and falls back to the system accent. Motion follows the compositor. Refresh rate, battery cost and high DPI behavior require device testing. Fullscreen detection checks foreground window bounds on the existing bridge poll and may hide across displays. Windowed games and unusual borderless windows can differ.

The app provides control tiles, Settings shortcuts and a local camera preview. System-wide sensor privacy detection, embedded mixer and power selection, game FPS, Bluetooth device and screen recording activities, automatic Pomodoro cycles, full dashboard rearrangement, magnetic cursor physics, coordinated shared elements and ripple effects remain incomplete. Build activities depend on detected processes or BITS jobs and do not infer build completion. No live Spotify account, external AI account, webcam or hardware-specific sensor verification was performed.

Run npm test for local logic and mocked Spotify requests. The Electron smoke test uses an isolated temporary profile and exercises navigation, presets, tile changes, calendar persistence and Spotify setup. The separate recovery test deliberately crashes an isolated test renderer.

## Local verification

The x64 build in release/WinNotch was generated with the local Electron distribution. The installer SHA-256 is B2DD2E427320B97D6CDF489AB33C754832C371C380003FBDDA7CDB007601F05D. The installer was built but installation and uninstallation were not run.

All 43 Node tests passed. The Windows smoke test passed with both the source app and the final unpacked WinNotch.exe. Use WINNOTCH_EXE pointing at the full executable path to repeat the packaged smoke test. Loading the archive alone through development Electron does not exercise packaged resource resolution. In the packaged run the compact surface appeared after 966 ms. This is a single observation. It does not establish an FPS or idle CPU guarantee.

The separate panel cycling check passed its heap and listener thresholds. Saved notes survived an independent restart. Automatic renderer recovery remains unverified. The forced crash check timed out waiting for render-process-gone even without the debugger attached. The test now has a bounded wait. Hardware and account integration coverage is partial.
