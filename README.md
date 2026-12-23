# Omarchy Menu Omni

Built on [basecamp/omarchy](https://github.com/basecamp/omarchy),
[dzhibas/omarchy.dzhibas.menu](https://github.com/dzhibas/omarchy.dzhibas.menu)
and [jesseburlamaque/omarchy-find](https://github.com/jesseburlamaque/omarchy-find).
MIT; attribution and license notices are in [LICENSE](LICENSE).

A unified launcher for Omarchy: applications, system actions, files, folders,
instant answers and AI in one keyboard-driven menu.

![Omni application grid](preview.png)

https://github.com/user-attachments/assets/51d2cada-dd4d-4596-9a6c-2e71191caf62

[More screenshots](docs/media/README.md) ·
[Built-in answer reference](docs/answers.md)

## Open and navigate

`Super+Space` opens the compact search prompt. Start typing, click a tab, use
Tab / Shift+Tab (or Ctrl+Tab) to cycle, or Ctrl+1…7 to select a visible tab by
position (hold Ctrl alone and each tab shows its number). Tab switches tabs only when no [answer form](#instant-answers) is on
the line.
Switching tabs preserves the query. Arrow keys select a result; Enter activates
it. Esc clears the query, then closes the menu; Left or Backspace on an empty
query goes back a level in System.

The card can be moved with the keyboard:

| Shortcut | Action |
| --- | --- |
| Alt+arrows | Move the card across a 3×3 grid of screen positions |
| Alt+Shift+arrows | Nudge it a little |
| Alt+0 / Alt+Home | Put it back at the default position |

These keys are taken on every tab, in the search field too, so they never
reach a row or the query. The card stays where you left it: the position is
saved to `style.json` when the menu closes. dmenu pickers stay centred. The slide is `"moveMs"` (140) and `"moveEasing"` (`"InOutQuad"`;
`"OutBack"` overshoots a little for a livelier move) in `style.json`.

The selected row lists what it can do, with its keys (on a file: Enter open,
Alt+Enter folder, Ctrl+C path), and the part of each label that matches the
query is in the accent colour. Hold Alt to number the rows on screen;
Alt+1…9 opens that row. While All searches, each section header says how many
results it had and what the five-row cap left out ("+4 in Files ⇥"), and the
tabs show what they found. The footer shows the current tab's keys, and
Ctrl+? (Ctrl+Shift+/) lists every key, drawn in the current look's style.

| Tab | Contents |
| --- | --- |
| **All** | Answers followed by Apps, System, Files and Folders sections, up to five results per section |
| **Apps** | Installed applications, pinned ones in a strip on top; Ctrl+G switches between list and grid and saves the choice; with `appCategories` on, Ctrl+F filters by category |
| **System** | Omarchy actions in two panes: categories on the left, their items on the right |
| **Files** | File name search under your home directory, with type, sort and result-limit controls |
| **Folders** | Folder search, including a separate System folders filter for configuration directories |
| **Windows** | Every open window across workspaces; Enter focuses it, switching workspace or raising the scratchpad as needed |
| **Clipboard** | Omarchy's clipboard history, newest first; Ctrl+F filters by type; Enter pastes, Ctrl+C copies, Ctrl+O opens |

Ctrl+H, Ctrl+J, Ctrl+K and Ctrl+L move like Left, Down, Up and Right, as in
vim. In Files and Folders Ctrl+L cycles the result limit instead; Enter opens.
Ctrl+Shift+H and Ctrl+Shift+L go to the tab on the left and on the right.

The System tab keeps the category list visible while you browse its items.
Use Up/Down to select, Right or Enter to open, and Left to go back. Typing
searches the menu tree; a query can name the whole path, so `update omarchy`
selects Update › Omarchy. Ctrl+Up/Down jumps between matches. If no system
entry matches, the tab shows instant answers such as the calculator.

On Omarchy 4.6, holding Alt also swaps a row for its stand-in where the menu
defines one: System › Reboot becomes Reboot to BIOS, and Enter or a click runs
it. Learn › Keybindings (`Super+K`) opens every Hyprland binding as a
searchable list; Enter runs the selected binding.

![System categories and actions](docs/media/system.png)

Windows lists every open window with its app icon, title, app name and
workspace, grouped by workspace (special workspaces last) and most recently
focused first. Typing filters by title, app name, class or workspace. Apps
marks applications that already have windows, and Enter on one switches to it
instead of starting a second copy. `omarchy-menu toggle windows` opens the tab
directly.

Ctrl+P pins the selected app in Apps, or unpins it. Pinned apps sit in a strip
above the full list, tinted and outlined in the theme accent, in the order they
were pinned; Ctrl+Shift+arrows move the selected one earlier or later. The
strip shows only when at least one pinned app is installed, in the list (as a
block of tiles) and in the grid (as its first rows) alike, and the arrows,
Enter and Shift+Enter work on it as anywhere else. A pinned app also stays in
the list under it. While searching the strip is hidden, so the best match is
still first. The strip carries a pin
marker in its corner, and a pinned app shows a small pin on its icon wherever
it appears outside the strip. Pins are saved as `pinnedApps` in `state.json`.

Apps can also be filtered by category. It is off by default; turn it on with
`"appCategories": true` in `state.json` or Settings › Tabs › **App
categories** in the bar popup. A row of chips under the tabs then offers All,
Development, Graphics, Internet, Office, Media, Games, Education, Science,
System, Utilities, Settings and Other, in that order and in every look, but
only the groups that hold at least one app. Ctrl+F steps to the next group, a
click picks one, and every open starts on All. Typing searches within the
chosen group, in the list and in the grid; the pinned strip shows only under
All. Apps are grouped by the freedesktop main categories in the `Categories=`
line of their desktop entries (Network is Internet; AudioVideo, Audio and
Video are Media; Game is Games; Utility is Utilities). An app that lists
several is in each of their groups, and one that lists none of them is in
Other. With the filter off the tab is unchanged and Ctrl+F does nothing
there.

Clipboard lists the clipboard history kept by Omarchy's own clipboard service
(Omarchy 4.5 and later), newest first: text by its first line with its line
and character count, images by when they were copied. Typing filters by the
full text, ignoring case and accents. Ctrl+F (or a click on the chips above
the list) narrows the list to one type: All Types, Text, Images, Files (lines
of absolute paths or `file://` URIs), Links (a whole http(s) URL or bare
domain, shown with its host), or Colors (a whole hex, `rgb()` or `hsl()`
value, shown with a swatch); Text is whatever is none of the others. The
filter starts at All Types on every open. Images show inline thumbnails; missing,
unsafe or larger-than-16-MiB files stay listed with an icon and no actions.
Omni never draws, opens, copies or pastes an image by the path in the
history: each read checks the image files and keeps a private hard link to
each one that passes in `~/.local/state/omarchy-menu-omni/clipboard-images/`
(a copy when that folder is on another file system, at most 256 MiB per
read), and uses only that. Links to images that have left the history are
removed the next time the tab reads it.
Enter pastes the selected item into the window that had focus, with
Ctrl+Shift+V in a terminal (a window Hyprland tags `terminal`, or a known
terminal class such as kitty, Alacritty, foot or Ghostty) and Shift+Insert
everywhere else, as Omarchy's universal paste does. Ctrl+C only
copies it, and Ctrl+O opens it (a link in the browser, text in the editor as a
private temporary file, an image in the viewer). Actions use the entry shown
in the menu, even if a new item arrives after opening. The tab reads
`~/.local/state/omarchy/clipboard-history.json` read-only when it is shown,
once per open, and never reads the clipboard itself or changes the history.
Without Omarchy's clipboard service the tab says the history is empty or
off. Clipboard is never a section of All, so whatever you copied does not
show up in a search of everything. `omarchy-menu toggle clipboard` opens the
tab directly.

**Optional: open Omni Clipboard with `Super+Ctrl+V`.** This shortcut opens
Omarchy's built-in clipboard manager by default. To open Omni's Clipboard
tab instead, add this to `~/.config/hypr/bindings.lua`:

```lua
o.rebind("SUPER + CTRL + V", "Clipboard (Omni menu)", hl.dsp.global("omarchy-menu-omni:toggle-clipboard"))
```

This switches straight to Clipboard if Omni is open on another tab. Press it
while already on Clipboard to close Omni. Omni does not change your bindings
automatically.

`omarchy-menu toggle apps` opens Apps directly (see
[Install](#install) to put it on `Super+Alt+Space`). Existing routes such as
`omarchy menu summon style.theme` open the corresponding System submenu.
External select/input prompts (emoji, timezone, keybindings and other dmenu
consumers) retain their plain prompt without launcher tabs.

## Files and folders

| Shortcut | Action |
| --- | --- |
| Enter | Open the selected path with its default application. Files that would run or install rather than open (`.desktop`, AppImage, scripts, installers and packages, or anything with the executable bit) open their folder instead |
| Alt+Enter | Open its containing folder |
| Ctrl+C | Copy the path |
| Ctrl+T | Open a terminal in the folder |
| Ctrl+F | Cycle the type filter |
| Ctrl+R | Cycle where to look: everywhere, home, or one search root (with search roots) |
| Ctrl+S | Cycle the sort order |
| Ctrl+L | Cycle the displayed result limit |

Files filters: All files, Documents, Images, Videos, Audio and Code.
Folders filters: Folders and System folders. Sort by relevance, newest, oldest,
name A–Z or name Z–A; display limits are 15, 30, 60, 100 and 200.

Search uses `fd`, excludes package caches, virtual environments, Git internals
and Steam/Wine traversal noise, and collects up to 500 candidates. It searches
names and paths, not file contents. System folders include browser configuration
roots while skipping their cache and profile internals. All starts file searches
at two characters and skips them when an instant answer already handles the
query. Late results keep the selection on the same item where possible.

### Search roots (NAS, cloud drives, other disks)

Besides your home folder, Files, Folders and All can search other folders:
a NAS share, a cloud drive, a second disk. Omni does not connect anything
itself; a root is a folder that is already mounted, by whatever means you
use (`fstab`, `rclone mount`, `sshfs`, GVFS through the file manager).

Add one from the bar popup: **Settings › Search roots › Add folder…** opens
your file manager's folder chooser (through the desktop portal; `zenity` if
there is none). Each root shows its path, file system and source, free space
and index state, and takes these keys:

| Keys | Action |
| --- | --- |
| `Enter` | Switch the root on or off |
| `←`/`→` | Live search, or an index rebuilt every 15 min, 1 h, 6 h or 1 day |
| `r` | Rebuild the index now |
| `x`, `x` | Remove the root and its index |

- **Live** runs `fd` over the root as you type, like the home search, in a
  separate lane: local results appear at once and the root's are added when
  they arrive.
- **Index** lists the root in the background into
  `~/.cache/omarchy-menu-omni/roots/` and searches that list, which is instant
  even on a slow share. A network file system (NFS, SMB, rclone, sshfs) is added
  with an hourly index; a local disk is added live.
- A root that does not answer within two seconds counts as offline: live
  search skips it, and an indexed root still shows results, marked
  *offline*.
- Results carry the root's label, e.g. `NAS › Photos/2024`. In Files and
  Folders a third chip row picks where to look: **Everywhere**, **Home** or
  one root (click it, or Ctrl+R to cycle). All always searches everywhere.

Roots are stored in `state.json`, so they can also be edited by hand:

```json
"searchRoots": [
  { "path": "/mnt/nas/home", "label": "NAS", "enabled": true, "cacheMinutes": 60 },
  { "path": "/mnt/GoogleDrive", "label": "Drive", "enabled": true, "cacheMinutes": 360 }
]
```

`cacheMinutes: 0` is live. Paths must be absolute; `~/` is expanded.

### zoxide

With [zoxide](https://github.com/ajeetdsouza/zoxide) installed, folders you
visit often rank higher among equal matches, and so do files in them
(`"zoxide": "rank"`, the default). `"results"` also adds the folders zoxide
knows to Folders and All even where `fd` did not look, and `"off"` ignores
zoxide. Folders opened from the launcher (Enter, Alt+Enter, Ctrl+T) are
recorded as visits (`"zoxideAdd": true`), so `z` in a terminal learns from it
too. Both are in the bar popup under **Zoxide**.

## Tab order and visibility

Settings are read on every open from
`$XDG_STATE_HOME/omarchy-menu-omni/state.json`, defaulting to
`~/.local/state/omarchy-menu-omni/state.json`:

```json
{
  "appsView": "grid",
  "allAppsView": "list",
  "pinnedApps": ["firefox", "org.gnome.Nautilus"],
  "appCategories": false,
  "tabOrder": ["all", "apps", "system", "files", "folders"],
  "allSections": ["apps", "system", "files", "folders"],
  "disabledTabs": [],
  "allSectionsOff": [],
  "openTab": "first",
  "cursorStyle": "block",
  "cursorBlink": true,
  "cursorWhenEmpty": true,
  "commandsWithoutSlash": true,
  "searchRoots": [],
  "zoxide": "rank",
  "zoxideAdd": true
}
```

The initial application view is `list`; the example selects `grid`.
`allAppsView` does the same for the Apps section of All while searching
(Ctrl+G there switches it and saves the choice):
`list` (default) shows up to five rows, `grid` shows the matching apps as tiles,
up to two rows of them as wide as the card fits. `↑` `↓` move between the tile
rows and the other sections, `←` `→` between the tiles, Enter opens the
selected app. Other sections stay rows, and All with nothing typed is unchanged.
`pinnedApps` lists the desktop ids pinned in Apps (Ctrl+P), in strip order
(default `[]`). Ids of apps that are not installed are kept but not shown;
duplicates, anything that is not a desktop id and pins past 50 are dropped.
`appCategories: true` turns on the category filter in Apps (Ctrl+F; default
`false`, and anything but a boolean is `false`).
`cursorStyle` sets the search cursor: `block` (default), `beam`, `underline`,
`outline` or `none`; `cursorBlink: false` keeps it solid, and
`cursorWhenEmpty: false` hides it until something is typed.
`commandsWithoutSlash: false` makes answers (math, conversions, generators,
`shell`, `kill`, `ai`…) work only after `/`; plain text is then purely a search.
`tabOrder` controls visible tab order and the Ctrl+number shortcuts.
`allSections` independently controls the order of result sections in All.
Unknown or duplicate IDs are ignored; omitted IDs are appended in default order.
`openTab` picks the tab `Super+Space` opens on: `first` (default) is the first
tab of `tabOrder` that is on, or name one: `all`, `apps`, `windows`,
`clipboard`, `system`, `files` or `folders`. A named tab that is disabled falls back to the first one
on. Only `Super+Space` follows it; the Apps route (`omarchy-menu toggle apps`)
still opens Apps and System routes such as `capture` still open System.

To hide file and folder search, set `"disabledTabs": ["files", "folders"]`.
Their sections also disappear from All and its file searches stop. To keep the
tabs but leave sections out of All's search, list them in `allSectionsOff`
instead, e.g. `["files", "folders"]`; any section may be off. To open Apps
by default, put Apps first in `tabOrder` or set `"openTab": "apps"`. Disabling every tab
is ignored so the launcher remains usable.

Direct routes remain available: opening Apps or a System submenu temporarily
shows that active tab even when disabled. Switching away hides it again.
Unknown settings are preserved when Ctrl+G saves the view. Invalid JSON is left
untouched; fix its syntax and reopen the menu.

## Bar button and settings

Omni ships an optional bar widget, **Omarchy Menu Omni** (the Omarchy logo).
Add it to the bar with the bar's widget picker, or put
`{ "id": "omarchy-menu-omni" }` first in `bar.layout.left` of
`~/.config/omarchy/shell.json`.

- **Right click** opens the launcher, the same as `Super+Space`.
- **Left click** opens a popup (Settings › Bar button swaps the two clicks,
  saved as `"barLeftClick": "menu"` in `state.json`) with the System actions. Its **Settings** row
  (Enter or `→`) unfolds the option groups below; each group opens on its own
(Enter or `→`, `←` closes), and several can be open at once:
  - **Bar button**: which click opens the popup and which the launcher.
  - **Launcher**: cursor style, cursor blink, cursor in an empty field,
    answers without `/`. (Grid or list is Ctrl+G in Apps and in All.)
  - **Tabs**: the tab `Super+Space` opens on (**Open on**, `←` `→` cycles
    First tab and each tab; `openTab`), the category filter in Apps (**App
    categories**, `appCategories`), switch each tab on or off, and change
    their order.
  - **Search in All**: switch each result section on or off, and change their order. A section that is off leaves All only,
    its tab stays (`allSectionsOff` in `state.json`).
  - **Look**: the `style.json` geometry, and tab animations on or off
    (`tabSlide`).
  - **Search roots**: folders searched besides your home, and how
    (see [Search roots](#search-roots-nas-cloud-drives-other-disks)).
  - **Zoxide**: ranking by visited folders, and learning from the launcher.
  - **AI**: agent, plus the model and effort for that agent.
  - **Settings folder**: opens `~/.local/state/omarchy-menu-omni/`.
- The **System** actions below it are always shown: every action of the
  System submenu (screensaver, lock, suspend, hibernate, logout, reboot,
  shutdown), including your own entries from `omarchy-menu.jsonc`.

Keys in the popup:

| Keys | Action |
| --- | --- |
| `↑`/`↓` | Move |
| `←`/`→` | Change a value or move a tab or section |
| `Enter` | Toggle or run |
| `Esc` | Close |

The mouse works too: the `‹` and `›` arrows change a value, and a click toggles
or runs.

Changes are written to `state.json`, `style.json` and `ai.json`. Other keys in
those files, unknown ones included, are kept. The launcher picks the changes up the
next time it opens. A file that is not valid JSON is shown as such and left
untouched.

## Screenshots

[Browse the gallery](docs/media/README.md) for the All search, file results,
System search, calculator and AI agent selector. The demo above shows the All search, Apps grid, the
System tree and its search, file search, calculator, unit conversion and an AI
answer.

## Instant answers

| Example | Result |
| --- | --- |
| `sqrt(144)+2^8` | Calculator: 268 |
| `100 km to miles` | Unit conversion |
| `20 c to f` | Temperature conversion |
| `123 eur to usd` | Currency conversion with rate date |
| `$30 + 20%`, `100 eur - 10% to usd`, `20% off 50`, `50 as a % of 200` | Percentages |
| `40 hours in work days` | Work time (8 h/day, 5 days/week) |
| `time in tokyo` | Local time and offset |
| `uuid`, `password 24`, `epoch` | Generated values; Ctrl+R refreshes them |
| `sha256 omarchy`, `base64 hello` | Developer utilities |
| `github.com/basecamp/omarchy` | Open a URL |
| `kill chromium` | Matching apps, one row each with its helper processes counted in (a process whose parent has the same name belongs to it); Ctrl+E lists every process. Enter sends SIGTERM to the one listed, checked by pid and start time |
| `shell ping sme.sk` | Enter runs the command in a new terminal, which stays open afterwards |

Start a query with `/` for answers only: `/2+3`, `/100 km to miles`,
`/password`, `/shell ls` or `/ai …` show just the answer, without apps, files
or menu entries around it, and the tabs are hidden. A lone `/` lists one
example per command as a read-only hint; typing narrows the hints to the
commands that still fit (`/pa` → `/password 24`) and they give way to the
answer once it is unambiguous. Without the slash
the same text is a normal search with any answer on top.

Currency, unit, percentage and work-time answers turn the line into a form:
Tab / Shift+Tab steps between the values, typing replaces the focused one,
Up/Down steps it (common currencies, units of the same kind), and Esc returns
to plain text. While a form is on the line Tab edits it instead of switching
tabs; Ctrl+Tab and Ctrl+1…7 still switch.

Unmatched text offers web search. Chromium-family browsers use their configured
search engine; Firefox uses the fallback template (DuckDuckGo by default).
Calculator and unit conversions work locally. Currency queries fetch and cache
rates only when used. See [all syntax and limitations](docs/answers.md).

## AI answers

Type `ai <question>` and press Enter to submit. The answer streams into the
menu; Ctrl+C copies it, arrow/Page keys scroll, and Esc cancels or closes.
After an answer is ready, Enter continues the conversation in a terminal.
Typing alone sends no request.

![AI agent selector](docs/media/ai.png)

In AI mode the tab bar lists the installed agents instead of the tabs
(Claude, Codex, Pi — whichever CLIs are on `PATH`; Pi also runs local
models). One is always
preselected, so Enter asks straight away; Tab / Shift+Tab or Ctrl+1…n switches
agent, handy when one has run out of usage. Switching cancels a running
answer, and the last pick is remembered in `state.json` as `aiAgent`.

Before anything has been picked (or if the remembered agent is uninstalled),
the preselected agent is `~/.config/omarchy/defaults/agent`, else the first
installed one.

Per-agent settings live in `~/.local/state/omarchy-menu-omni/ai.json`, next to
`state.json`:

```json
{
  "models": {"claude": "haiku", "codex": "gpt-6-luna", "pi": "openai-codex/gpt-6-luna"},
  "efforts": {"claude": "low", "codex": "low", "pi": "low"}
}
```

By default every agent runs on the model and effort its own CLI is configured
with; the plugin picks nothing. `models` and `efforts` (both optional) set a
model or reasoning effort per agent for launcher questions — for example a
cheap, fast model as above. Codex launcher questions skip `config.toml` (see
below), so without an entry here they use Codex's built-in default model.
Continuing in the terminal resumes on the CLI's own model.

A question still running after `maxRunSeconds` (default 300, 10–3600) is
stopped and shown as timed out.

For compatibility with omarchy-find's `ai.json`, two older keys still work: an
`"agent"` overrides the Omarchy default for the first-run preselection only
(a remembered pick always wins), and a top-level `"model"` pins that agent's
model, including in the terminal continuation. `models` covers both needs.

Install and authenticate the chosen CLI separately.

| Agent | Restrictions during the menu request |
| --- | --- |
| Claude | WebSearch and WebFetch only, strict empty MCP configuration, restricted mode |
| Codex | Read-only sandbox and hosted web search. No MCP servers, account connectors (apps), plugins, browser or computer use, hooks, memories or image generation (`--ignore-user-config`, `mcp_servers={}`, `--disable …`) |
| Pi | No tools, extensions or skills |
| Antigravity (agy) | Disabled: its headless run cannot be kept away from its MCP servers and plugins |
| OpenCode | Disabled: tool removal cannot be enforced by this adapter |

The agent's output is bounded before it reaches the shell: a small Perl relay
between the CLI and the menu drops any output line over 1 MiB (terminated or
not), stops the agent after 16 MiB of output, and caps stderr at 16 KiB per line
and 256 KiB in total. The menu keeps at most 512 KiB of answer text.

The terminal continuation uses your ordinary interactive permissions. Markdown
images render as links, raw HTML is escaped, and only clicked HTTP(S) links open.
The adapter implementation and tests are in `ai/` and `tests/ai_unit_test.js`.

## Translations

The launcher and its settings popup follow the language picked under
**Setup > Language**, and switch with it while open, without a restart. Omni
ships its own strings in English, Spanish, German, French, Brazilian
Portuguese, Slovak and Czech (`i18n/<code>.json`). The few strings that say
exactly what one of Omarchy's own says (such as "No matches for …", the
clipboard's image rows, Apply and Uninstall) come from Omarchy's catalog, so
they follow all of Omarchy's languages, as do the System rows. Anything not
translated yet falls back to the base language (`pt-BR` to `pt`), then to
English. Keys, commands, file paths, app and brand names stay as they are, and
nothing an answer copies or pastes is translated: only its description.

Translations are welcome. Copy `i18n/en.json` to `i18n/<code>.json`, using
the language's code from Omarchy's `default/i18n/locales.json`, and translate
the values. Keep each key, the `%1` placeholders and the key names (`Enter`,
`Ctrl+R`, `Backspace`) as they are, and give each plural entry the categories
your language uses. `node tests/i18n_test.js` checks a catalog.

## Installation and integration

Requires **Omarchy Quattro** with its Quickshell plugin API.

### Install

The [Omarchy plugin marketplace](https://plugins.omarchy.org) uses the standard
Omarchy Git installer:

```bash
omarchy plugin add https://github.com/filip-spaldon/omarchy-menu.git --enable
```

The installer validates the plugin, places it in
`~/.config/omarchy/plugins/omarchy-menu-omni`, and enables it. Enabling Omni
replaces the stock menu while keeping the existing `Super+Space` and
`omarchy menu` routes. It also provides an optional bar button, see
[Bar button and settings](#bar-button-and-settings). Verify with:

```bash
omarchy menu ping
omarchy menu summon
```

Custom system actions still come from
`~/.config/omarchy/extensions/omarchy-menu.jsonc`.

To make `Super+Space` switch tabs instead of closing an open Omni menu, add:

```lua
o.rebind("SUPER + SPACE", "Omarchy menu", hl.dsp.global("omarchy-menu-omni:cycle-root"))
```

The first press opens the tab set in **Open on**. Further presses switch
between that tab and System. From another tab, the key first goes to All,
then switches between All and System. If **Open on** is System, it also
switches between System and All. Each shortcut switch clears the query;
use Esc to close.

`Super+Alt+Space` is not changed by the plugin. Since Omarchy 4.5 it opens
Omarchy's own apps launcher (the dock), and the plugin leaves your Hyprland
bindings alone. To open Omni's Apps tab there instead, add this to
`~/.config/hypr/bindings.lua`:

```lua
o.rebind("SUPER + ALT + SPACE", "Apps (Omni)", hl.dsp.global("omarchy-menu-omni:toggle-apps"))
```

To make Omarchy's System shortcuts switch directly to their Omni submenus, use:

```lua
o.rebind("SUPER + ESCAPE", "System (Omni)", hl.dsp.global("omarchy-menu-omni:toggle-system"))
o.rebind("SUPER + CTRL + C", "Capture menu", hl.dsp.global("omarchy-menu-omni:toggle-capture"))
o.rebind("SUPER + CTRL + O", "Toggle menu", hl.dsp.global("omarchy-menu-omni:toggle-toggles"))
o.rebind("SUPER + CTRL + H", "Hardware menu", hl.dsp.global("omarchy-menu-omni:toggle-hardware"))
o.rebind("SUPER + CTRL + S", "Share", hl.dsp.global("omarchy-menu-omni:toggle-share"))
```

Place the `Super+Esc` override before any lock-screen binding for the same key
that you want to keep.

Omni's global shortcuts for Apps, Windows (`omarchy-menu-omni:toggle-windows`),
Clipboard, and System switch straight to their tab or submenu when Omni is open.
Press the shortcut again at the same destination to close Omni.
`omarchy-menu-omni:toggle` opens or
closes the whole menu. These shortcuts start no extra process. The generic
`omarchy-menu toggle` command still toggles the whole menu; use `omarchy-menu
summon apps` to switch from a script without closing it first.

### Update, disable and remove

```bash
omarchy plugin update omarchy-menu-omni
omarchy plugin disable omarchy-menu-omni
omarchy plugin enable omarchy-menu-omni
omarchy plugin remove omarchy-menu-omni
```

Run the command for the action you need. Disabling or removing Omni restores
the stock menu when it was active before Omni was enabled. To explicitly select
the stock menu, run `omarchy plugin enable omarchy.menu`.

Removal deletes the plugin checkout. Preferences and `ai.json` under
`~/.local/state/omarchy-menu-omni/` and the currency cache are retained.

### Dependencies and runtime behavior

Omni uses the existing Omarchy shell and its menu, browser and application
helpers. File search requires `fd`; clipboard actions use `wl-copy` / `wl-paste`
(`wl-clipboard`); opening paths uses `gio` (`glib2`); terminals use
`xdg-terminal-exec`. Other helpers are Bash, GNU coreutils, `ps` (`procps-ng`),
`timedatectl` (`systemd`), `curl`, `jq`, `gtk-launch`, `uwsm-app`, `findmnt` and
`flock` (`util-linux`). These are normally provided by Omarchy. The folder
chooser for search roots uses the desktop portal through `python-gobject`
(an Omarchy base package), or `zenity`; zoxide is optional. AI additionally needs a supported agent CLI and
its authentication; see [AI answers](#ai-answers).

There is no custom installer, remote build or additional service. The plugin
runs inside the existing shell with your user permissions. It reads menu
configuration, installed applications, file names beneath your home directory
and the search roots you added, and Omarchy's clipboard history while the
Clipboard tab is shown; preferences, cached exchange rates, root indexes and
the Clipboard tab's image links are written to the paths documented above.
It never mounts or logs in to anything.
Currency queries access the rate service, AI submission starts the chosen agent,
and opening a URL or web search launches your browser. System actions retain the
usual Omarchy behavior, including permission prompts where required.

### Existing local installations

When migrating from `filippaldo.menu`, close the menu, rename the plugin directory,
replace its ID in `shell.json` (including `cloneSourceRestores`), and move the old
state directory to `omarchy-menu-omni` under the same state root. Keep existing
settings; an `ai.json` from the old plugin directory moves to the state
directory too. Rescan plugins after the move.

## Appearance and development

The card follows the active Omarchy theme. Its size lives in
`~/.local/state/omarchy-menu-omni/style.json`, created on first open with the
defaults and re-read every time the menu opens:

```json
{
  "fontScale": 1,
  "cardWidth": 560,
  "bodyHeight": 0.6,
  "fixedHeight": false,
  "top": 0.2,
  "pickerHeight": 0.7,
  "tabSlide": true,
  "look": "classic"
}
```

The defaults keep the stock menu's full-size text and a results area that fits
its rows, but are wide enough for the tabs to sit on one line and pinned near
the top so the card grows downward. The stock menu itself is
`{"cardWidth": 300, "bodyHeight": 0.7, "top": "center"}`.

| Key | Default | Purpose |
| --- | --- | --- |
| `fontScale` | `1` | Text and icon scaling (0.5–2) |
| `cardWidth` | `560` | Width in `Style.space()` units (200–2000); chips wrap when narrow |
| `bodyHeight` | `0.6` | Results area as a share of the screen height |
| `fixedHeight` | `false` | `false` fits the rows; `true` keeps one size while typing and switching tabs |
| `top` | `0.2` | `"center"`, or the top edge as a share of the screen; `position` wins when set, and saving a position removes it |
| `position` | — | Written by Alt+arrows and the settings popup: `{"anchorX": "left"\|"center"\|"right", "anchorY": "top"\|"middle"\|"bottom", "offsetX", "offsetY"}`, offsets as a share of the screen from that edge. Pinned to the bottom, the card grows upward |
| `pickerHeight` | `0.7` | Maximum list height of dmenu pickers |
| `tabSlide` | `true` | Tab animations; `false` turns them off, whatever the keys below say |
| `look` | `"classic"` | The launcher's design (see Looks below) |
| `tabSlideMs` | `120` | How long the active-tab highlight slides between tabs (0–1000 ms, 0 jumps) |
| `tabEasing` | `"OutCubic"` | The slide's Qt easing curve; `tabOvershoot` (`1.70158`) applies to the Back curves |
| `tabBezier` | — | `[x1, y1, x2, y2]` for a custom cubic-bezier slide, overriding `tabEasing` |
| `tabPop` | `0` | A small scale pop when the highlight lands (0–1) |
| `tabSweep` | `true` | The accent text colour sweeps along with the highlight |

`tabSlideMs`, `tabEasing`, `tabBezier`, `tabPop` and `tabSweep` are not written
to a new `style.json`; add them to tune the tab animation.

Missing or out-of-range values fall back to the defaults above. Some combinations
to try:

| Preset | fontScale | cardWidth | bodyHeight | fixedHeight | top |
| --- | --- | --- | --- | --- | --- |
| Compact | 0.8 | 540 | 0.35 | true | 0.22 |
| Spotlight | 0.9 | 720 | 0.40 | true | 0.15 |
| Dense | 0.75 | 680 | 0.55 | true | 0.12 |
| Comfortable | 1.0 | 640 | 0.38 | true | 0.20 |

### Looks

A look is a design for the launcher card; every look follows the Omarchy
theme's colours. Pick one with `"look"` in `style.json`, the Look row in the
bar popup, or Alt+L / Alt+Shift+L in the open menu (saved when it closes).
dmenu pickers always use Classic.

| Look | What it is |
| --- | --- |
| `classic` | The card described above: icons, tab chips, counts, keycaps |
| `mala` | One quiet column of text: no icons, boxes or counters. The query is set larger, tabs are lowercase words with a sliding dot, matches are in full ink against dimmed text, rows are numbered in the margin (Alt+1…9 opens one) and an accent bead marks the selection |
| `wayfinder` | The results as a transit map: tabs are stations on a line, results hang off a trunk with the route drawn down to the selected stop, rows carry map references (A1, F5…) as keycaps for Alt+n, and section headers are interchange hexagons |
| `axis` | No card: two hairlines cross the screen. The horizontal one carries what you typed, the vertical one what exists, and the row at the crossing is what Enter does; the list moves through the crossing, which stays put. The launcher position picks which rule-of-thirds point the lines cross at |
| `konstrukt` | Every result appears twice: as a row in the list on the left, and as a flat Suprematist shape in the field on the right. Shape and colour show the kind, size how much of the name the query covers, tilt the age, and place the rank on a sunflower spiral, best in the middle |

The empty All prompt is always compact. Source edits usually reload
automatically; after adding or renaming a file run `omarchy restart shell`.

#### Forms: compact or full screen

Each look is drawn in one of two forms: compact (a card, or a panel where
the card would be) or full screen. Every look has the form it was designed
in, and some also have the other one, drawn by hand in the look's own
design:

| Look | Compact | Full screen |
| --- | --- | --- |
| `classic` | The card | A desk: the search field and tab chips across the top, the results on the left, and the selected result on its own on the right, its icon large, where it is, and what each key does with it |
| `axis` | The crossing made small: the query on a short hairline and the selected result on the same line past the crossing, the results moving through it, the tabs hanging off the vertical line | The two hairlines across the screen |

Alt+F switches to the look's other form in the open menu; the choice is
saved with `"form"` in `style.json` when the menu closes, and the Form row
in the bar popup sets it too. A look without the form asked for shows its
own. Alt+L keeps the form on show: it goes through the looks that have it.

The change is a short passage rather than a cut: what both forms show (the
query, the tabs, the rows) flies from its place in one to its place in the
other, the rows a few milliseconds apart, and each look adds a move of its
own. Classic's selected row lifts out of the list into the title of the
detail pane, and drops back on the way home; Axis's hairlines pull in from
the screen's edges into the small panel, and stretch back out. Alt+F pressed again
on the way turns the parts back. The other form is built in the background
while the menu is open, so the passage starts at once; it gets its rows
only when Alt goes down, so typing costs nothing more.

A form's view does what the look's other form does: the key sheet, the Apps
grid, the file and clipboard filter bars, Ctrl and Alt numbers (Alt+1…9
counts from the first row on show), pinned apps, clipboard pictures and
colours, System's shortcuts and categories, "+n in …" for what All left out,
and the same empty-state text and keys. All's app strips and the pinned
strip come as plain rows there, so the arrows step through them as drawn.
AI answers and `/` commands use the card, as they do under Axis and
Konstrukt.

### Code layout

| File | Role |
| --- | --- |
| `Menu.qml` | Entry point: tabs, routing, row model, keys and the card's layout |
| `AnswerEngine.qml` | Instant answers (calculator, conversions, time, generators, kill, URL, shell, web search) and the data they fetch |
| `FileSearchController.qml` | Files/Folders search: `fd`/`stat` processes over $HOME and the search roots, root status and background indexing, zoxide scores, results and ranking into rows |
| `AiController.qml` | AI mode: config, agent discovery and switching, generation processes, terminal handoff |
| `WindowsController.qml` | Windows tab: the Hyprland window list, refreshed while shown, and focusing a window |
| `ClipboardController.qml` | Clipboard tab: reads Omarchy's clipboard history once per open and pastes, copies or opens the selected snapshot entry |
| `SettingsStore.qml` | Loads, validates and saves `state.json` and `style.json` |
| `BarWidget.qml` | Bar button: left click shows the settings popup and System actions, right click opens the launcher |
| `AiPanel.qml`, `ResultRow.qml`, `KeySheetPanel.qml`, `SystemCategoryItem.qml`, `AppGrid.qml`, `TabBar.qml`, `RunningBadge.qml` | Visual pieces of the card |
| `FormView.qml`, `ClassicFullView.qml`, `AxisCompactView.qml`, `FormSheet.qml`, `FormSystemBar.qml` | The forms' views (Looks.js `FORM_VIEWS`) and what they share |
| `FormMotion.qml` | The passage between forms (Alt+F) |
| `MenuModel.js`, `Tabs.js`, `AllTiles.js`, `Pinned.js`, `AppCategories.js`, `FileSearch.js`, `Roots.js`, `Settings.js`, `Windows.js`, `Clipboard.js`, `KeySheet.js`, `Looks.js`, `Konstrukt.js`, `ai/*.js` | Pure logic, tested with Node |
| `Strings.js`, `i18n/*.json` | Translations: Omni's catalogs (`en.json` is the source) and the lookup that reads Omarchy's catalog first for the strings it shares |

The controllers own no UI and reach the menu only through their `menu`
property.

```bash
node tests/menu_unit_test.js
node tests/ai_unit_test.js
node tests/i18n_test.js
```

[Development and integration notes](docs/development.md) describe the inherited
menu behavior, application fallback and test boundaries.
