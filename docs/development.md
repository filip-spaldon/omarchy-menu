# Development notes


Forked from [dzhibas/omarchy.dzhibas.menu](https://github.com/dzhibas/omarchy.dzhibas.menu)
v1.3.4 (MIT, see `LICENSE`). Rather than installing it as-is, the fork was
three-way merged against the menu plugin shipped with the Omarchy installed
here, so the upstream changes made since the fork point are in:

- `checked:` guard results and the ✓ marker, and the guard batch that evaluates
  them
- the delete-confirmation flow (`deleteConfirmOpen` / `deleteTarget`)
- `FileView`-watched JSONC sources, so live edits to `omarchy-menu.jsonc` apply
  without a restart
- the cursor model (`cursorActive`, `nextSelectable`, `settleCursor`)

Local fixes on top of the merge:

- The upstream menu dropped `disabled:` guard support, which the fork's base
  still had. The guard-derived `disabledResults` is gone, but the per-row
  `disabled` flag stays: the fork's query rows use it while they wait on
  something (rates still loading), and `rowSelectable` reads it. `displayRow`
  and the dmenu rows now declare the role explicitly, because a QML `ListModel`
  fixes its roles on the first row appended and a row that omits one silently
  loses it.
- Two `textFormat: Text.PlainText` assignments were duplicated by the merge
  ("Property value set multiple times" on load); the extras are removed.
- `sanitizeText` and `sanitizeRow` are exported from `MenuModel.js`, so the
  untrusted-text handling can be tested outside the shell.
- **The Apps submenu.** The host injects `shell.appLibrary` only into
  first-party menus; a clone is third-party, gets a scoped `PluginShellApi`,
  and reads it as `null`, so `mergeAppRows()` returned at its first line and
  Apps was permanently empty. Confirmed to be the host rather than this fork
  by running unmodified stock `Menu.qml` under this plugin's id: still null.
  The submenu now falls back to the `DesktopEntries` Quickshell singleton,
  which no injection gates, and reproduces what `AppLibrary` wrapped:
  `NoDisplay` plus the `launcher.hides` list are filtered, entries are sorted
  by name, icons resolve through `Quickshell.iconPath`, launching runs the
  same `uwsm-app -- gtk-launch <id>.desktop`, and removal the same
  `omarchy-remove-launcher-entry`. An injected library is still preferred when
  there is one — it also carries the launch OSD and a live icon index that a
  plugin cannot rebuild. What the fallback gives up is exactly those two.


## Validation

```bash
tests/run.sh
```

It runs the QML linter over every `*.qml` and then every suite in `tests/`,
and ends with what failed and what this machine had to skip:

- `menu_unit_test.js`, `ai_unit_test.js`, `i18n_test.js`: the JavaScript
  models, the AI adapters and the translation catalogs (node, perl).
- `audit_regressions.py`: the helper programs, with real files and processes
  (python3, node, perl).
- `qt_regressions.py`: the cursor and geometry components in the real Qt
  engine (PySide6).
- `qmllint` (qt6-declarative): a file with a syntax error or a doubled id,
  which would not load.

A new `*.js` or `*.py` file in `tests/` is run without being listed anywhere.
`tests/run.sh --no-skips` fails when something was skipped, for a machine whose
green tick has to mean that all of it ran.
Use the live shell to check QML rendering, keyboard focus, plugin
registration.

## Safety checklist

Anything that starts a process or reads outside input is checked against
this list, in review and before a release:

- **Processes**:
  - bounded in time (`timeout`, or a deadline timer for AI runs),
  - bounded in bytes (`head -c` for a collected output),
  - output read line by line (`SplitParser`) goes through the output guard
    relay (`AiBackend.boundOutput`), which also bounds line length.
- **Arguments**:
  - commands are started as argument arrays, never as shell text with values
    spliced in; where bash is needed, values arrive as `$1`, `$2`, ...;
  - a value from outside (a prompt, an id from an agent, a path) must not be
    able to pass as an option: validate it, prefix it, or put it after `--`.
  - private input (an AI question) never goes on a command line, where any
    local user can read it from `/proc`: it is written to the child's stdin.
- **Files**:
  - read through `Settings.readFileCommand` (no symlinks, owner and size
    checked);
  - written through a temporary file and a rename (`Settings.writeCommand`),
    or, for a caller's file, only when it is a regular non-symlink file of
    ours;
  - lists of paths are NUL-separated.
- **Mounts**: anything that touches a search root (a network mount that may
  hang) runs under its own `timeout -k`, never on the path that shows the
  menu, and a root that fails its status check is skipped. The launcher never
  mounts, unmounts or logs in to anything.
- **Signals**: a process is identified by its pid and start time and
  signalled through a pidfd, never by a pid that may have been reused.
- **Opening things**:
  - URLs are opened only for allowed schemes;
  - files whose default handler runs or installs them open their folder
    instead.
- **Clipboard tab**: reads only Omarchy's clipboard history file (through
  `Settings.readFileCommand`, read-only), never the clipboard itself, and acts
  on the selected snapshot entry, not a fresh history index lookup. Text
  reaches copy/paste or a private temporary editor file through stdin; only
  HTTP(S) links go to the browser. An image is listed only as one file name
  directly in Omarchy's image folder, and never used by that path: one
  bounded helper per read (`Clipboard.IMAGE_LINK_PROGRAM`, argv only) opens
  the folders and each file without following a symlink (`O_NOFOLLOW`, files
  also `O_NONBLOCK`), keeps a regular file the user owns, not group or other
  writable, of 1 byte to 16 MiB, and hard-links that very inode (device and
  inode compared with the open handle) into Omni's 0700 `clipboard-images`
  state folder, or copies its bytes from the checked handle when that folder
  is on another file system (at most 256 MiB per read). Thumbnails, Open and
  Copy/Paste use only that private file; Copy/Paste open it with
  `O_NOFOLLOW`, check the handle again and give that handle to `wl-copy` as
  stdin (`Clipboard.IMAGE_COPY_PROGRAM`). Thumbnails decode asynchronously,
  uncached, at most 256 px. The paste key depends on the window under the launcher,
  read with a bounded `hyprctl -j activewindow`; its class and tags are only
  compared with a fixed list, and only the token `terminal` or `app` reaches
  the paste script as an argument. Colour swatches are `#AARRGGBB` strings
  built from parsed numbers, never the copied text.
