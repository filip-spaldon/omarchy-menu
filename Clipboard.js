// The Clipboard tab: Omarchy's clipboard history made safe to show, filtered
// by the query, and the commands that paste, copy or open an
// entry. Pure data in, data out -- nothing here touches QML -- so it runs
// under node. Reading the history file lives in ClipboardController.qml.
//
// The history is written by Omarchy's own clipboard service (Omarchy 4.5+,
// shell/plugins/clipboard): a JSON array, newest first, whose entries are a
// string, { type: "text", text } or { type: "image", path, mime, capturedAt }.
// This module never reads the clipboard and never writes the history; an
// actions use the snapshot shown in the menu, not a fresh lookup by index.
//
// Written in ES2015 (const/let, arrows); object rest/spread does not parse
// in Quickshell's engine (see Windows.js).

// The guarded reader refuses anything larger. Omarchy keeps up to 500
// entries; a history that has grown past this is not read at all.
const MAX_HISTORY_BYTES = 4194304  // 4 MiB
const MAX_ENTRIES = 500
// Entries past this raw position are not looked at, whatever the file holds.
const MAX_SCAN = 1000
const LABEL_LENGTH = 200
// Only the start of an entry is scanned for its label.
const LABEL_SCAN = 8192
const MAX_CAPTURED_AT_LENGTH = 64
const MAX_PATH_LENGTH = 4096
// A picture file larger than this is not shown, only listed. Screenshots of
// a 4K screen are well under it; a decoder that is handed one has to read
// all of it, whatever size it is asked to draw.
const MAX_IMAGE_BYTES = 16777216  // 16 MiB

const TEXT_ICON = "󰅍"
const IMAGE_ICON = "󰋩"
const FILE_ICON = "󰈔"
const LINK_ICON = "󰌹"
const COLOR_ICON = "󰏘"

const MIME_PATTERN = /^image\/[a-z0-9.+-]+$/
// A copied image's file name: Omarchy's capture script writes
// <sha256>.<mime subtype> ("jpeg" as "jpg"). One path segment that starts
// with a letter or digit, so never ".", "..", hidden or option-like.
const IMAGE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,254}$/
const INDEX_PATTERN = /^[0-9]+$/
const MAX_SAFE_INDEX = 9007199254740991

// ------------------------------------------------------------ parsing ----

// A snapshot index: a non-negative integer, as a number or a string of digits.
function isHistoryIndex(value) {
  const number = typeof value === "number" ? value
    : typeof value === "string" && INDEX_PATTERN.test(value) ? Number(value) : -1
  return number >= 0 && number <= MAX_SAFE_INDEX && Math.floor(number) === number
}

function isImageMime(mime) {
  return typeof mime === "string" && mime.length <= 128 && MIME_PATTERN.test(mime)
}

// An image is listed only from Omarchy's own image folder: `imageDir` (an
// absolute path ending in "/") and one file name, no subfolder -- the folder
// is where the capture script writes them, and nothing deeper is looked at.
function isSafeImagePath(path, imageDir) {
  const dir = String(imageDir || "")
  if (typeof path !== "string" || !dir || dir.charAt(0) !== "/" || dir.slice(-1) !== "/") return false
  if (path.length > MAX_PATH_LENGTH || path.indexOf("\u0000") >= 0) return false
  return path.indexOf(dir) === 0 && IMAGE_NAME_PATTERN.test(path.slice(dir.length))
}

// Counted and classified once here rather than on every keystroke's rebuild.
function textEntry(index, text) {
  const entry = { index: index, type: "text", text: text, lineCount: text.split("\n").length,
                  kind: "text", fileCount: 0, host: "", swatch: "" }
  const files = fileCount(text)
  const color = files ? "" : colorSwatch(text)
  const link = files || color ? "" : wholeLink(text)
  if (files) {
    entry.kind = "file"
    entry.fileCount = files
  } else if (color) {
    entry.kind = "color"
    entry.swatch = color
  } else if (link) {
    entry.kind = "link"
    entry.host = linkHost(link)
  }
  return entry
}

// ------------------------------------------------------- classification ----
// What kind of text an entry is, for the type filter: one or more file paths,
// a link, a colour, or plain text. Each check looks at a bounded part of the
// text and tests whole-text shapes, so a paragraph that mentions a URL stays
// text. Nothing here is executed or handed to Qt as is.

// A file list longer than this is plain text, however it looks.
const FILE_SCAN = 65536
const MAX_FILE_LINES = 1000
const LINK_LENGTH = 8192
const COLOR_LENGTH = 64

