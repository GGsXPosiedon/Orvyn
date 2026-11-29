# Orvyn

## Workflow demo video

[![Watch the Orvyn workflow demo](docs/media/orvyn-workflow-poster.png)](docs/media/orvyn-workflow-demo.mp4)

**[Watch the workflow video](docs/media/orvyn-workflow-demo.mp4)** · [Captions (SRT)](docs/media/orvyn-workflow-captions.srt)

An animated walkthrough of Guide Mode, Windows companion setup, Control Mode approvals, and checking the results in Device and steps. Click the preview above to open the video.

## Open Orvyn

Visit [Orvyn on Vercel](https://orvyn-eight.vercel.app/) to open the workspace and use Guide Mode. To let Orvyn perform actions on your Windows PC, connect the Windows companion using the steps below.

## Download Orvyn Desktop for Windows

Run [Orvyn Setup](downloads/Orvyn-Setup.exe) to install the Windows x64 app, or extract the [portable ZIP](downloads/Orvyn-Portable.zip) and open `Orvyn.exe` from the extracted folder. Both builds use the Microsoft Edge WebView2 Runtime and connect to the hosted Orvyn AI service. [SHA-256 checksums](downloads/SHA256SUMS.txt)

## Connect the hosted site to Windows

Open [the hosted Orvyn workspace](https://orvyn-eight.vercel.app/) and choose **Connect this PC**. Download and extract the Windows companion, then run **Connect Orvyn.cmd**. The companion opens the hosted page with its connection code filled in. Choose **Connect to this PC** and allow local network access if the browser asks.

Keep the companion console running. Its code changes each time it starts. Guide Mode retains the six built-in Settings guides. For computer control, follow the setup below. Use **Disconnect PC** after stopping any active task to disconnect the companion.

## Computer control

1. Download the latest companion and extract it into a new folder. Stop any older companion console before starting the new one.
2. Run **Setup Orvyn Control.cmd** once. It creates a `.control-venv` in the extracted folder and installs the Windows control dependencies from PyPI. Python 3.10+ and internet access are required. Both launchers automatically use this environment afterward.
3. Run **Connect Orvyn.cmd**, connect the hosted page, and choose **Control Mode**.
4. Describe a task, such as “Open F1 22” or “Find out why this app crashes,” and choose **Prepare task**, then **Start and share screen** in Device and steps.
5. Review each proposed app launch, click, keystroke, or settings change and choose **Approve once** or **Deny**. The screenshot marks proposed click locations. Read-only diagnostics run within the consent for that task.

The companion owns the screenshot → plan → approval → action → screenshot loop. The Vercel `/api/control` function supplies one structured next step using the configured Gemini/OpenAI key. The cloud key stays on Vercel. App discovery reads Start-menu registrations and installed Steam game manifests. A Steam game must be installed and discovered. Other launchers may require opening the launcher and using its GUI. Orvyn's Windows input driver uses PyAutoGUI for clicks, scrolling, and shortcut keys and pynput for Unicode text. Coordinates are converted to primary-screen pixels. A display-size change invalidates the action. Orvyn checks the target window and restores focus before sending input.

Tools include installed-app launches, window focus and graceful close, clicks, typing, selected keys/hotkeys, scrolling, volume, supported laptop brightness, DNS-cache flush, and fixed diagnostics for crashes, memory, network, disk space, printers, and startup programs. Application-specific fixes depend on visible UI, app permissions, model quality, and approvals. Elevated/UAC windows, terminals, credentials, payments, software installation, security changes, and arbitrary model-generated commands require manual user action.

**Pause** invalidates the pending plan; **Resume** takes a fresh observation. **Stop** revokes pending approvals and prevents further steps; an action already in progress may finish. A screen corner triggers PyAutoGUI's failsafe on the next input action. Loss of browser heartbeats stops further steps after 35 seconds (a model request already in flight can finish first). Runs are capped at 30 steps, 15 minutes, and 2,000 typed characters. Approvals expire after two minutes and cannot be replayed.

Screenshots, app/window names, and relevant diagnostics are sent to the configured AI provider while the task runs. Start with only desktop content you intend to share. No persistent screenshot or keystroke log is written. Current state and the last 60 activity events remain in companion memory until another run or restart.

## Try the demo

1. Orvyn opens with a sound output example. Click the highlighted row in the demo Settings preview or choose **Next step** to move through Guide mode.
2. For the approval flow, choose **New session**, type “My Wi-Fi says no internet,” and select **Get help**. Switch to **Control mode** and select **Request action**. Try **Deny**, then request the action again and choose **Approve once**. Orvyn simulates opening Settings and hands the remaining steps back to Guide mode.
3. For a real Settings launch, choose **This Windows PC** in the device selector before requesting an action. Approval opens the matching Windows Settings page. Follow the rest of the guide yourself.
4. Use **Playbooks** in the dock or press **Ctrl+K** to search six Windows playbooks. **Activity** shows the current session’s steps and approval decisions.
5. **Add screenshot** accepts an image from your files. **Capture screen**, when available in your browser, uses its sharing picker to capture a single frame.

## Frontend development

The React and TypeScript source is in `frontend`. The adapted dashboard lives at `src/components/ui/glassy-dashboard.tsx`. The shadcn alias `@/components/ui` keeps reusable components in that folder, and `src/styles.css` is the Tailwind stylesheet.

Run these commands from the repository root to build the local and hosted web assets and package the Windows companion.

```powershell
npm --prefix frontend ci
py -3 .\packaging\build_site.py
```

## Build Orvyn Desktop

Run these commands from the repository root on Windows x64 with Python 3.12 and the .NET Framework C# compiler. The builder uses the checked-in `static/` assets. Rebuild those assets first if you edit the desktop frontend.

```powershell
py -3.12 -m venv .desktop-venv
.\.desktop-venv\Scripts\python.exe -m pip install -r desktop-requirements.txt
.\.desktop-venv\Scripts\python.exe .\packaging\windows\build.py
```

The installer and portable archive are written to `build/windows/`.

## Voice input and Sarvam voice output

Choose **Voice input** and speak. Recording continues while speech is detected. A visible **3-second silence countdown** starts when the microphone is ready and resets whenever you speak. After three seconds without speech, the recognized text automatically sends in Guide Mode or prepares the task in Control Mode. It does not start computer control. **Cancel recording** discards that recording. Empty, denied, or failed recordings never submit a message.

The website uses speech recognition in supported Chrome/Edge browsers over HTTPS (localhost also works). Audio may be processed by the browser's recognition provider. Orvyn Desktop uses the installed Windows speech recognition engine and default microphone; install a Windows speech language and allow desktop microphone access in Windows Settings if needed.

Turn on **Spoken replies** to hear new replies automatically, or choose **Read aloud** on an individual reply. Output uses **Sarvam only**, with no browser or Windows text-to-speech fallback. **Stop reading**, recording another message, leaving the page, or starting a new session cancels playback.

Set `SARVAM_API_KEY` as a secret in the Orvyn Vercel project's Production environment and redeploy. The packaged desktop app relays voice output through the hosted `/api/speech` endpoint, so the key is never bundled in the executable or frontend. Local server development reads the same variable from the server process environment.

The defaults are `SARVAM_TTS_MODEL=bulbul:v4-flash`, `SARVAM_TTS_SPEAKER=simran_en_customer`, and `SARVAM_TTS_LANGUAGE=en-IN`. Optional overrides must select a matching Sarvam model and speaker. Replies are split into segments within Sarvam's 2,500-character limit and played as MP3 audio. See the [Sarvam REST documentation](https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/rest-api). Spoken reply text is sent to Sarvam only when read aloud is requested or Spoken replies is enabled.

Verify the speech backend with `py -3.12 -m unittest discover -s tests -v`. Browser regression checks are in `frontend/tests/voice.browser.mjs`.

## Conversational AI chat

Guide Mode sends messages to its own `/api/chat` Python Function. It supports general troubleshooting, conversation history, and optional screenshots. Computer actions use the separate, explicitly started Control Mode described above.

In Vercel's **orvyn → Settings → Environment Variables**, add `GEMINI_API_KEY` for **Production**, then redeploy. `ORVYN_GEMINI_KEY` is also accepted. Optionally set `ORVYN_GEMINI_MODEL`; the default is `gemini-3.5-flash-lite`. A replacement model must support Gemini `generateContent`, image input, and structured JSON output. Google currently lists a [free tier](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) with quotas; availability depends on your project and region.

Existing OpenAI setups remain supported through `ORVYN_OPENAI_KEY` and optional `ORVYN_OPENAI_MODEL` (default `gpt-4.1-mini`). When a Gemini key is present, Gemini takes precedence. A Gemini error never silently falls back to a potentially paid OpenAI request. The conversation notice identifies which provider will receive messages.

Never put a key in frontend source or a `VITE_` variable. No frontend rebuild is required for key changes, but Vercel needs a new deployment to apply environment changes. The hosted source ZIP contains `public/`, `api/chat.py`, `llm.py`, and `vercel.json` and can be deployed to the existing project.

A key configured on Vercel powers AI chat on the hosted site, including while the Windows companion is connected.

Messages are sent to the configured provider when you use AI chat. An attached screenshot is sent only if you select **Include the attached screenshot in this AI message** for that submission. Only the current screenshot is sent; earlier screenshot pixels are not retained in model history. Text history is held in browser memory, capped at the latest 24 messages / 40,000 characters, and cleared by **New session** or a page reload. Gemini requests send the current history directly without creating a persistent chat or file resource. OpenAI requests use `store: false`. Provider data-use and retention terms still apply; Google's free tier lists use of submitted content to improve its products. API errors are shown without exposing provider bodies or credentials. Failed messages remain in the composer for retry.

The endpoint has input limits, timeouts, same-origin browser checks, and best-effort burst/concurrency limits per running instance. These are not authentication or a global spending cap; use Vercel Firewall limits and provider project quotas/budgets for a wider public launch. There is no database or persistent chat history.

## Deploy the hosted workspace

For a Git-based Vercel deployment, set the project's Root Directory to `hosted`. This directory includes the prebuilt website, Python API functions, and Windows companion download. Set your provider key in the Vercel project's environment variables as described above.

## Copyright and third-party notices

`NOTICE-ORVYN.txt` identifies the Orvyn copyright holders. The web assets include `FRONTEND-NOTICES.txt`. The Windows installer and portable build also include `THIRD-PARTY-DESKTOP.txt` for the bundled Python runtime and dependencies.
