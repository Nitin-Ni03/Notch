# WinNotch 2.0 · Windows intelligence and assistant

These changes extend the Phase 1 and 2 Electron services, event bus, Zustand state and React panels. No npm packages were added or removed. The lockfile remains unchanged. Windows acceptance testing is outstanding.

## Installation and configuration

Use Windows 10 or 11, Windows PowerShell 5.1 and Node 24. From the repository root in PowerShell run

```powershell
npm ci
npm test
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
npm start
```

Quit WinNotch from the tray before testing another build. Use `npm run pack:win` for an unpacked build or `npm run dist:win` for the x64 NSIS installer. Verify that the installed resources contain both PowerShell scripts.

### Local and cloud AI

1. Install Ollama and run `ollama pull llama3.2` or choose another locally installed chat model. Run `ollama serve` if the Windows app has not already started the server. The local adapter expects the standard loopback port 11434. A downloaded model can run offline. Choose a tool-capable model for desktop actions.
2. Open **AI → Assistant settings** using the sliders icon. Set the model names and timeout. Close settings and click **Check** to validate the provider and model. The default route is local with cloud access blocked.
3. For optional OpenAI access, use **Manage API key** in the assistant settings or **Settings → Privacy**. Save an OpenAI API key, disable **Block cloud access**, and select OpenAI or Automatic. The default cloud model is `gpt-4o-mini`. Your account must have model access and API billing. Automatic checks local availability first and only considers OpenAI if that check fails and privacy settings permit it. A failed generation is never retried on a different provider. **Check** can contact the configured provider and list models. Cloud generation requires approval of outgoing text on every request. The optional Gemini adapter is outside this implementation.
4. Choose context for each message using **Include once**. You can send up to six previous messages, five recent task titles, appearance settings or explicitly saved preferences. The assistant does not include clipboard entries, file contents, screenshots, window titles or indexed paths automatically. Selecting conversation history can share previous personal information. Review the outbound text before allowing cloud use.
5. Enable the microphone button to dictate. Windows requires desktop microphone permission, a default input device and an installed speech recognizer matching the Windows speech language. Each activation requests confirmation and uses local System.Speech for one utterance with a 25-second listening limit. The waveform uses input levels. Stop cancels the helper. Review the transcript and send manually. Optional read-aloud uses an available local speech synthesis voice.
6. Enable desktop actions only if desired. Tools support indexed apps, selected folders, filename search, volume, brightness, battery, CPU and RAM, a focus timer, task creation, approved toggles, media and window layouts. Tool requests use strict argument checks and one native confirmation per action. File matches and execution results stay local. The assistant never receives a shell, script runner, file deletion or arbitrary command tool. Focus and task responses report dispatch to Zustand. Check the target panel for completion.

### Windows integrations

| Surface | Implementation and limits |
| --- | --- |
| System → Monitor | Choose a 2, 5, 10 or 30 second target. Samples align with the existing poll loop. Compact mode waits at least 10 seconds between normal metric samples. CPU, RAM, battery, charge flags and system-drive space come from the Windows bridge. Network rates use byte deltas on the first active non-tunnel, non-loopback adapter, which may differ from the default route. The first sample has no speed. |
| GPU | The System panel queries the busiest grouped Windows GPU engine counter. Temperature requires an active LibreHardwareMonitor WMI provider exposing a GPU Core sensor. Missing data shows a dash. |
| Live | **Watch jobs** enables current-user BITS uploads and downloads, MSI in-progress detection and MSBuild, Ninja and CMake process detection. BITS percentages require known byte counts. Process presence cannot establish success or percent completion. Jobs disappear when no longer observed. Short jobs can fall between polls. Browser temp files and WinNotch transfers use the existing watchers. Custom activities are countdowns. Network activity appears at 1 MiB/s or above when enabled. Low storage alerts appear below 5 GB. |
| Media | Choose a Windows GSMTC source or follow the system session. Multiple sessions from the same app use their enumeration order. Re-select after a change in order. Artwork, timeline, seeking and transport depend on the player. Spotify, browsers and VLC must expose a compatible session. |
| Alerts | Click **Allow Windows alerts** each session. The bridge checks WinRT UserNotificationListener authorization. The first snapshot establishes a baseline. Later polls import new supported generic toasts every eight seconds, with app grouping, optional local history, previews and DND filtering. Very short-lived toasts may be missed. Use **Stop collection** or clear history independently. |
| Quick Launcher | Use Alt+Space or choose Ctrl+Shift+K in General. If registration fails, WinNotch tries Ctrl+Shift+J and reports the registered shortcut. Select folders to index up to 5,000 common document and media filenames in up to 500 directories in memory. Forget removes the index. Start Menu shortcuts and recent apps remain separate. Ctrl+Enter rewrites a search with AI. Only the query goes to the model. Review the result and press Enter to open. |
| System → Windows | Refresh enumerates visible, uncloaked top-level windows on demand via User32 and DWM. Use switch, minimize, maximize, left, right, center or explicit bounds. The bridge rechecks window ownership before action. Protected windows, elevated processes, desktop restrictions and Windows foreground policy may block requests. An accepted asynchronous request does not prove the target complied. |

