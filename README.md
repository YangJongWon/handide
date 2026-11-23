<div align="center">

# handide

**Your real VS Code, on your phone.**

Run `handide` in any folder, scan the QR code, and code from your phone —<br>
with your own VS Code, your extensions and your AI agents. Not a fork, not a cloud IDE.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node.js 20+](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![VS Code 1.100+](https://img.shields.io/badge/VS%20Code-%E2%89%A51.100-007ACC?logo=visualstudiocode&logoColor=white)
![Android · iPhone](https://img.shields.io/badge/phone-Android%20%C2%B7%20iPhone-555)

**English** · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

<br>

<table>
  <tr>
    <td align="center"><img src="docs/editor.png" width="170" alt="Full-screen editor"><br><sub><b>Code</b>, edge to edge</sub></td>
    <td align="center"><img src="docs/menu.png" width="170" alt="Menu sheet"><br><sub><b>Menu</b> from the floating button</sub></td>
    <td align="center"><img src="docs/drawer.png" width="170" alt="File drawer"><br><sub><b>Files</b> drawer</sub></td>
    <td align="center"><img src="docs/terminal-dock.png" width="170" alt="Terminal drawer"><br><sub><b>Terminal</b> drawer</sub></td>
    <td align="center"><img src="docs/ai.png" width="170" alt="AI chat"><br><sub><b>AI</b> chat</sub></td>
  </tr>
</table>

</div>

## Why handide

- **It's your VS Code.** handide serves the VS Code installed on your PC (`code serve-web`) and adds a touch layer on top. The extensions you installed in desktop VS Code and Cursor (Claude Code, Codex, …) are linked in, not copied.
- **Made for a phone, not squeezed onto one.** One screen: the code. Files, terminal and AI slide in as drawers; accessory keys (Esc, Tab, Ctrl, arrows) appear only while the keyboard is up; Korean and other IMEs work through a native input sheet.
- **Your files stay on your PC.** Nothing is uploaded anywhere. The phone is just a screen.
- **Works away from home.** One command sets up a fixed HTTPS address that works on mobile data, for your own devices only (or, if you choose, a public link with nothing to install on the phone).

## Quick start

**Windows, one click:** download **handide-setup-<version>.exe** from [Releases](https://github.com/YangJongWon/handide/releases/latest) and run it. It brings its own Node.js, installs VS Code if it is missing, adds a Start menu shortcut and **Open on phone (handide)** to the folder right-click menu, and on its last page sets up access from anywhere (Tailscale; you only sign in). Windows may show *Windows protected your PC* the first time, since the installer is not code-signed yet: *More info* → *Run anyway*.

Or with npm, on any OS:

> Requires **VS Code** 1.100+ and **Node.js** 20+ on the PC.

**1. Install**

```sh
npm install -g github:YangJongWon/handide
```

**2. Run it in a project folder**

```sh
cd ~/my-project
handide
```

**3. Set up Tailscale.** Run `handide remote` for the normal installation and sign-in, then start `handide`. No administrator API key or host-tag registration is needed. `handide remote setup` is also available; inspect the connection with `handide remote status`. [Connection commands](docs/tailscale-app-addresses.md)

Turn on Tailscale on the phone with the same account, then use the **handide · Tailscale** link or QR. The default main address is `https://<pc>.<tailnet>.ts.net`.

`localhost` is a PC-only setup address. To display a larger QR code on the PC, open `http://localhost:9000/__handide/connect`.

Only the same-Wi-Fi LAN fallback uses a self-signed certificate and may show a certificate warning. Tailscale HTTPS uses a valid certificate.

<details>
<summary>Certificate warning, step by step</summary>

- **Android Chrome**: *Advanced* → *Proceed to …*
- **iPhone Safari**: *Show Details* → *visit this website* → *Visit Website*

Why HTTPS at all: VS Code only connects from a browser *secure context* (HTTPS or localhost). Plain `http://192.168.x.x` would load the page and then never connect.

</details>

## Use it away from home

```sh
handide remote   # once
```

It installs [Tailscale](https://tailscale.com) on the PC and opens the browser to sign in (Google, Microsoft, GitHub or Apple account). From then on, `handide` prints a **fixed** `https://<your-pc>.<tailnet>.ts.net` link that works at home and on mobile data, with a valid certificate, that **only your own devices** can reach: sign in to the Tailscale app on the phone with the same account. Bookmark it once.

Nothing to install on the phone instead: `handide remote --public`. The link then works from the whole internet, and the token in it is its only lock.

| Mode | Command | Phone needs | Address | Who can reach it |
|---|---|---|---|---|
| **Own devices only** (default) | `handide` | Tailscale app, same account | fixed | only your tailnet devices |
| Public link | `handide --public` | nothing | fixed | anyone with the link + token |
| No account at all | `handide --cloudflare` | nothing | new on every run | anyone with the link + token |
| LAN only | `handide --no-remote` | same Wi-Fi | LAN IP | your network |

`handide remote` or `handide remote --public` saves the choice in `~/.handide/remote`; the options above override it for one run. Installs from before 0.5 keep the public link they had until `handide remote` is run.

> [!IMPORTANT]
> The link contains an access token (kept in `~/.handide/token`) that unlocks your VS Code, including its terminal. Treat it like a password. `handide --new-token` replaces it; old links stop working.

## Several PCs from one phone

Run handide on each PC. PCs signed in to Tailscale with the same account (`handide remote`) find each other by themselves: nothing to copy. Each PC hands its access token only to devices of that same account.

Other PCs (e.g. only on the same Wi-Fi) are told about once each, on the PC your phone opens:

```sh
# on the other PC (e.g. a laptop): run handide as usual and copy the link it prints
handide

# on the PC the phone opens
handide devices add laptop "https://192.168.0.12:9000/?tkn=..."
```

The menu on the phone then shows a **PCs** row: tap one to open that PC's VS Code, with its own folder, terminals and extensions. A PC with its own Tailscale link opens at that address, so it keeps working while the others are off, and the phone keeps their links: when the PC a link belongs to does not answer, or answers only with an error, the page opens another PC that is on. A PC without one is relayed by the PC the phone opened (same Wi-Fi, or a Tailscale address).

- `handide devices` lists them with their online state, `handide devices remove laptop` removes one.
- Every PC keeps its own access token and checks it. A self-signed certificate is pinned when the PC is added; if it changes (a new IP address), add the PC again with its new link.
- Use the same handide version on every PC.
- Run `handide service install [folder] [options]` once on every PC: handide then starts at logon and again whenever it exits or its editor server stops answering, so one PC down never stops the rest (`handide service status`, `handide service uninstall`).

**Every PC's code, from any PC.** Each handide shares the folder it serves with the other PCs (to its own access token) and lists theirs, read-only, under **Other PCs** in the Files panel (not as workspace folders, which extensions such as Codex take for local paths). Nothing is copied ahead of time: a folder is listed when you expand it and a file is fetched when you open it, and the owning PC pushes the paths that change, so a large project costs nothing until you look at it. **handide: Search Other PCs** searches them, on each PC (the editor's own search covers this PC's folder). Agents in a terminal run `handide-peer <PC> ls|cat|grep <...>` (also in `$HANDIDE_PEER`); a search stops after 20 s with what it found. A PC that is off shows nothing until it is back. Changes are made on the PC that owns the project.

**In your desktop VS Code or Cursor too.** Run `handide desktop` once on the PC whose editor you use: it adds a **PCs** button to the status bar ("handide: Open Project on Another PC"), which opens a folder of another PC in a new window through Remote - SSH, so it runs on that PC (its git, terminals, language servers and agents). Run `handide ssh` once on each PC to be opened (it turns on the SSH server, with administrator rights). Keys and host keys are exchanged between your PCs by handide; nothing to copy. To run a project on the PC in front of you instead (another OS, another toolchain), click the PC name in the status bar: **Run on this PC** moves it to a working copy here (~/handide-copies/<pc>/<project>) and back again, in the same window with the same files open. With git, uncommitted and new files come along, and nothing is dropped: edits made on the side you left are stashed, commits made there meanwhile get a handide-backup/ branch.

**One link, whichever PC is on.** Open each PC once through its `ts.net` link. After that, when the PC a link belongs to is off, the page opens another PC that is on instead. This needs the trusted `ts.net` certificate; it does not work with the self-signed LAN link.

## The PC's windows on the phone (handremote)

[handremote](https://github.com/YangJongWon/handremote), a separate project, lists the PC's open windows, widgets, tray icons and servers, and opens a tapped window laid out again at the phone's size (not a shrunken desktop), to tap and type in. When it runs on the same PC, handide's menu gets a **PC** tile that opens it through handide's own address and token; its web apps open in handide's preview. Without handremote the tile does not show. Behind a public link (`--public`, `--cloudflare`) handremote keeps its SYSTEM helper (lock screen, UAC prompts) off.

## The phone layout

```
┌─────────────────────────────────┐
│  code, full screen              │   no tabs, no side bars: only the code
│                           (◉)   │   floating button → menu (drag it anywhere)
├──── ⌄ Terminal ═══ ＋ 🗑 ────────┤   terminal drawer from the bottom
└ ☰ Esc ⇥ Ctrl ← ↑ ↓ → ↶ 가 ⌄     ┘   accessory keys, only while typing
```

| | How to open | How to close |
|---|---|---|
| **Menu** | tap the floating button (or ☰ on the keys) | swipe down, tap outside |
| **Files** | menu → Files, or swipe from the left edge | swipe left, tap outside |
| **Terminal** | menu → Terminal | swipe the bar down, or ⌄ |
| **AI · extensions** | menu → AI·확장, or swipe from the right edge | swipe right, or › |

- The menu shows the active file (tap it for quick open) and tiles for Files, Terminal, AI, Find file, Command palette, Save, Undo and Redo. A dot on the floating button means unsaved changes.
- The file drawer makes new files and folders (in the folder you opened last; names like `src/app.js` work) and can switch to any folder on the PC (folder button).
- The terminal bar's paste button sends the clipboard to the shell (phones have no paste inside the terminal).
- **Managing extensions**: in the AI·extensions list, "확장 관리" lists every installed extension, disabled ones included; tap one for its details page (enable/disable, uninstall, settings), or "확장 설치" to search the marketplace.
- **가** opens a native text box, so any IME (Korean, Japanese, …) types into the editor at the cursor.
- **The AI·extensions drawer shows any extension's views**: agents (Claude Code, Codex, VS Code's Chat…) and extensions that normally sit in the primary side bar or the panel. Tap the name in the bar to pick one; its own buttons (new chat, history, refresh) stay next to it. VS Code has no full-screen primary side bar, so those views are moved into the secondary side bar while shown, and moved back when you pick another.
- **🎤 in the AI bar**: talk to the agent. Speech is recognized by the phone's browser (Chrome: Google, Safari: Apple) and typed into VS Code's chat input; for extension agents the text is copied, to paste into their input. Tap the mic again or the transcript to stop. The language follows the phone (`"voiceLang": "en-US"` in the config overrides it).
- Word wrap on, no minimap, autosave after 1.5 s.

## Extension picker order

In the AI extension picker, drag the handle on the left of a row to change its order. Stable view IDs are saved in `agent-order.json` in the PC's handide data directory and cached in the browser, so the order survives sessions, reconnects and server restarts. Hidden views retain their positions when shown again.

## Export and email notification history

Open the floating menu → Settings → **Notification history** to export all retained entries (up to 100) as a UTF-8 `.txt` file, including timestamps and full text. Save a **Recipient email** to reuse it next time.

To send the file, open **Sender account** and enter your mail service's SMTP server, port, connection security, sender address, username and password or app password. **Email file** sends the same report format as an attachment to that single recipient.

Sender settings stay in `notification-mail.json` in the running PC's handide data directory. The saved password is never returned to the browser; leave the password field blank when editing to retain it. The recipient address is saved in the browser.

## Customize

`~/.handide/layer.config.json` (created on first run; reload the page to apply):

```json
{
  "menu": ["files", "terminal", "ai", "quickOpen", "palette", "save", "undo", "redo"],
  "accessoryKeys": ["esc", "tab", "ctrl", "left", "up", "down", "right", "undo", "input"],
  "breakpoint": 900,
  "companion": { "mode": "extension" }
}
```

<details>
<summary>All options</summary>

- `menu` can also hold `find`.
- `accessoryKeys` can also hold `alt`, `shift`, `home`, `end`, `redo`, `save`, `find`, `quickOpen` and `palette` (☰ is always first).
- `breakpoint`: screens narrower than this get the phone layout.
- `companion.mode: "builtin"` runs without the companion extension (VS Code's default shortcuts; views open but not in the phone layout, and the drawer can't open files).
- `workspaceTrust: true` brings back VS Code's workspace trust prompt. handide turns it off because Restricted Mode disables every extension, the companion and your agents included, and the prompt would return in every new browser; the access token guards the server.
- `importExtensions: false` stops linking the desktop extensions (from `~/.vscode/extensions` and `~/.cursor/extensions`, newest version of each). Linked extensions are pinned: they are updated by the desktop editor, never by handide.
- `workspaceTrust: true` turns VS Code's workspace trust back on. handide turns it off because Restricted Mode disables every extension (the phone layout and the agents included) and asks again in every new browser; the access token already guards the server.
- The phone's VS Code settings live in `~/.handide/data/Machine/settings.json`, separate from your desktop settings.

</details>

<details>
<summary>Command-line options</summary>

```
handide [folder] [options]       folder defaults to the current directory
handide remote [--public]        one-time setup for access away from home (--public: no app on the phone)
handide devices add <name> <link>  add another PC (the link it prints); switch in the phone menu
handide devices [remove <name>]    list them, or remove one
handide service install [folder] [options]  start at logon and again whenever it exits
handide service [status|uninstall]

  --private          away-from-home link only for your tailnet devices (default)
  --public           away-from-home link open to the whole internet, guarded by the token
  --cloudflare       away-from-home link without any account (new address each run)
  --no-remote        LAN only
  --local            this PC only (http://localhost), no LAN, no certificate
  --port <n>         port (default 9000)
  --new-token        issue a new access token
  --editor <path>    editor CLI with serve-web (default: auto-detect VS Code)
  --cert/--key       your own HTTPS certificate
  --reset-profile    restore handide's default mobile settings
```

`handide --help` lists everything. Android over USB: `handide --local`, then `adb reverse tcp:9000 tcp:9000` and open `http://localhost:9000/?tkn=<token>` on the phone.

</details>

## How it works

```mermaid
flowchart LR
  phone["📱 Phone browser"] -- "HTTPS (LAN, Tailscale or Cloudflare)" --> proxy
  subgraph pc["Your PC"]
    proxy["handide proxy<br/>injects the touch layer"] --> serve["code serve-web<br/>127.0.0.1 only"]
    serve --> vscode["Your VS Code<br/>+ extensions"]
    proxy <-. "command bridge" .-> ext["companion extension"]
  end
```

- `code serve-web` is VS Code's own "run in a browser" feature. handide never modifies VS Code or your desktop settings; the phone gets its own profile in `~/.handide`.
- The touch layer (`layer/`) is plain JS and CSS injected into the page. Every dependency on VS Code's DOM is listed in `layer/selectors.json`, so an update that moves something is a one-line fix.
- The companion extension (`extension/`) runs official VS Code commands for the layer (open a file, switch folder, show a view).

## What is supported

| | |
|---|---|
| PC | **Windows 10/11**: installer and desktop extension, checked in CI. macOS and Linux run from source (`npm i -g`) and are not checked in CI. |
| Editor | **VS Code** stable (Insiders works too). Cursor, Windsurf and other forks cannot serve a web UI; install VS Code next to them. |
| VS Code on the phone | Exactly the build in `layer/selectors.json` → `testedWith`, whatever the desktop VS Code's version: serve-web downloads it once. A newer VS Code reaches the phone with a handide release, after it passed the checks. `"editorServer": "latest"` in your layout config opts out. |
| Android | **Chrome**: every release passes the full check in Pixel 7 emulation. |
| iPhone | **Safari**, partly: the layout passes in WebKit emulation (iPhone 14). The software keyboard, certificates and network changes of a physical iPhone are not covered by any check. |

## When something goes wrong

| What you see | What it means | What to do |
|---|---|---|
| Plain VS Code on the phone with a brown banner | The VS Code it serves changed something the layer relies on, so the layer turned itself off on that phone. The PC's log says what. | Update handide. Contributors: `npm run check`, then the mobilize-editor skill. |
| "editor server not reachable yet" | The editor server is starting, or downloading the pinned VS Code once. | Wait a minute. handide restarts it by itself when it stops answering. |
| The link from anywhere does not open on the phone | By default only devices signed in to your tailnet reach it. | Turn on the Tailscale app on the phone, signed in with the same account as the PC. Or `handide remote --public`. |
| Certificate warning on a LAN address | handide made the certificate for this PC. | Android Chrome: *Advanced* → *Proceed*. iPhone Safari: *Show Details* → *visit this website*. |
| A link or QR code got out | Whoever has it can use this PC. | `handide --new-token` (or *Replace access token* in the desktop panel): every link handed out so far stops working. |

## FAQ

<details>
<summary><b>Does it work with Cursor or other VS Code forks?</b></summary>

The host has to be VS Code, because forks don't ship `serve-web`. You can keep using Cursor on the desktop and install VS Code next to it for handide.

</details>

<details>
<summary><b>The phone shows "Restricted Mode" or the layout looks like desktop VS Code.</b></summary>

handide turns workspace trust off, so this only happens with `"workspaceTrust": true` in the config. Then tap **Trust** for the folder: until then VS Code keeps all extensions off, including handide's companion. The "신뢰 설정" (trust settings) button in the notice at the top opens the trust screen.

</details>

<details>
<summary><b>The phone can't connect on Wi-Fi.</b></summary>

Check that the phone and PC are on the same network and that the firewall allows port 9000. Or skip the LAN entirely: `handide remote` once, then use the Tailscale link.

</details>

<details>
<summary><b>Is the public link safe?</b></summary>

Without the token in the link, VS Code answers 403 and the connect page is only served to the PC itself. The token is long and random, so it can't be guessed, but anyone who *has* the link can use your PC's terminal. Keep it private. The default (no `--public`) is reachable only by your own Tailscale devices, so a leaked link alone is not enough.

</details>

## For contributors

```sh
git clone https://github.com/YangJongWon/handide.git && cd handide
npm install && npm link
npm run check                  # Chromium: Pixel 7 + iPhone 14 device emulation
npm run check -- --browser webkit --devices "iPhone 14" # WebKit engine check
npm run check -- --android     # real Chrome on an emulator or USB phone
```

The Windows installer: `npm run installer` (needs [Inno Setup 6](https://jrsoftware.org/isinfo.php)) writes `installer/out/handide-setup-<version>.exe`. Pushing a `v*` tag builds it on GitHub Actions and attaches it to the release.

Each check run uses a fresh private data dir and sample workspace under `check-output/run-*/` and writes a screenshot per step. The latest summary is `check-output/report.json`; each run also keeps its own report. `node .claude/skills/mobilize-editor/scripts/screenshots.mjs` retakes the screenshots above.

The repo includes a Claude Code skill (`.claude/skills/mobilize-editor`): open the repo in Claude Code and ask it to set up handide, re-verify it after a VS Code update, fix what an update broke, or change your layout.

<details>
<summary>Verification status and known limitations</summary>

The layer's recorded test target is VS Code CLI 1.138.0 on Windows. Check `check-output/report.json` for the latest local result, browser version and skipped checks. Device presets use Chromium by default; `--browser webkit` runs Playwright's WebKit engine. Neither emulates a physical iPhone's keyboard, certificates or network transitions. Native swipe injection is unavailable in the WebKit runner and is reported as skipped, not passed. Real-device and remote-network behavior need separate checks. Earlier builtin-mode checks recorded an intermittent iPhone-layout failure.

- A few layout commands the companion uses are internal to VS Code. `npm run compat` flags untested versions and `npm run check` confirms them.
- `serve-web` can download a newer VS Code web server than your desktop version, so the phone may run a newer VS Code than the one you tested with.
- A phone browser in the background drops its connection. On Windows the editor server ends the extension host as soon as that happens (`renderer closed the socket` in its log), so the proxy keeps the editor server's end of each extension host connection open (`proxy/sessions.mjs`, up to 3 h, `HANDIDE_SESSION_HOLD_MS`) and joins the page to it again when it reconnects: agents keep working while the phone is away and the page shows their progress when it is back. When the browser discarded the page instead, the new page shows Claude Code's work from the old one and opens that conversation when it is done. Checked in Chromium with closed and with stalled (half-open) connections, and with a page discarded and opened again; WebKit engine checks do not test the iOS lifecycle.

</details>

## License

[MIT](LICENSE)