- **Answers and displayed text**: capped in size, sanitized
  (`MenuModel.sanitizeText`) and shown as plain text. AI answers are Markdown: they
  go through `AiBackend.markdownSafe` (no images, every `<` escaped, also
  behind existing backslashes).

## Tests on the real menu

```bash
python3 tests/integration_test.py [-v] [Search[.test_name]]
```

loads the real `Menu.qml` and everything it uses into a Qt engine, presses
keys and reads back the rows, the cursor and what would have been started.
No desktop is needed: nothing is drawn and nothing is run. It does need
PySide6 and an installed Omarchy shell, whose `qs.Commons` and `qs.Ui` it
loads; without them it says so and exits with 77.

- `tests/harness/menu.py` drives the menu (`open`, `type`, `press`) and reads
  it (`rows`, `labels`, `selected`, `prop`). Every step waits until the menu
  is at rest, so a test never sleeps.
- `tests/harness/stage.py` describes the machine: apps, files, windows,
  monitors, `style.json`, `state.json`, the user's own menu file.
- `tests/harness/omarchy-menu.jsonc` is a small menu of its own, so an
  Omarchy release that adds an entry fails nothing here.
- `tests/harness/imports/` and `Harness.qml` stand in for Quickshell, Hyprland
  and every process. When the plugin starts using another Quickshell type,
  it needs a stand-in there.

`PLUGIN_ROOT=<another checkout>` runs the same tests on that version: a new
test for a bug should fail on the code from before the fix.

What this cannot see: focus between windows, real screens, shaders and how
smooth a motion is. Those still need the live shell.

## Plugin lifecycle

The manifest declares `kinds: ["menu", "bar-widget"]`. Enable it in
`shell.json` under `plugins`; the bar button is optional and goes into
`bar.layout`. `omarchy.clonedFrom` remains `omarchy.menu`, allowing existing
Omarchy menu commands to resolve to this plugin. `BarWidget.qml` shares
`Settings.js` with `SettingsStore.qml` for defaults, ranges, and the guarded
file reader and writer, so the popup and the launcher agree on every value.

Runtime settings live outside the plugin directory because writes beneath the
plugin directory trigger shell reloads. Keep screenshots and recordings outside
it while capturing, then copy the finished assets into `docs/media/`.

## Marketplace publication

The root `manifest.json`, `README.md`, `LICENSE` and `preview.png` are the
marketplace inputs. Validate a clean checkout before publishing:

```bash
omarchy plugin validate .
tests/run.sh
```

The standard installer and updater follow the repository default branch.

### Branches and releases

- `dev` is where work happens: commits, merged pull requests, testing. Open
  pull requests against `dev`.
- `main` is the default branch and holds released versions only. Installs and
  `omarchy plugin update` follow it, and the marketplace verifies only the
  current HEAD of `main`.

To release: bump `version` in `manifest.json` on `dev`, run the checks above,
fast-forward `main` to `dev`, tag it (`git tag -a vX.Y.Z`), push `main` and the
tag, then file a marketplace **Verify or update a listed plugin** request with
"Verify and publish a newer upstream commit" and the full SHA of `main`.
Submit [the repository](https://github.com/filip-spaldon/omarchy-menu) through
the [marketplace form](https://github.com/omacom/omarchy-plugin-marketplace/issues/new?template=submit-plugin.yml)
with category **Productivity** and tags **launcher**, **quickshell**, **ai**.
The marketplace maintainer reviews and approves listings.

`omarchy.clonedFrom: "omarchy.menu"` is intentional: Omni replaces a built-in
menu and uses its existing routes and restoration behavior. Removing this field
would make the generic standalone-plugin example unsuitable for this menu.
The marketplace manifest validator accepts this metadata and the permanent
`omarchy-menu-omni` ID.
