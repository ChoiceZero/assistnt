<img src="assets/icon.svg" width="64" height="64" alt="">

# J.A.R.V.I.S.

A personal assistant for Windows 10 and 11, and for Linux, with voice, memory, control of the desktop and the phone, hand gestures and a holographic interface. The voice, the vision, the memory and the AI run on your computer. Something only leaves for the Internet if you choose an external service, search the web, read your mail or give work to an agent that uses it. The **Security** panel shows at any time what can leave.

The application is a Tauri window. Everything that does not need your desktop (the AI, the voice, the memory and the search) lives apart, in Docker containers that it starts by itself.

The interface speaks Spanish, English, Basque, Galician and Catalan. The other documents in this repository are in Spanish.

## Install it

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it once to accept its terms. It is free for personal use; large companies need a paid licence.
2. Download the file for your computer from [Releases](https://github.com/ChoiceZero/assistnt/releases) and run it:

   | System | File |
   |---|---|
   | Windows, Intel or AMD processor | `JARVIS-<version>-windows-x64.exe` |
   | Windows, ARM processor | `JARVIS-<version>-windows-arm64.exe` |
   | Linux, Intel or AMD | `JARVIS-<version>-linux-x64.deb` or `.AppImage` |
   | Linux, ARM | `JARVIS-<version>-linux-arm64.deb` or `.AppImage` |

   The Windows installer is not signed, so SmartScreen will warn you: choose “More info” and then “Run anyway”. While no version has been published, you can [build the installer yourself](#development).
3. Open JARVIS. An assistant asks for your name, the language, the microphone and the AI model; you can skip it. The first time, it prepares the containers: it downloads several gigabytes and can take several minutes. Windows will ask whether it may use the microphone and, when you turn it on, the camera.
4. If you did not download the model then, go to **All > Artificial intelligence** and press **Download** (`qwen2.5:3b`, 1.9 GB).

Ollama inside Docker uses the processor. If you have a graphics card and would rather use it, install [Ollama for Windows](https://ollama.com/download) and type `http://localhost:11434` as the address in that same panel.

When you close the window the containers keep running. To stop them, use Docker Desktop: the group is called `jarvis`. Your memories are there too, in the `jarvis_data` volume; uninstalling JARVIS does not delete them.

### From a terminal

`jarvis-cli` does the same without windows. It comes with the application, and also on its own in [Releases](https://github.com/ChoiceZero/assistnt/releases) so that you can install the application with it:

| Command | What it does |
|---|---|
| `jarvis-cli install` | Checks whether you have Docker, downloads JARVIS and installs it |
| `jarvis-cli setup` | Asks for the language, your name, the microphone and the AI model. Starts the containers if needed |
| `jarvis-cli update` | Installs the latest version, if it is newer. Closes JARVIS if it is open |
| `jarvis-cli options` | Shows every setting. `options voice` searches, and `options voice.rate` shows one and what it accepts |
| `jarvis-cli options set voice.rate 1.2` | Changes a setting. `options reset voice.rate` returns it to its factory value |
| `jarvis-cli status` | Says whether JARVIS and its server are running |
| `jarvis-cli start` | Starts the server and opens JARVIS. `stop` closes everything and `restart` starts it again. Add `server` or `app` for only one of the two |
| `jarvis-cli power sleep` | Puts the computer to sleep. Also `lock`, `hibernate`, `signout`, `restart` and `shutdown`; these last three ask first, unless you add `--yes` |

`install` and `update` accept `--pre`, for test versions, and `--yes`, to skip the questions. Keys, and which microphone and camera to use, are chosen in the window.

On Windows it is at `%LOCALAPPDATA%\JARVIS\jarvis-cli.exe`, which is not added to the PATH; in PowerShell, `& "$env:LOCALAPPDATA\JARVIS\jarvis-cli.exe" options`. On Linux, with the `.deb`, `jarvis-cli` is enough. The separate Linux file needs `chmod +x` first. The AppImage does not include it: use the separate file.

### On Linux and on ARM

On Linux, Docker Engine and its Compose plugin are enough, and your user must be allowed to use `docker`. The rest works as on Windows, with these differences:

- **Windows of other programs.** JARVIS lists, moves and closes them, and shows them in its **Windows** panel, on any desktop with X11 and on KDE Plasma 6 with Wayland. GNOME, Sway and other desktops with Wayland do not let one program manage the windows of another: there, programs open in their usual place.
- **Keys** are stored in the keyring of your desktop, such as GNOME Keyring or KWallet. Without one, JARVIS says so and does not store them.
- **Hands and gestures** are analysed in the window itself, so they take more of the processor. Without a graphics card, they need up to half a minute to start.
- **Programs** are the ones you have: «abre la calculadora» opens KCalc on KDE and the GNOME calculator on GNOME.

On ARM processors Docker has to emulate the core's container, because Whisper and Piper are not published for them. Nobody has tried it yet.

## Use it

Say “Jarvis” and the order, or type it at the bottom.

The fixed orders below only exist in Spanish. In any other language the AI works out what you ask for and uses the same functions, so it needs a model that supports tools.

| For | Examples |
|---|---|
| Programs and folders, shown large inside JARVIS | «abre el navegador» (open the browser), «abre el correo» (open the mail), «abre descargas» (open downloads), «crea una carpeta llamada Viajes en documentos» (create a folder called Viajes in documents) |
| Any other program | «abre spotify» (open Spotify), «cierra spotify» (close it), «qué programas tengo» (which programs do I have), or in your own words: “install VLC” |
| Files | «busca el archivo factura» (find the file factura), «abre el archivo factura» (open it) |
| Windows | «qué ventanas hay abiertas» (which windows are open), «minimiza la ventana» (minimise the window), «cambia a paint» (switch to Paint), «cierra la ventana» (close the window) |
| Inside a window | «mira la pantalla» (look at the screen), «pulsa Guardar» (press Save), «pulsa Archivo > Guardar» (press File > Save), «escribe hola en la ventana» (type hello in the window), «pulsa Ctrl+S» (press Ctrl+S) |
| Computer | «apaga el ordenador» (shut down), «reinicia el ordenador» (restart), «suspende el ordenador» (sleep), «bloquea la pantalla» (lock the screen), «cancela el apagado» (cancel the shutdown) |
| JARVIS's server | «reinicia el servidor» (restart the server), «para el servidor» (stop the server), «cierra JARVIS» (close JARVIS), «apágate» (turn yourself off: closes everything) |
| Memory | «recuerda que mi hermana se llama Ana» (remember that my sister is called Ana), «qué recuerdas de Ana» (what do you remember about Ana), «olvida Ana» (forget Ana) |
| Tasks | «apunta la tarea comprar pan» (note the task buy bread), «qué tareas tengo» (which tasks do I have) |
| Camera | «activa cámara» (turn on the camera), «qué ves» (what do you see), «desactiva cámara» (turn it off) |
| Internet | «busca en internet el tiempo en Bilbao» (search the web for the weather in Bilbao) |
| Mail | «lee mi correo» (read my mail), «busca correos de Marta» (find mail from Marta) |
| Images | «crea una imagen de un faro de noche» (create an image of a lighthouse at night) |
| Android phone | «mira el móvil» (look at the phone), «abre WhatsApp en el móvil» (open WhatsApp on the phone), «toca Enviar en el móvil» (tap Send on the phone) |
| Interface | «abre el panel de memoria» (open the memory panel), «cierra todos los paneles» (close every panel), «modo privacidad» (privacy mode) |
| Routines | «rutina buenos días» (good morning routine), «todos los días a las 8 lee mi correo» (every day at 8 read my mail), «recuérdame llamar a Ana a las 17:30» (remind me to call Ana at 17:30), «pausa la rutina buenos días» (pause the good morning routine) |
| Agents | «pide a Claude que resuma este proyecto» (ask Claude to summarise this project), «estado de Hermes» (status of Hermes) |
| Conversations | «nueva conversación» (new conversation), «guarda esta conversación» (keep this conversation), «abre la conversación sobre el viaje» (open the conversation about the trip), «qué conversaciones tengo» (which conversations do I have) |
| T3 Code | «pide a T3 Code que revise las pruebas» (ask T3 Code to review the tests), «hilos de T3 Code» (T3 Code threads), «cómo va el hilo pruebas de T3 Code» (how is the thread pruebas going), «dile al hilo pruebas de T3 Code que siga» (tell the thread pruebas to go on) |

Whatever does not fit a fixed order is interpreted by the AI, which can use the same functions.

With the camera on: an open hand opens the menu, a fist closes it, a pinch presses or drags, a moving hand scrolls the active panel, and moving both hands apart or together changes its size.

## Programs

JARVIS opens any installed program by its name. The ones on your list of authorised programs open at once; for the rest it asks first. The **Programs** panel shows them all.

It also installs, updates and removes programs, in that panel or by asking. It uses winget on Windows, and Flatpak or Snap on Linux, whichever you have, always with the exact identifier that a search gives. An order or the AI needs your permission for each one; the buttons of the panel act at once, and removing takes a second press. Installing accepts the terms of the author of the program, and the system may ask for your password. Routines cannot install or remove anything.

## Commands and skills

Type `/` where you give orders and the list appears. These commands are the same in every language and work without any AI. The ones that `jarvis-cli` also has are called the same.

| Commands | What they do |
|---|---|
| `/panel`, `/mode`, `/help` | Open a panel, change the mode, open the help |
| `/options`, `/model`, `/status`, `/update` | See or change the settings and the AI model, see what is running, look for a new version |
| `/new`, `/threads`, `/keep` | Start, find or keep a conversation |
| `/apps` | Search, install, update or remove programs: `/apps search vlc` |
| `/skills`, `/plugins` | Manage your skills and the plugins of your agents |
| `/routines`, `/run`, `/tasks` | Your routines and pending tasks |
| `/power`, `/restart`, `/stop`, `/quit` | The computer, the server and JARVIS itself |

You can also ask the AI for any of this in your own words. It asks for permission before changing a setting. The level of supervision, the engines and addresses your data goes to, keeping every conversation and the voice control of the camera are only changed by hand.

A **skill** is a set of instructions for one kind of task, for example how you like your weekly summary. You create it in the **Skills** panel, open a `SKILL.md` file there, or ask for it: “save a skill that sums up my week in three sentences”. The AI uses it when it fits what you ask, or you type `/` and its name. Only the text of a `SKILL.md` is used: the scripts that may come with it do not run.

The **plugins** of Claude Code, Codex, OpenCode, Gemini CLI, GitHub Copilot CLI, Hermes and OpenClaw are managed in the same panel or by asking: “install the plugin X in Claude Code”. JARVIS uses the commands of each agent, so it can do what that agent offers. They extend the agent, not JARVIS. A plugin is somebody else's code running with your permissions, so JARVIS asks for permission when an order or the AI installs one or turns one on. The buttons of the panel act at once.

## Routines and automations

A routine is a list of orders, the same ones you would say aloud, one per line. Besides, «di...» (say...) reads a text aloud and «espera 10 segundos» (wait 10 seconds) makes a pause. You create them in the **Routines** panel or by speaking, and they start:

- when you ask;
- at a time, on a single day or on the days of the week you choose;
- every so many minutes;
- when JARVIS opens;
- when mail arrives, if you have connected your account (it is checked every five minutes);
- when a program's window opens.

They only work while JARVIS is open, and the times that pass while it is closed are not made up for. In the same panel you can make it open when you sign in. Each routine can have its own level of supervision.

## Supervision

In the **Supervision** panel you decide when it has to ask you for permission. The “Permissions” indicator at the top always shows the level.

| Level | What happens |
|---|---|
| Ask for everything | Asks before every function, even the harmless ones |
| Ask for some things only | The factory level. Asks before deleting, closing windows, forgetting, giving work to an agent, sending messages, touching the phone, pressing or typing in a window, turning off the computer or stopping the server. You can change it function by function |
| Accept everything | Never asks |

With “Accept everything”, a misunderstanding by the AI or a malicious text in an email or a web page can delete files or send messages before you see it. The level is changed in the panel or, with a confirmation in a terminal, with `jarvis-cli`: neither the voice nor the AI can do it. What you press yourself in a panel is done without asking.

## Settings

**Settings** has the most common ones. **All settings** has every one of them, with a search box, a filter to see only those you have changed and a button to return each one to its factory value.

- **Language**: Spanish, English, Basque, Galician and Catalan. The factory voice speaks Spanish; there are others in **Local models**.
- **Look**: dark, light or the system's, and any colour you like. Orange is kept for when JARVIS is attending to you: listening, working or asking.

The **Help** panel answers the most common questions and the **Tutorials** guide you through three first uses.

## Your data

The **Your data** panel has your statistics, the system permissions and the privacy policy, and lets you export a copy, import it and delete everything. Keys are not included in the copy. JARVIS sends statistics to nobody: [what it stores and what leaves your computer](PRIVACY.md).

## New versions

JARVIS can tell you when there is a new version and show what it brings. It asks GitHub once a day at most, and only if you accept. It does not download or install anything: you decide.

Versions are named by year, month and number within the month, like `2026.12.1`. Those ending in `-nightly.1` are for testing.

## Connections

All of them are optional and are set up in the **Connections** panel, except the search, which comes ready.

| Connection | What it needs | Limits |
|---|---|---|
| Web search | Nothing. It uses SearXNG, in its own container | Gives titles, summaries and addresses; it does not open the pages |
| Mail | IMAP server and an app password | Only reads the inbox. Outlook.com does not accept passwords and does not work |
| Images | A key for OpenAI, Gemini or xAI | Paid. They are saved in the `JARVIS` folder inside your Pictures folder |
| Using other windows | Windows, or Linux with X11 or Wayland. On Wayland, the desktop asks for permission to use the keyboard | Uses the names that each program gives its buttons: games and programs that draw their own do not give them. It does not type passwords, or use terminals or programs opened as administrator |
| Android phone | `adb` on the computer and USB debugging turned on | Only types text without accents. Does not work with iPhone |
| ElevenLabs voice | A key and credits | Off by default. If it fails, JARVIS says so and goes on with Piper |

## Local models

The **Local models** panel changes what runs on your computer, without restarting anything:

- **Intelligence**: the models you have in Ollama, LM Studio, llama.cpp and vLLM, together. Those of Ollama are downloaded and deleted from there. If one does not support tools, the panel says so: it can chat, but not use JARVIS's functions.
- **Hearing**: four sizes of Whisper, from 32 to 574 MB.
- **Voice**: Piper voices in Spanish, Catalan and English. There is none in Basque or Galician that works with this version of Piper.

`jarvis-cli options` chooses among the ones already downloaded.

## Other AI engines

In **Artificial intelligence** you can change the engine. On your computer: Ollama, LM Studio, llama.cpp and vLLM. External, with your own key: Claude, OpenAI, Gemini, OpenRouter, Groq, Mistral, DeepSeek, xAI and any server compatible with OpenAI. With **Claude Code (your session)** or **Codex (your session)** the brain is the program you already have installed, with no separate key; it is slower and cannot use JARVIS's functions, although the fixed orders still work.

An external engine receives the conversation, the related memories and the results of the functions it uses, and is usually paid. The key is stored in the Windows Credential Manager, or in the keyring of your desktop on Linux, and is only sent to the server you typed it for. The default Claude model, Claude Opus 5.6, requires Anthropic to keep the data for 30 days.

## Hermes and Moltbot

Moltbot is now called OpenClaw; JARVIS understands both names. With Hermes Agent or OpenClaw installed you can:

- **Use them as the engine.** Hermes: `API_SERVER_ENABLED=true` and `API_SERVER_KEY` in `~/.hermes/.env`, and `hermes gateway`. OpenClaw: turn on `gateway.http.endpoints.chatCompletions.enabled`. Paste the key or the token in the panel.
- **Give them tasks** and check their status, skills and scheduled tasks (and the message destinations, in Hermes) from the **Agents** panel or by speaking.
- **Send messages** through the channels they have connected: Telegram, WhatsApp, Discord, Slack...

Hermes and OpenClaw apply their own permissions. What you set up in them prevails over JARVIS's switch.

## Claude Code, Codex and other agents

JARVIS detects the ones you have installed and signed in to: Claude Code, Codex, OpenCode, Gemini CLI, GitHub Copilot CLI, Aider and Grok CLI. They work in the folder you choose in the **Agents** panel (by default, `JARVIS` in your home folder) and start in read-only mode. The switch “They may change files in their working folder” lets them write.

## Threads

The **Threads** panel gathers your conversations with JARVIS and the threads of T3 Code.

Each conversation is a separate thread: the AI only remembers what was said in the open one. They are forgotten when JARVIS opens again, except those you mark with **Keep**. If you would rather save them all, turn on “Keep every conversation on the disk” in All settings.

With [T3 Code](https://t3.codes) installed and open, the panel shows the threads of the agents' working folder, how they are going and their messages. From there you can answer, start a new one or open it in T3 Code. The work goes on in T3 Code even if you close JARVIS. The first time, JARVIS adds that folder to T3 Code as a project, and T3 Code needs a default model in its settings. The permissions are those of T3 Code: it can change files without asking, even if JARVIS's switch is off.

## Save context with Headroom

Optional. With Python installed: `pip install "headroom-ai[proxy]"` and `headroom proxy --port 8787`. Type `http://localhost:8787` in **Settings > Compression with Headroom**. Long results are compressed while keeping errors and unusual data. If the service does not answer, JARVIS shortens them and goes on.

## Development

It needs Node 24, Rust and Docker. On Windows, also the C++ tools of Visual Studio.

```
npm ci
npm run setup      # downloads MediaPipe
npm run dev        # opens the application and starts the containers
npm test           # tests; after node infra/engines.mjs, also with the real Whisper and Piper
npm run build && cargo test --manifest-path src-tauri/Cargo.toml
npm run e2e        # drives the whole interface in Chrome, with the real core; the voice part needs node infra/engines.mjs first
npm run dist       # installer, in src-tauri/target/release/bundle/nsis
```

The architecture, the decisions and **what has been tested and what has not** are in [docs/TECNICA.md](docs/TECNICA.md). If you want to help, read [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Security problems, in private: [SECURITY.md](SECURITY.md).

## Code signing policy

The installers are not signed yet. The project will ask for SignPath's free signature for open source software once it has published its first version. If it is granted: Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- Committers and reviewers: [ChoiceZero](https://github.com/ChoiceZero)
- Approvers: [ChoiceZero](https://github.com/ChoiceZero)
- Privacy policy: [PRIVACY.md](PRIVACY.md)

Only normal versions, made by GitHub Actions from this repository, will be signed. Test versions will not.

## Licence

[GPL-3.0-or-later](LICENSE): you can use it, change it and share it, and what you publish from it has to be free software too. What JARVIS uses from other projects is in [THIRD_PARTY.md](THIRD_PARTY.md), and the full texts are in the **About** panel.

## Support the project

JARVIS is free. If it is useful to you, you can support it on [GitHub Sponsors](https://github.com/sponsors/ChoiceZero) or [Buy Me a Coffee](https://buymeacoffee.com/choicezero).

## Contributors

- [ChoiceZero](https://github.com/ChoiceZero)
- [markel2547](https://github.com/markel2547)

Made with ❤️ in the Basque Country, Spain