// An absolute path ("/" then anything but a second "/" or "*", so "//" and
// "/*" comments are not paths) or a file:// URI with an absolute path; no
// control characters or tabs in either.
const PATH_LINE = /^(?:\/(?![\/*])|file:\/\/(?:localhost)?\/)[^\x00-\x1f\x7f]*$/i

// The number of paths when every line with something on it is one (blank
// lines and text/uri-list "#" comments aside); 0 for anything else.
function fileCount(text) {
  if (typeof text !== "string" || text.length > FILE_SCAN) return 0
  const lines = text.split(/\r?\n/)
  if (lines.length > MAX_FILE_LINES) return 0
  let count = 0
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.charAt(0) === "#") continue
    if (!PATH_LINE.test(line)) return 0
    count++
  }
  return count
}

const URL_WHOLE = /^https?:\/\/[^\s"'<>\\\x00-\x1f\x7f]+$/i
const DOMAIN_WHOLE = /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:\/[^\s"'<>\\\x00-\x1f\x7f]*)?$/i

// The whole trimmed text as an http(s) link ("https://" added to a bare
// domain), or "" when it is anything more or less than one link.
function wholeLink(text) {
  const trimmed = String(text || "").trim()
  if (!trimmed || trimmed.length > LINK_LENGTH) return ""
  if (URL_WHOLE.test(trimmed)) return trimmed
  return DOMAIN_WHOLE.test(trimmed) ? "https://" + trimmed : ""
}

// A link's host for its detail line: no user name or password, only the
// characters a host (or an IPv6 literal and port) is made of, else "".
function linkHost(link) {
  const match = String(link || "").match(/^https?:\/\/([^\/?#]*)/i)
  if (!match) return ""
  const authority = match[1]
  const host = authority.slice(authority.lastIndexOf("@") + 1).toLowerCase()
  return /^[a-z0-9.\-:\[\]]{1,253}$/.test(host) ? host : ""
}

const HEX_COLOR = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const FUNC_COLOR = /^(rgba?|hsla?)\(\s*([^()]*?)\s*\)$/i
const NUMBER = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value))
}

// "12", "12.5" or "50%" to a number, a percentage scaled to `percentOf`;
// NaN for anything else, or for a percentage where none is allowed.
function colorNumber(token, percentOf, unit) {
  let text = String(token)
  let scale = 1
  if (text.slice(-1) === "%") {
    if (!percentOf) return NaN
    text = text.slice(0, -1)
    scale = percentOf / 100
  } else if (unit && text.slice(-unit.length).toLowerCase() === unit) {
    text = text.slice(0, -unit.length)
  }
  return NUMBER.test(text) ? Number(text) * scale : NaN
}

function hexByte(value) {
  const hex = Math.round(clamp(value, 0, 255)).toString(16)
  return hex.length === 1 ? "0" + hex : hex
}

// Channels to Qt's "#AARRGGBB" -- note the alpha first, unlike CSS.
function qtColor(r, g, b, a) {
  return "#" + hexByte(a * 255) + hexByte(r) + hexByte(g) + hexByte(b)
}

function hueToChannel(p, q, t) {
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

// The arguments of rgb()/hsl(): "a, b, c[, d]" or "a b c[ / d]".
function colorArguments(inner) {
  let parts
  if (inner.indexOf(",") >= 0) {
    parts = inner.split(",").map(part => part.trim())
  } else {
    const halves = inner.split("/")
    if (halves.length > 2) return null
    parts = halves[0].trim().split(/\s+/)
    if (halves.length === 2) parts.push(halves[1].trim())
  }
  return (parts.length === 3 || parts.length === 4) && parts.every(part => part !== "") ? parts : null
}

// The whole trimmed text as a CSS colour -- #rgb, #rgba, #rrggbb, #rrggbbaa,
// rgb()/rgba() or hsl()/hsla() -- to a Qt "#AARRGGBB" string built here from
// parsed numbers, never the text itself; "" for anything else.
function colorSwatch(text) {
  const trimmed = String(text || "").trim()
  if (!trimmed || trimmed.length > COLOR_LENGTH) return ""
  const hex = trimmed.match(HEX_COLOR)
  if (hex) {
    let digits = hex[1]
    if (digits.length <= 4) digits = digits.split("").map(d => d + d).join("")
    const channel = i => parseInt(digits.slice(i * 2, i * 2 + 2), 16)
    return qtColor(channel(0), channel(1), channel(2), digits.length === 8 ? channel(3) / 255 : 1)
  }
  const call = trimmed.match(FUNC_COLOR)
  if (!call) return ""
  const parts = colorArguments(call[2])
  if (!parts) return ""
  const alpha = parts.length === 4 ? colorNumber(parts[3], 1) : 1
  if (isNaN(alpha)) return ""
  const a = clamp(alpha, 0, 1)
  if (call[1].toLowerCase().charAt(0) === "r") {
    const channels = parts.slice(0, 3).map(part => colorNumber(part, 255))
    if (channels.some(isNaN)) return ""
    return qtColor(channels[0], channels[1], channels[2], a)
  }
  const hue = colorNumber(parts[0], 0, "deg")
  const sat = colorNumber(parts[1], 1)
  const light = colorNumber(parts[2], 1)
  if (isNaN(hue) || isNaN(sat) || isNaN(light)) return ""
  // Saturation and lightness without "%" are read as percentages, as CSS
  // Color 4 allows; written with it they are already 0..1.
  const s = clamp(parts[1].slice(-1) === "%" ? sat : sat / 100, 0, 1)
  const l = clamp(parts[2].slice(-1) === "%" ? light : light / 100, 0, 1)
  const h = ((hue % 360) + 360) % 360 / 360
  if (s === 0) return qtColor(l * 255, l * 255, l * 255, a)
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return qtColor(hueToChannel(p, q, h + 1 / 3) * 255, hueToChannel(p, q, h) * 255,
                 hueToChannel(p, q, h - 1 / 3) * 255, a)
}

// A swatch string as colorSwatch writes it; ResultRow checks again before use.
function isSwatch(value) {
  return typeof value === "string" && /^#[0-9a-f]{8}$/.test(value)
}

// ------------------------------------------------------------- strings ----

// strings: what Menu.qml passes in to write the text in the display
// language, { t(key, english), tn(key, count, forms), number(value),
// monthShort(index) }. Without it the English text and plain digits stand,
// which is what the Node tests check.
const ENGLISH = {
  t: (key, english) => english,
  tn: (key, count, forms) => (count === 1 ? forms.one : forms.other),
  number: value => String(value)
}

function textFor(strings) {
  return strings && typeof strings.t === "function" ? strings : ENGLISH
}

// One plural entry filled with its count.
function counted(text, key, count, forms) {
  return text.tn(key, count, forms).replace("%1", () => text.number(count))
}

// ------------------------------------------------------------- filters ----

// The type filter, as in omacast: Text holds only what is none of the others.
const FILTERS = [
  { id: "all", label: "All Types", kind: "", noun: "" },
  { id: "text", label: "Text", kind: "text", noun: "text" },
  { id: "images", label: "Images", kind: "image", noun: "images" },
  { id: "files", label: "Files", kind: "file", noun: "files" },
  { id: "links", label: "Links", kind: "link", noun: "links" },
  { id: "colors", label: "Colors", kind: "color", noun: "colors" }
]

function filterAt(index) {
  return FILTERS[index] || FILTERS[0]
}

function filterIndex(id) {
  for (let i = 0; i < FILTERS.length; i++) if (FILTERS[i].id === id) return i
  return -1
}

function entryKind(entry) {
  if (!entry) return ""
  return entry.type === "image" ? "image" : entry.kind || "text"
}

function matchesFilter(entry, filterId) {
  const filter = FILTERS[filterIndex(filterId)]
  return !filter || !filter.kind || entryKind(entry) === filter.kind
}

// What the list says when the history has nothing of the filter's type; ""
// when it does, or for All.
function emptyFilterText(entries, filterId, strings) {
  const filter = FILTERS[filterIndex(filterId)]
  if (!filter || !filter.kind) return ""
  if ((entries || []).some(entry => entryKind(entry) === filter.kind)) return ""
  return textFor(strings).t("clipboard.none." + filter.id, "No " + filter.noun + " in clipboard history")
}

// One raw history value to { index, type, ... }, or null for anything not a
// usable entry. `index` is the value's position in the snapshot, including
// any entries that were dropped.
function normalizeEntry(value, index, imageDir) {
  if (typeof value === "string") {
    return value.trim() ? textEntry(index, value) : null
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  if (value.type === "text") {
    if (typeof value.text !== "string" || !value.text.trim()) return null
    return textEntry(index, value.text)
  }
  if (value.type === "image") {
    if (!isSafeImagePath(value.path, imageDir) || !isImageMime(value.mime)) return null
    const capturedAt = typeof value.capturedAt === "string" ? value.capturedAt.slice(0, MAX_CAPTURED_AT_LENGTH) : ""
    return { index: index, type: "image", path: value.path, mime: value.mime, capturedAt: capturedAt }
  }
  return null
}

// The history file's text to its usable entries, newest first, at most
// MAX_ENTRIES. Malformed input is an empty list, never an exception.
function parseHistory(json, imageDir) {
  let values
  try {
    values = JSON.parse(String(json || ""))
  } catch (error) {
    return []
  }
  if (!Array.isArray(values)) return []
  const entries = []
  for (let i = 0; i < values.length && i < MAX_SCAN && entries.length < MAX_ENTRIES; i++) {
    const entry = normalizeEntry(values[i], i, imageDir)
    if (entry) {
      entry.search = foldText(searchableText(entry))
      entries.push(entry)
    }
  }
  return entries
}

// ----------------------------------------------------------- matching ----

// Lower case without accents, so "cafe" finds "Café". normalize() is
// guarded: an engine without it still matches case-insensitively.
function foldText(text) {
  const lower = String(text || "").toLowerCase()
  return typeof lower.normalize === "function" ? lower.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : lower
}

function searchableText(entry) {
  if (entry.type === "image") return "image " + entry.mime + " " + entry.capturedAt
  return entry.text
}

// Every word of the query appears somewhere in the entry's full text.
function matches(entry, query) {
  const words = foldText(query).trim().split(/\s+/).filter(word => word !== "")
  if (words.length === 0) return true
  const haystack = entry.search !== undefined ? entry.search : foldText(searchableText(entry))
  return words.every(word => haystack.indexOf(word) >= 0)
}

// --------------------------------------------------------------- rows ----

// The first line with something on it, whitespace collapsed and cut to
// LABEL_LENGTH. Control characters are left for MenuModel.sanitizeRow, the
// gate every row passes on its way to the list.
function textLabel(text) {
  const head = String(text || "").slice(0, LABEL_SCAN)
  const lines = head.split(/[\r\n\u2028\u2029]/)
  let line = ""
  for (let i = 0; i < lines.length && !line; i++) line = lines[i].replace(/\s+/g, " ").trim()
  if (!line) line = head.replace(/\s+/g, " ").trim()
  return line.length > LABEL_LENGTH ? line.slice(0, LABEL_LENGTH - 1) + "…" : line
}

function textDetail(entry, strings) {
  const text = textFor(strings)
  if (entry.kind === "file") return counted(text, "clipboard.files", entry.fileCount, { one: "%1 file", other: "%1 files" })
  if (entry.kind === "link") {
    const link = text.t("clipboard.link", "Link")
    return entry.host ? link + " · " + entry.host : link
  }
  if (entry.kind === "color") return text.t("clipboard.color", "Color")
  return counted(text, "clipboard.lines", entry.lineCount, { one: "%1 line", other: "%1 lines" }) + " · "
    + counted(text, "clipboard.chars", entry.text.length, { one: "%1 char", other: "%1 chars" })
}

function textIcon(entry) {
  if (entry.kind === "file") return FILE_ICON
  if (entry.kind === "link") return LINK_ICON
  if (entry.kind === "color") return COLOR_ICON
  return TEXT_ICON
}

// When a copy was made, from its file's mtime (seconds): relative while
// recent ("5 min ago"), the date and time after a week ("26 Nov 2026 15:42").
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
function ageText(seconds, nowMs, strings) {
  if (typeof seconds !== "number" || !isFinite(seconds) || seconds <= 0) return ""
  const text = textFor(strings)
  const now = typeof nowMs === "number" ? nowMs : Date.now()
  const age = Math.max(0, Math.floor(now / 1000 - seconds))
  const ago = (key, english, n) => text.t(key, english).replace("%1", () => text.number(n))
  if (age < 60) return text.t("time.justNow", "just now")
  if (age < 3600) return ago("time.minutesAgo", "%1 min ago", Math.floor(age / 60))
  if (age < 86400) return ago("time.hoursAgo", "%1 h ago", Math.floor(age / 3600))
  if (age < 7 * 86400) return ago("time.daysAgo", "%1 d ago", Math.floor(age / 86400))
  const d = new Date(seconds * 1000)
  const pad = n => (n < 10 ? "0" : "") + n
  const month = typeof text.monthShort === "function" ? text.monthShort(d.getMonth()) : MONTHS[d.getMonth()]
  return d.getDate() + " " + month + " " + d.getFullYear() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes())
}

// Omarchy keeps one file per image content: copying the same image again
// gives its entry a new capturedAt ("%A %H:%M") but leaves the file's mtime
// at the first copy. The mtime is the copy time only while the two agree to
// the minute (one minute either way, for the time the capture took); a
// capturedAt without a time cannot disagree.
function mtimeIsCaptureTime(capturedAt, seconds) {
  const m = /(\d{1,2}):(\d{2})\s*$/.exec(String(capturedAt || ""))
  if (!m || typeof seconds !== "number" || !isFinite(seconds)) return true
  const d = new Date(seconds * 1000)
  const diff = Math.abs(Number(m[1]) * 60 + Number(m[2]) - (d.getHours() * 60 + d.getMinutes()))
  return Math.min(diff, 1440 - diff) <= 1
}

// A re-copied image gets no age: its title already says when it was copied.
function imageDetail(entry, times, nowMs, strings) {
  const parts = [textFor(strings).t("clipboard.image", "Image"), entry.mime]
  const seconds = times ? times[entry.path] : undefined
  if (!mtimeIsCaptureTime(entry.capturedAt, seconds)) return parts.join(" · ")
  const when = times ? ageText(seconds, nowMs, strings) : ""
  if (when) parts.push(when)
  else if (entry.capturedAt) parts.push(entry.capturedAt)
  return parts.join(" · ")
}

// ------------------------------------------------------------ previews ----
// A copied image is never drawn, opened or copied from the path in the
// history. Once per read, IMAGE_LINK_PROGRAM checks each image file and
// gives Omni a private reference to the very file it checked; thumbnails,
// Open, Copy and Paste use only that reference (imageFiles).

// Omarchy's image folder, and Omni's private folder of references to the
// files that passed, for a state home ($XDG_STATE_HOME or ~/.local/state).
function imageDirFor(stateHome) {
  return stateHome + "/omarchy/clipboard-images/"
}

function linkDirFor(stateHome) {
  return stateHome + "/omarchy-menu-omni/clipboard-images/"
}

// The check copies at most this much in one read, when the private folder
// is on another file system than Omarchy's (no hard link possible there).
const MAX_COPY_BYTES = 268435456  // 256 MiB
const LINK_DEADLINE = 10

// perl -e IMAGE_LINK_PROGRAM -- STATE MAX_BYTES COPY_BUDGET NAME...
// - $STATE/omarchy and its clipboard-images are opened without following a
//   symlink, and each handle must be a directory the user owns. Every later
//   path goes through a checked handle (/proc/self/fd/N/...), so no folder
//   can be swapped between its check and its use.
// - Omni's private folder, $STATE/omarchy-menu-omni/clipboard-images, is
//   made 0700 when there is something to put in it. It must be a real
//   directory the user owns with no group or other bits, inside Omni's state
//   folder (the user's, not group or other writable; it may be a symlink,
//   as for the settings).
// - Each name is opened with O_NOFOLLOW | O_NONBLOCK (a symlink is refused,
//   a FIFO cannot stall it) and the handle must be a regular file the user
//   owns and no one else may write to (a link shares it), 1 byte to
//   MAX_BYTES.
// - That file is hard-linked to a temporary name, kept only if the link is
//   the inode of the open handle, and renamed into place. Where no link can
//   be made (another file system), the bytes are copied from the checked
//   handle into a 0600 file with the source's mtime, at most COPY_BUDGET
//   bytes per run. An entry that still matches (the same inode, or a copy
//   of the same size and mtime) is kept as it is.
// - Every other entry named like an image is removed (a temporary file once
//   it is a minute old), so the folder holds only what this run verified,
//   and "name\tsize\tmtime\0" is printed for each of those files, nothing
//   else.
// A refused folder prints nothing and exits 1.
const IMAGE_LINK_PROGRAM = [
  "use strict; use warnings; use Fcntl qw(:DEFAULT :mode);",
  "my ($state, $max, $budget, @names) = @ARGV;",
  "exit 1 unless defined $budget && $state =~ m{\\A/} && $max =~ /\\A[0-9]{1,10}\\z/ && $budget =~ /\\A[0-9]{1,12}\\z/;",
  "splice(@names, " + MAX_ENTRIES + ") if @names > " + MAX_ENTRIES + ";",
  "my $NAME = qr/\\A[A-Za-z0-9][A-Za-z0-9._+-]{0,254}\\z/;",
  "umask 0077;",
  "my @held;",
  "sub dir_fd {",
  "  my ($path, $flags, $deny) = @_;",
  "  sysopen(my $dh, $path, O_RDONLY | O_DIRECTORY | $flags) or return '';",
  "  my @st = stat($dh);",
  "  return '' unless @st && S_ISDIR($st[2]) && $st[4] == $< && !($st[2] & $deny);",
  "  push @held, $dh;",
  "  return '/proc/self/fd/' . fileno($dh);",
  "}",
  "sub copy_bytes {",
  "  my ($in, $out, $left) = @_;",
  "  while ($left > 0) {",
  "    my $got = sysread($in, my $buf, $left > 65536 ? 65536 : $left);",
  "    return 0 unless $got;",
  "    for (my $at = 0; $at < $got;) {",
  "      my $put = syswrite($out, $buf, $got - $at, $at);",
  "      return 0 unless $put;",
  "      $at += $put;",
  "    }",
  "    $left -= $got;",
  "  }",
  "  return 1;",
  "}",
  "my $src = dir_fd(\"$state/omarchy\", O_NOFOLLOW, 0);",
  "$src &&= dir_fd(\"$src/clipboard-images\", O_NOFOLLOW, 0);",
  "@names = () unless $src;",
  "mkdir(\"$state/omarchy-menu-omni\", 0700) if @names;",
  "my $omni = dir_fd(\"$state/omarchy-menu-omni\", 0, 0022) or exit 1;",
  "mkdir(\"$omni/clipboard-images\", 0700) if @names;",
  "my $dst = dir_fd(\"$omni/clipboard-images\", O_NOFOLLOW, 0077) or exit 1;",
  "my ($out, $n, %seen, %done) = ('', 0);",
  "for my $name (@names) {",
  "  next if $seen{$name}++ || $name !~ $NAME;",
  "  sysopen(my $fh, \"$src/$name\", O_RDONLY | O_NOFOLLOW | O_NONBLOCK) or next;",
  "  my @st = stat($fh);",
  "  next unless @st && S_ISREG($st[2]) && $st[4] == $< && !($st[2] & 0022) && $st[7] > 0 && $st[7] <= $max;",
  "  my @old = lstat(\"$dst/$name\");",
  "  my $ok = @old && S_ISREG($old[2]) && $old[4] == $<",
  "    && (($old[0] == $st[0] && $old[1] == $st[1]) || ($old[3] == 1 && $old[7] == $st[7] && $old[9] == $st[9]));",
  "  if (!$ok) {",
  "    my $tmp = \"$dst/.new.\" . $$ . '.' . ++$n;",
  "    if (link(\"$src/$name\", $tmp)) {",
  "      my @new = lstat($tmp);",
  "      $ok = @new && $new[0] == $st[0] && $new[1] == $st[1];",
  "    } elsif ($budget >= $st[7] && sysopen(my $copy, $tmp, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0600)) {",
  "      $budget -= $st[7];",
  "      $ok = copy_bytes($fh, $copy, $st[7]) && utime($st[8], $st[9], $copy);",
  "      $ok = close($copy) && $ok;",
  "    }",
  "    $ok = $ok && rename($tmp, \"$dst/$name\");",
  "    unlink($tmp) unless $ok;",
  "  }",
  "  next unless $ok;",
  "  $done{$name} = 1;",
  "  $out .= \"$name\\t$st[7]\\t$st[9]\\0\";",
  "}",
  "opendir(my $dh, $dst) or exit 1;",
  "for my $entry (readdir $dh) {",
  "  next if $done{$entry};",
  "  my @es = lstat(\"$dst/$entry\") or next;",
  "  next if S_ISDIR($es[2]);",
  "  unlink(\"$dst/$entry\") if $entry =~ $NAME || ($entry =~ /\\A\\.new\\.[0-9]+\\.[0-9]+\\z/ && time - $es[10] > 60);",
  "}",
  "closedir($dh);",
  "print $out;",
  "exit($src ? 0 : 1);"
].join("\n")

function isStateHome(stateHome) {
  return typeof stateHome === "string" && stateHome.charAt(0) === "/" && stateHome.length <= 1024
    && stateHome.indexOf("\u0000") < 0
}

// The check for one read, bounded in time, with the image entries' file
// names (each once) as arguments; its output is bounded by their number. It
// runs even with no image, so references to images that left the history
// are removed. null without a usable state home.
function imageLinkCommand(stateHome, entries) {
  if (!isStateHome(stateHome)) return null
  const dir = imageDirFor(stateHome)
  const names = []
  for (const entry of entries || []) {
    if (entry.type !== "image" || !isSafeImagePath(entry.path, dir)) continue
    const name = entry.path.slice(dir.length)
    if (names.length < MAX_ENTRIES && names.indexOf(name) < 0) names.push(name)
  }
  return ["timeout", "-k", "1", String(LINK_DEADLINE), "perl", "-e", IMAGE_LINK_PROGRAM, "--",
          stateHome, String(MAX_IMAGE_BYTES), String(MAX_COPY_BYTES)].concat(names)
}

const DIGITS_PATTERN = /^[0-9]{1,15}$/

// One helper record, "name\tsize\tmtime"; null if malformed.
function linkRecord(record) {
  const fields = record.split("\t")
  if (fields.length !== 3 || !IMAGE_NAME_PATTERN.test(fields[0])
      || !DIGITS_PATTERN.test(fields[1]) || !DIGITS_PATTERN.test(fields[2])) return null
  return { name: fields[0], bytes: Number(fields[1]), mtime: Number(fields[2]) }
}

function linkRecords(text) {
  // The piece after the last NUL is an unfinished record (a helper cut off
  // by its deadline), never a whole one.
  return String(text || "").split("\u0000").slice(0, -1).map(linkRecord).filter(r => r !== null)
}

// { name: path } for the image entries; a name read back is looked up with
// a type check, so a record named like an Object property finds nothing.
function imageNames(entries) {
  const names = {}
  for (const entry of entries || []) {
    if (entry.type === "image" && typeof entry.path === "string")
      names[entry.path.slice(entry.path.lastIndexOf("/") + 1)] = entry.path
  }
  return names
}

// The helper's output to { path: private file } for the images that passed:
// what a thumbnail is drawn from and what Open, Copy and Paste use. Only
// files of an image entry, not empty and at most `maxBytes`, count -- a
// record for anything else is ignored.
function imageFiles(text, entries, linkDir, maxBytes) {
  const limit = typeof maxBytes === "number" ? maxBytes : MAX_IMAGE_BYTES
  const files = {}
  if (typeof linkDir !== "string" || linkDir.charAt(0) !== "/" || linkDir.slice(-1) !== "/") return files
  const names = imageNames(entries)
  for (const r of linkRecords(text)) {
    const path = names[r.name]
    if (typeof path === "string" && r.bytes > 0 && r.bytes <= limit) files[path] = linkDir + r.name
  }
  return files
}

// The helper's output to { path: mtime } for the images that passed: when
// each was copied, for the row's detail.
function imageTimes(text, entries) {
  const names = imageNames(entries)
  const times = {}
  for (const r of linkRecords(text)) {
    const path = names[r.name]
    if (typeof path === "string" && r.mtime > 0) times[path] = r.mtime
  }
  return times
}

// A private file from imageFiles for `path`: absolute, and the same file name.
function isImageFile(file, path) {
  return typeof file === "string" && file.charAt(0) === "/" && file.length <= MAX_PATH_LENGTH
    && file.indexOf("\u0000") < 0 && typeof path === "string"
    && file.slice(file.lastIndexOf("/")) === path.slice(path.lastIndexOf("/"))
}

// A file URL for an image path, every segment percent-encoded so a "#" or
// "?" in a name cannot end the path early. "" for anything not absolute.
function imageSource(path) {
  if (typeof path !== "string" || path.charAt(0) !== "/" || path.indexOf("\u0000") >= 0) return ""
  return "file://" + path.split("/").map(encodeURIComponent).join("/")
}

// The menu's row shape (queryRow in Menu.qml), every field on every row; see
// Windows.toWindowRow. Only the history index travels in the row: the
// controller looks the entry up again when it is acted on.
// `files` (imageFiles) decides which images get a thumbnail: `imagePath` is
// Omni's private reference to the checked file, "" on every other row.
function toClipboardRow(entry, files, times, nowMs, strings) {
  const isImage = entry.type === "image"
  const file = isImage && files ? files[entry.path] : undefined
  const imageReady = isImage && isImageFile(file, entry.path)
  return {
    itemId: "clipboard:" + entry.index,
    disabled: isImage && !imageReady,
    kind: "clipboard",
    icon: isImage ? IMAGE_ICON : textIcon(entry),
    iconFont: "",
    appIcon: "",
    appId: "",
    label: isImage ? (entry.capturedAt ? textFor(strings).t("clipboard.imageFrom", "Image from %1").replace("%1", () => entry.capturedAt)
      : textFor(strings).t("clipboard.image", "Image")) : textLabel(entry.text),
    target: String(entry.index),
    detail: isImage ? imageDetail(entry, times, nowMs, strings) : textDetail(entry, strings),
    path: "",
    imagePath: imageReady ? file : "",
    // A colour entry's swatch, Qt "#AARRGGBB" from colorSwatch; "" otherwise.
    swatch: !isImage && isSwatch(entry.swatch) ? entry.swatch : "",
    childCount: 0,
    action: "",
    provider: "",
    score: 0,
    section: "",
    trailText: ""
  }
}

// `filterId` is a FILTERS id; anything else (or none) shows every type.
function clipboardRows(entries, query, files, filterId, times, strings) {
  const nowMs = Date.now()
  return (entries || []).filter(entry => matchesFilter(entry, filterId) && matches(entry, query))
    .map(entry => toClipboardRow(entry, files, times, nowMs, strings))
}

function entryAt(entries, index) {
  if (!isHistoryIndex(index)) return null
  const wanted = Number(index)
  for (const entry of entries || []) if (entry.index === wanted) return entry
  return null
}

// ----------------------------------------------------------- commands ----

// Pasting and copying finish in well under a second; the deadline only
// stops a helper that hangs (wl-copy waiting on a compositor that is gone).
const HELPER_DEADLINE = 10

function bounded(argv) {
  return ["timeout", "-k", "1", String(HELPER_DEADLINE)].concat(argv)
}

// An HTTP(S) link in the selected text, or the whole text if it is a bare
// domain. Never treat other schemes or leading options as launch targets.
function textLink(text) {
  const url = text.match(/https?:\/\/[^\s"'<>\\\x00-\x1f\x7f]+/i)
  if (url) return url[0]
  const domain = text.trim().match(/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:\/[^\s"'<>\\\x00-\x1f\x7f]*)?$/i)
  return domain ? "https://" + domain[0] : ""
}

// ------------------------------------------------------- paste target ----
// Terminals paste with Ctrl+Shift+V, every other window with Shift+Insert,
// as Omarchy's universal paste does (default/hypr/bindings/clipboard.lua).
// The window is the one that had focus under the launcher: Hyprland's
// active window stays the last focused client while a layer surface holds
// the keyboard. It is a terminal when Hyprland tagged it "terminal" (Omarchy's
// default/hypr/apps/terminals.lua) or its class is on this fixed list. Only
// the resulting token, "terminal" or "app", ever reaches a command.
const TERMINAL_CLASSES = [
  "alacritty", "kitty", "foot", "footclient", "com.mitchellh.ghostty", "ghostty",
  "org.wezfurlong.wezterm", "wezterm", "org.kde.konsole", "konsole",
  "org.gnome.terminal", "gnome-terminal", "gnome-terminal-server",
  "org.gnome.ptyxis", "ptyxis", "herdr"
]
const ACTIVE_WINDOW_BYTES = 65536
const MAX_TAGS = 64

// A fixed script, bounded in time and output; nothing is interpolated.
function activeWindowCommand() {
  return ["bash", "-c", "timeout -k 1 2 hyprctl -j activewindow | head -c " + ACTIVE_WINDOW_BYTES]
}

// `hyprctl -j activewindow` output to "terminal" or "app"; anything
// unreadable is "app", the Shift+Insert every Omarchy terminal also takes.
function pasteModeFor(json) {
  const text = String(json || "")
  if (!text || text.length >= ACTIVE_WINDOW_BYTES) return "app"
  let window
  try {
    window = JSON.parse(text)
  } catch (error) {
    return "app"
  }
  if (!window || typeof window !== "object" || Array.isArray(window)) return "app"
  const tags = Array.isArray(window.tags) ? window.tags.slice(0, MAX_TAGS) : []
  // Dynamic tags carry a trailing "*".
  if (tags.some(tag => typeof tag === "string" && tag.replace(/\*$/, "") === "terminal")) return "terminal"
  const windowClass = typeof window.class === "string" && window.class.length <= 256 ? window.class.toLowerCase() : ""
  return windowClass && TERMINAL_CLASSES.indexOf(windowClass) >= 0 ? "terminal" : "app"
}

function pasteMode(mode) {
  return mode === "terminal" ? "terminal" : "app"
}

// perl -e IMAGE_COPY_PROGRAM -- MIME FILE: opens Omni's private reference
// without following a symlink, checks the handle (a regular file the user
// owns that no one else may write to, 1 byte to MAX_IMAGE_BYTES) and makes
// that very handle wl-copy's stdin, so the file checked is the file copied;
// nothing reopens the path.
const IMAGE_COPY_PROGRAM = [
  "use strict; use warnings; use Fcntl qw(:DEFAULT :mode); use POSIX ();",
  "my ($mime, $path) = @ARGV;",
  "exit 1 unless defined $path && $mime =~ m{\\Aimage/[a-z0-9.+-]{1,122}\\z};",
  "sysopen(my $fh, $path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK) or exit 1;",
  "my @st = stat($fh);",
  "exit 1 unless @st && S_ISREG($st[2]) && $st[4] == $< && !($st[2] & 0022) && $st[7] > 0",
  "  && $st[7] <= " + MAX_IMAGE_BYTES + ";",
  "my $flags = fcntl($fh, F_GETFL, 0) or exit 1;",
  "fcntl($fh, F_SETFL, $flags & ~O_NONBLOCK) or exit 1;",
  "defined(POSIX::dup2(fileno($fh), 0)) or exit 1;",
  "exec('wl-copy', '--type', $mime) or exit 1;"
].join("\n")

// Fixed scripts; clipboard text is private and can exceed the argument
// size limit, so send it verbatim on stdin. An image goes to wl-copy through
// IMAGE_COPY_PROGRAM with its validated mime type ($2), from its private
// file ($3); the program is $4. omarchy-clipboard-paste-file is not used: it
// reopens the path it is given, and always sends Shift+Insert.
// $1 is the paste mode token. Delay the paste as Omarchy does, and never send
// a paste key if the copy failed.
const PASTE_KEYS = 'sleep 0.15 && if [ "$1" = terminal ]; then wtype -M ctrl -M shift -k v -m shift -m ctrl;'
  + " else wtype -M shift -k Insert -m shift; fi"
const PASTE_SCRIPT = "wl-copy && " + PASTE_KEYS
const IMAGE_PASTE_SCRIPT = 'perl -e "$4" -- "$2" "$3" && ' + PASTE_KEYS
const OPEN_TEXT_SCRIPT = [
  "file=$(mktemp -t omni-clipboard.XXXXXXXXXX.txt) || exit 1",
  'if cat >"$file"; then printf "%s" "$file"; else rm -f -- "$file"; exit 1; fi'
].join("\n")

// `mode` is the paste target ("terminal" or "app", see pasteModeFor); only
// pasting uses it. `files` (imageFiles) holds the private files images are
// acted on from; an image without one has no action.
function actionFor(entry, binDir, operation, files, mode) {
  if (!entry || !binDir) return null
  if (operation !== "paste" && operation !== "copy" && operation !== "open") return null
  if (entry.type === "image") {
    if (!isImageMime(entry.mime) || typeof entry.path !== "string" || entry.path.charAt(0) !== "/" || !files) return null
    const file = files[entry.path]
    if (!isImageFile(file, entry.path)) return null
    if (operation === "open") return { command: ["omasnap", "--notify", file] }
    if (operation === "copy") return { command: bounded(["perl", "-e", IMAGE_COPY_PROGRAM, "--", entry.mime, file]) }
    return { command: bounded(["bash", "-c", IMAGE_PASTE_SCRIPT, "omni-paste", pasteMode(mode), entry.mime, file,
                               IMAGE_COPY_PROGRAM]) }
  }
  if (entry.type !== "text" || typeof entry.text !== "string" || !entry.text) return null
  if (operation === "open") {
    const link = textLink(entry.text)
    if (link && link.length <= 8192) return { command: [binDir + "/omarchy-launch-browser", link] }
    return { command: bounded(["bash", "-c", OPEN_TEXT_SCRIPT]), input: entry.text, edit: true }
  }
  const argv = operation === "copy" ? ["wl-copy"] : ["bash", "-c", PASTE_SCRIPT, "omni-paste", pasteMode(mode)]
  return { command: bounded(argv), input: entry.text }
}

// Omarchy's clipboard helpers come with its clipboard service (4.5+), so
// this one being there says the history can be. Images never go through it.
function helpersCheckCommand(binDir) {
  return ["timeout", "-k", "1", "2", "test", "-x", binDir + "/omarchy-clipboard-paste-file"]
}

if (typeof module !== "undefined") {
  module.exports = {
    MAX_HISTORY_BYTES,
    MAX_ENTRIES,
    MAX_IMAGE_BYTES,
    LABEL_LENGTH,
    FILTERS,
    filterAt,
    filterIndex,
    matchesFilter,
    emptyFilterText,
    fileCount,
    wholeLink,
    linkHost,
    colorSwatch,
    isSwatch,
    isHistoryIndex,
    isImageMime,
    isSafeImagePath,
    normalizeEntry,
    parseHistory,
    foldText,
    matches,
    textLabel,
    toClipboardRow,
    clipboardRows,
    entryAt,
    MAX_COPY_BYTES,
    IMAGE_LINK_PROGRAM,
    IMAGE_COPY_PROGRAM,
    imageDirFor,
    linkDirFor,
    imageLinkCommand,
    imageFiles,
    imageTimes,
    ageText,
    mtimeIsCaptureTime,
    imageSource,
    actionFor,
    TERMINAL_CLASSES,
    activeWindowCommand,
    pasteModeFor,
    helpersCheckCommand
  }
}
