<div align="center">

<img src="banner.png" alt="WhatsApp Auto-Responder Banner" width="100%" />

<br />

<img src="icon.png" alt="WhatsApp Auto-Responder Icon" width="96" height="96" />

# WhatsApp Auto-Responder for Chattree

**Intelligent automatic replies for WhatsApp and WhatsApp Business powered by Chattree AI, your `systempromt` note, per-contact conversation memory, configurable schedules, natural language control, 3-language support (ES / EN / FR), and native Flutter UI cards.**

[![Version](https://img.shields.io/badge/version-3.3.1-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://github.com/Ponce5/chattree-whatsapp-auto-responder/releases)
[![Chattree Plugin](https://img.shields.io/badge/Chattree-Plugin%20WASM-0F172A?style=for-the-badge&logo=webassembly&logoColor=25D366)](https://chattree.chat)
[![Android](https://img.shields.io/badge/Android-RemoteInput-3DDC84?style=for-the-badge&logo=android&logoColor=white)](#architecture-and-flow)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

[Installation](#installation) •
[Key Features](#key-features) •
[AI Prompt Setup](#ai-prompt-setup-systempromt-note) •
[Commands](#available-commands) •
[Architecture](#architecture-and-flow) •
[Development](#build-and-development)

</div>

---

## Key Features

| Capability | Description |
| :--- | :--- |
| **Dual Mode: AI or Preset Message** | Choose between replying with **Chattree AI** (using your `systempromt` note) or sending a customizable **fixed preset message** instantly. |
| **Configurable Schedules** | Keep auto-replies active **always (24/7)** or restrict them to a specific time window (for example, `9:00 AM - 6:00 PM` or overnight `8:00 PM - 8:00 AM`). |
| **Natural Language Control** | Besides direct commands and quick buttons, you can type natural instructions after `/autoreply` (for example, `/autoreply reply from 9am to 6pm saying I am in a meeting`). |
| **Automatic 3-Language Support (ES / EN / FR)** | All Flutter cards, badges, buttons, status messages, and default fallback replies automatically adapt to the language selected in Chattree. |
| **Live Prompt from Chattree Notes** | Dynamically reads your **`systempromt`** (or `systemprompt`) note in Chattree and caches it locally so replies match your tone, rules, and instructions. |
| **Per-Contact Memory** | Stores recent conversation history independently for each contact to keep replies coherent without mixing chats. |
| **Reliable Anti-Loop Deduplication** | Confirms deduplication only after a successful reply and uses a circular buffer (`replied_ring`) to prevent duplicate messages without exhausting private storage limits. |
| **WhatsApp & WhatsApp Business Isolation** | Strictly scoped to repliable notifications from `com.whatsapp` and `com.whatsapp.w4b`, ignoring your own messages, group summaries, and ongoing notifications. |
| **Native Flutter UI Cards** | Main dashboard (`/autoreply`), settings and schedules panel (`/autoreply config`), and statistics view (`/autoreply stats`) with clean stacked layouts and quick action buttons. |

---

## Installation

### Option 1: From the Chattree Marketplace (Recommended)
1. Open **Chattree** on your Android device.
2. Go to the **Plugin Marketplace**.
3. Search for **WhatsApp Auto-Responder** and tap **Install**.
4. Grant **Notification Access** permission when prompted by Chattree.

### Option 2: Manual Installation (`.chattree-plugin`)
1. Download `com.autoreply.whatsapp-v3.3.1.chattree-plugin` from [Releases](https://github.com/Ponce5/chattree-whatsapp-auto-responder/releases/latest).
2. In **Chattree**, go to **Settings → Plugins → Import plugin** and select the downloaded file.

---

## AI Prompt Setup (`systempromt` Note)

To customize how Chattree AI replies to your WhatsApp contacts:

1. Create a note in **Chattree** with the exact title **`systempromt`** *(or `systemprompt` as fallback)*.
2. Write the behavior, tone, schedule, or rules you want your assistant to follow. Example:

```text
You are Victor's personal assistant on WhatsApp.
Reply politely, concisely, and naturally.
If someone asks about availability, let them know I am currently busy and will get back to them soon.
Do not invent appointments or prices.
```

> **Note:** If the note does not exist yet or AI fails after the automatic retry, the plugin safely falls back to your configured preset message.

---

## Available Commands

Control the plugin directly from Chattree chat using `/autoreply` (or aliases `/wa-reply` and `/autoresponder`):

| Command | Action |
| :--- | :--- |
| `/autoreply` | Opens the **Main Flutter Dashboard** displaying replies sent, active mode, schedule, preset message, AI model, last contact, last reply, and status. |
| `/autoreply config` | Opens the **Settings & Schedule Card** with quick buttons for AI/Preset mode and schedule presets (`Always 24/7`, `Work 9am - 6pm`, `Night 8pm - 8am`). |
| `/autoreply mode ai` | Switches to **AI Reply** mode (using the `systempromt` note). |
| `/autoreply mode preset` | Switches to **Preset Message** mode (sends your fixed message without calling AI). |
| `/autoreply msg <text>` | Sets your custom **preset message** (e.g., `/autoreply msg I am in a meeting, I will reply soon.`). |
| `/autoreply schedule always` | Sets auto-replies to be **always active (24/7)**. |
| `/autoreply schedule <start> <end>` | Restricts replies (both AI and preset) to a custom time window (e.g., `/autoreply schedule 09:00 18:00` or `/autoreply schedule 9am 6pm`). |
| `/autoreply <natural instruction>` | Uses AI to interpret free-form instructions in English, Spanish, or French (e.g., `/autoreply reply from 9am to 6pm saying I am busy`). |
| `/autoreply stats` | Displays the **Statistics Card** with total replies, AI usage ratio, and top contacts. |
| `/autoreply pause` / `resume` | Temporarily pauses or resumes automatic replies. |
| `/autoreply test` | Runs a manual test against the latest active WhatsApp notification in your status bar. |
| `/autoreply reset` / `clear` | Resets diagnostic counters (`reset`) or clears per-contact conversation memory and stats (`clear`). |

---

## Architecture and Flow

```mermaid
flowchart LR
    A["WhatsApp / WA Business Notification"] --> B["Package Filter & Anti-Loop Check"]
    B --> C["Schedule Window Verification"]
    C --> D["AI Mode (systempromt + Memory) or Preset Mode"]
    D --> E["Native Reply via Android RemoteInput"]
    E --> F["Record in replied_ring & Statistics"]
```

### Android Lifecycle Behavior

- **Foreground (App open):** ✅ Replies immediately.
- **Background (App minimized):** ✅ Replies in real time while the Chattree process remains active in memory.
- **App Closed (Process terminated):** ❌ Does not reply, as Android requires Chattree's Flutter / WASM engine to be running to dispatch notification events to plugins.

---

## Declared Permissions and Capabilities

This plugin runs in an isolated **WebAssembly (WASM)** sandbox with strict memory and execution budgets, declaring only the required capabilities:

- `notifications.read`, `notifications.reply`, `notifications.query`, `notifications.action` *(restricted to `com.whatsapp` and `com.whatsapp.w4b`)*
- `chattree.notes.search`, `chattree.notes.read` *(to read `systempromt`)*
- `chattree.context.read` *(to read the device local clock for schedule checks)*
- `ai.context` *(for AI replies and natural language command parsing)*
- `storage.private` *(for per-contact memory, prompt cache, settings, stats, and deduplication)*
- `ui.components`, `ui.render` *(for interactive Flutter cards)*

---

## Build and Development

Written in **AssemblyScript** and compiled to **WebAssembly (`.wasm`)**.

```bash
# 1. Install dependencies
npm install

# 2. Compile AssemblyScript to WASM and sync wasmSha256
npm run build

# 3. Package the distributable .chattree-plugin archive
npm run package
```

---

## Recent Changelog (`v3.3.0`)

- ✅ **Automatic 3-language support (ES / EN / FR):** all Flutter cards, badges, buttons, diagnostics, and default fallback messages adapt to the language selected in Chattree.
- ✅ **Natural language control with AI:** configure modes, custom messages, and schedules naturally after `/autoreply`.
- ✅ **Improved schedule presets:** `Always (24/7)`, `Work (9am - 6pm)`, and `Night (8pm - 8am)` inside `/autoreply config`.
- ✅ **Stacked Flutter dashboard layout:** `Replies sent` stays on the top row while all other details display with title on top and value below.

---

## License

Distributed under the **MIT** License. See [LICENSE](LICENSE) for details.

<div align="center">
  <sub>Made with 💚 for the <strong>Chattree</strong> ecosystem</sub>
</div>