**Notification access limitation.** Windows can require an app identity, a manifest declaring the user notification listener capability and a UI-thread permission request. The standard NSIS installer does not provision that identity. The PowerShell host may therefore be denied or unable to request access. Such machines need an authorized packaged Windows listener host for desktop-wide collection. No packaged companion is bundled. In-app alerts and history work independently. Do not treat the presence of a WinRT adapter as proof of access.

## Architecture and privacy

- The existing preload exposes named IPC calls. Main-frame guards, validation, a fixed Windows bridge command set and native confirmation dialogs separate the renderer, model and desktop. The event bus publishes activity snapshots. Each record includes identity, type, title, subtitle, priority, progress, timestamps, actions and canonical state. Legacy active/error status values are retained for compatibility with older panels.
- Provider adapters share streaming Chat Completions parsing with cancellation, bounded response size, timeouts, tool calls and token counts when supplied. OpenAI requests use a fixed HTTPS endpoint and redirects are disabled. Ollama uses loopback and checks installed model metadata to reject remote tags. Run only a trusted local server. For strict offline operation also disable cloud functionality in Ollama.
- The credential form sends the entered key once to the main process for Electron safeStorage encryption. Only masked status returns. Clipboard history skips recognizable OpenAI key patterns. This is not a general secret detector. Turn off clipboard capture when handling secrets.
- History persistence is off by default. Optional history (up to 40 messages), saved preferences and notification history are local plaintext in the existing JSON store. **Clear chat**, **Clear memory** and **Clear Notification History** are separate controls. Disabling chat persistence removes the saved chat copy but keeps this session's messages until cleared. Do not save sensitive information in these fields.

## Validation and Windows acceptance

On Linux the original 18 tests passed before editing. After implementation all 33 Node tests passed, including protocol fixtures for fragmented streams, tool validation, consent, local routing, cancellation, persistence, monitoring, notifications, window bounds and file indexing. The Vite production build passed. Chromium opened 13 panels, seven settings sections, AI configuration and window controls. Task and timer interactions, accent selection and reduced motion were checked.

PowerShell 7 parsed both scripts. The embedded Win32 C# declarations compiled. Running the bridge under Linux returned JSON with unsupported readings absent, and a notification access limitation. A temporary Ollama server answered the model check. Model downloads returned HTTP 403, so actual generation was not verified. OpenAI was tested with protocol fixtures only. The earlier Linux Electron renderer crash remains unresolved.

Before release on Windows, test the installed build with a real media session and two sources, a BITS transfer, a build, multiple windows and monitors, a shortcut conflict, DND, notification denial and authorization, and unavailable sensors. Verify microphone permission, stopping dictation, read-aloud, offline local generation, cloud consent and denial, cancellation, and rejection of a proposed tool. Restart to check history, preference clearing and startup. No Windows installer or native Windows acceptance result is claimed.

## File inventory

New files
- `PHASES-3-4.md`
- `src/dictation.ps1`
- `src/main/services/assistantTools.js`
- `src/main/services/desktopWindows.js`
- `src/main/services/dictation.js`
- `src/main/services/providers.js`
- `src/renderer/src/components/panels/WindowTools.jsx`
- `test/phase34.test.js`

Modified files

- `README.md`
- `package.json`
- `src/activity-manager.js`
- `src/bridge.ps1`
- `src/main.js`
- `src/main/ipcHandlers.js`
- `src/main/lifecycle.js`
- `src/main/services/activityService.js`
- `src/main/services/aiService.js`
- `src/main/services/launcherService.js`
- `src/main/services/mediaService.js`
- `src/main/services/notificationService.js`
- `src/main/services/windowsSystemService.js`
- `src/preload.js`
- `src/renderer/src/App.jsx`
- `src/renderer/src/components/island/CompactNotch.jsx`
- `src/renderer/src/components/mascot/MascotEyes.jsx`
- `src/renderer/src/components/panels/AiAssistantPanel.jsx`
- `src/renderer/src/components/panels/LiveActivitiesPanel.jsx`
- `src/renderer/src/components/panels/MediaPanel.jsx`
- `src/renderer/src/components/panels/NotificationsPanel.jsx`
- `src/renderer/src/components/panels/QuickLauncherPanel.jsx`
- `src/renderer/src/components/panels/SettingsPanel.jsx`
- `src/renderer/src/components/panels/SystemPanel.jsx`
- `src/renderer/src/store/useNotchStore.js`
- `src/renderer/src/styles/index.css`
- `src/services/bridgeService.js`
- `src/services/ipcValidator.js`
- `src/storage/store.js`
- `test/phase2-architecture.test.js`
