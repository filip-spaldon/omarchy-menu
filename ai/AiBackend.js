.pragma library
.import "AiConfig.js" as AiConfig
.import "AiAdapters.js" as AiAdapters

// AiBackend: owns the AI-mode state machine, the single active AiSession,
// generation-ID guarding, raw/pending/displayed text buffering, and the
// bounded adaptive display drain. See implementation plan §2-§4, §16-§17.
//
// This file never touches Quickshell.Process or Quickshell.execDetached
// directly — Find.qml owns every actual OS-facing call (spawning the
// tracked Process, and the fire-and-forget cleanup/terminal calls) and this
// module only ever hands back plain data (argv arrays, snapshots). That
// keeps "what to run" (here) cleanly separated from "how to run it" (QML),
// and sidesteps any ambiguity around whether a `.pragma library` script can
// reach the Quickshell C++ singleton API.
//
// Architectural invariant: only one AiSession is ever active. Every
// callback from process I/O is tagged with the generation it belongs to;
// handleLine/handleExit silently drop anything that doesn't match the
// generation of the currently active session (see isStale()).

var State = {
  Idle: "idle",
  Starting: "starting",
  Running: "running",
  Draining: "draining",
  Ready: "ready",
  Handoff: "handoff",
  Error: "error"
}

// ---------------------------------------------------------------- drain ---
//
// Streaming "typewriter" law (third iteration, after live-overlay feedback
// that BOTH previous formulas still burst: the backlog-proportional
// catch-up revealed ~8% of whatever was pending per 16ms frame, so a large
// CLI chunk — codex whole-item deltas, claude sentence-sized deltas landing
// together — became a visible on-screen dump, and the old 300ms hard drain
// deadline flooded the whole tail out the moment the process exited).
//
// The replacement is rate-over-TIME, never rate-over-backlog: the reveal
// rate starts at a readable typewriter pace and grows EXPONENTIALLY with
// how long the answer has been revealing, up to a smooth per-frame cap.
// How much text is queued has zero effect on how much one tick shows, so a
// burst from the CLI can never become a burst on screen — it only makes
// the (accelerating) typewriter run longer. Total reveal time grows only
// logarithmically with answer length, so no hard deadline is needed:
//   rate(t) = drainBaseCps * 2^(t / rampDoubleMs), capped at maxCps
// where t counts only ACTIVE reveal time (ticks that had pending text), so
// a mid-answer thinking pause freezes the ramp instead of inflating it.
// All three knobs live in AiConfig (ai.json-overridable): drainBaseCps=60
// start, rampDoubleMs=500 doubling period, maxCps=2400 cap (~38 chars per
// 16ms frame — a fast smooth scroll, not a dump).

// Once Draining starts the process has already exited — the full answer is
// known and nothing new is coming — so the ramp clock simply advances this
// many times faster. The rate stays continuous across the transition and
// keeps the same exponential shape; the tail just accelerates sooner
// instead of ever being dumped by a deadline.
var DRAIN_RAMP_ACCEL = 2

var Activity = {
  None: null,
  Thinking: "thinking",
  Searching: "searching"
}

var currentGeneration = 0
var runtimeConfig = AiConfig.defaults()
var session = null       // active AiSession, or null when idle
var parserState = null   // adapter-owned scratch space for the active session

// ------------------------------------------------------------- config -----

// rawText is the FileView's text() result, or "" if the file doesn't exist.
// Never writes/creates the config file — purely reads whatever text is handed in.
// Returns { config, warning }; the caller (Find.qml) is the one that keeps
// hold of `warning` for display — nothing here needs to remember it.
var configuredConfig = runtimeConfig // what ai.json / the Omarchy default chose

// The config a question to `agentId` runs with: its model is the explicit
// top-level "model" when asking the configured agent, else that agent's
// entry in "models"; its effort comes from "efforts". resumeModel is the
// explicit model only, so the terminal continuation is not pinned to the
// cheap launcher default.
function resolveFor(base, agentId) {
  var next = {}
  for (var k in base) next[k] = base[k]
  next.agent = agentId
  var explicit = (agentId === base.agent && base.model) ? base.model : null
  next.model = explicit || (base.models && base.models[agentId]) || null
  next.effort = (base.efforts && base.efforts[agentId]) || null
  next.resumeModel = explicit
  return next
}

function loadConfig(rawText, omarchyAgent) {
  var result = AiConfig.mergeConfig(rawText, omarchyAgent)
  configuredConfig = result.config
  runtimeConfig = resolveFor(result.config, result.config.agent)
  return result
}

// Local addition (omarchy-menu-omni): the agent can be switched per question
// from the launcher, since the configured one is not always the one with
// usage left. The config object is replaced, never mutated, so a running
// generation keeps the config it was started with. A model pinned in ai.json
// belongs to the configured agent and is dropped for any other.
function setAgent(agentId) {
  var adapter = AiAdapters.get(agentId)
  if (!adapter || adapter.disabledReason) return false
  runtimeConfig = resolveFor(configuredConfig, agentId)
  return true
}

// Adapters that may be offered at all (installed or not): every one except
// those disabled for headless use.
function selectableAgents() {
  var out = []
  for (var i = 0; i < AiConfig.SUPPORTED_AGENTS.length; i++) {
    var adapter = AiAdapters.get(AiConfig.SUPPORTED_AGENTS[i])
    if (adapter && !adapter.disabledReason) out.push({ id: adapter.id, label: adapter.label, binary: adapter.binary })
  }
  return out
}

function getConfig() { return runtimeConfig }

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// Mirrors Find.qml's existing `/^\s*go\s+/i` prefix pattern for the "go "
// web-search mode, but for a configurable prefix (default "ai "). Returns
// the prompt text after the prefix, or null if filterText isn't in AI mode.
function matchPrefix(filterText, prefix) {
  var p = String(prefix === undefined || prefix === null ? runtimeConfig.prefix : prefix).replace(/\s+$/, "")
  if (!p) return null
  var re = new RegExp("^\\s*" + escapeRegExp(p) + "\\s+", "i")
  var m = String(filterText || "").match(re)
  if (!m) return null
  return String(filterText).slice(m[0].length)
}

// What the idle chip should show before any generation has ever started:
// "AI · <Label>" (+ "· <model>" if configured). Pure function of config.
function agentDisplay() {
  var adapter = AiAdapters.get(runtimeConfig.agent)
  return {
    agentId: runtimeConfig.agent,
    agentLabel: adapter ? adapter.label : runtimeConfig.agent,
    binary: adapter ? adapter.binary : runtimeConfig.agent,
    modelLabel: runtimeConfig.model || null,
    effortLabel: runtimeConfig.effort || null,
    supported: adapter !== null && !adapter.disabledReason
  }
}

// -------------------------------------------------------- generation ------

// Starts a brand-new generation, tearing down whatever was active first (at
// most one AiSession is ever alive). Returns { generation, argv } where argv
// is already wrapped for process-group isolation and bounded output (see
// wrapForGroup) and
// ready to assign directly to Process.command — or argv: null if the
// configured agent isn't a known adapter (unsupported-agent config error).
function beginGeneration(promptText) {
  session = null
  parserState = null

  currentGeneration++
  var gen = currentGeneration
  var adapter = AiAdapters.get(runtimeConfig.agent)

  // Frozen at spawn time (plan-adjacent hardening, QA P1-8): if ai.json
  // changes mid-run, resume must still use exactly the agent/model that
  // produced this answer, not whatever the file says by the time Enter is
  // pressed. `runtimeConfig` itself is always replaced wholesale by a fresh
  // object on the next loadConfig() (see AiConfig.mergeConfig), never
  // mutated in place, so holding this reference is enough — no copy needed.
  var frozenConfig = runtimeConfig

  // The question is private: it reaches the agent on stdin only. An adapter
  // whose CLI can only take it as an argument (visible in /proc to every
  // local user) is not run.
  var refusal = adapter ? (adapter.disabledReason
    || (adapter.promptViaStdin ? "" : adapter.label + " cannot take the question privately (on stdin), so it is not used for AI search.")) : ""
  if (refusal) {
    session = {
      generation: gen,
      adapterId: adapter.id,
      agentLabel: adapter.label,
      sessionRef: null,
      state: State.Error,
      activity: null,
      rawText: "", displayedText: "", pendingText: "",
      startedAt: Date.now(),
      canHandoff: false,
      errorMessage: refusal,
      errorKind: "config",
      continuity: "none",
      stderrText: "",
      prompt: promptText,
      config: frozenConfig
    }
    return { generation: gen, argv: null }
  }

  if (!adapter) {
    // Give a targeted hint for agents the user has set via Omarchy's own
    // default-agent system but that don't yet have a headless adapter here.
    // This is far better UX than a generic "unsupported agent" error that
    // implies the user made a mistake in ai.json.
    var knownOmarchyAgents = ["copilot", "grok", "omp", "crush"]
    var isKnownOmarchy = knownOmarchyAgents.indexOf(runtimeConfig.agent) !== -1
    var errorMsg = isKnownOmarchy
      ? runtimeConfig.agent + " does not yet support headless AI mode. " +
        "Switch your Omarchy agent to claude, codex, agy, or pi " +
        "(or set \"agent\" in ~/.local/state/omarchy-menu-omni/ai.json)."
      : "Unsupported agent \"" + runtimeConfig.agent + "\" — check ai.json. " +
        "Supported agents: claude, codex, agy, pi."
    session = {
      generation: gen,
      adapterId: runtimeConfig.agent,
      agentLabel: runtimeConfig.agent,
      sessionRef: null,
      state: State.Error,
      activity: null,
      rawText: "", displayedText: "", pendingText: "",
      startedAt: Date.now(),
      canHandoff: false,
      errorMessage: errorMsg,
      errorKind: "config",
      continuity: "none",
      stderrText: "",
      prompt: promptText,
      config: frozenConfig
    }
    return { generation: gen, argv: null }
  }

  var sessionRef = adapter.capabilities.continuity === "caller-id" ? adapter.createSessionRef() : null

  session = {
    generation: gen,
    adapterId: adapter.id,
    agentLabel: adapter.label,
    sessionRef: sessionRef,
    state: State.Starting,
    activity: null,
    rawText: "", displayedText: "", pendingText: "",
    startedAt: Date.now(),
    canHandoff: false,
    errorMessage: null,
    errorKind: null,
    continuity: adapter.capabilities.continuity,
    stderrText: "",
    prompt: promptText,
    config: frozenConfig,
    // Typewriter ramp state (see tick()): active reveal time accumulated so
    // far, and the fractional-character carry between ticks.
    revealElapsedMs: 0,
    revealCarry: 0
  }
  parserState = {}

  // The prompt is not in argv (it cannot pass as an option, and no other
  // user can read it from /proc): the caller writes `input` to the child's
  // stdin and closes it.
  var argv = adapter.buildRun(promptText, sessionRef, runtimeConfig)
  var input = adapter.buildInput ? adapter.buildInput(promptText) : promptText + "\n"
  return { generation: gen, argv: wrapForGroup(argv), input: input }
}

function isStale(gen) {
  return !session || gen !== session.generation || session.generation !== currentGeneration
}

// -------------------------------------------------------- slot picking ----
//
// Find.qml keeps exactly two Process elements to spawn the agent CLI into
// (ping-pong instead of one, precisely to avoid reusing a single Process
// object mid-teardown). This is the ONE place that decides whether either
// slot may be handed a new command right now — Find.qml calls it both at
// submit time and whenever a slot's process actually exits, passing in the
// two Processes' live `running` values, and never assigns command/running
// itself without going through this first.
//
// Verified Quickshell fact (quickshell/src/io/process.cpp): Process.running
// stays true until the OS process has genuinely exited — even after the
// caller sets running=false to request termination (that only calls
// QProcess::terminate()). Assigning a NEW command + running=true to a
// Process whose running still reads true does not start anything: it
// silently latches a deferred start that fires only once the OLD OS
// process's own exit handling finishes (after its stdout parser flushes any
// remainder and after `exited` is emitted) — by which point any `.gen` tag
// on that Process object has already been overwritten by the new
// assignment, so the OLD run's last stdout/exit events get misattributed to
// the NEW generation (this was a real, confirmed bug — spec §26.4). The
// only correct rule: never assign to a slot whose `running` reads true.
// When both are busy, the caller must queue instead.
function pickFreeSlot(slotABusy, slotBBusy) {
  if (!slotABusy) return "A"
  if (!slotBBusy) return "B"
  return null
}

// ------------------------------------------------------------- events -----

function handleLine(gen, line) {
  if (isStale(gen)) return null
  var adapter = AiAdapters.get(session.adapterId)
  if (!adapter) return snapshot()
  var events
  try {
    events = adapter.parseLine(line, parserState)
  } catch (e) {
    events = []
  }
  for (var i = 0; i < events.length; i++) applyEvent(events[i])
  return snapshot()
}

function applyEvent(ev) {
  if (!ev || !session) return
  if (session.state === State.Starting) session.state = State.Running
  switch (ev.type) {
    case "session":
      // The id goes into the terminal continuation's argv (claude --resume
      // <id>, codex resume <id>), so only a plain id is taken: one that
      // starts with "-" would be read as an option there.
      if (ev.sessionRef && SESSION_REF_PATTERN.test(String(ev.sessionRef))) session.sessionRef = String(ev.sessionRef)
      break
    case "text":
      appendText(ev.text)
      break
    case "activity":
      session.activity = ev.activity
      break
    case "tool":
      break
    case "error":
      setError(ev.message, "adapter")
      break
    default:
      break
  }
}

function appendText(delta) {
  if (!delta || !session) return
  // An answer is capped at ANSWER_TEXT_MAX; what would go past it is dropped.
  var room = ANSWER_TEXT_MAX - session.rawText.length
  if (room <= 0) return
  if (delta.length > room) delta = delta.slice(0, room)
  // EVERY character goes through the paced typewriter in tick() — there is
  // deliberately no first-chunk immediate-render fast path anymore (live
  // feedback: even an 80-char "first sentence" flash reads as a burst, and
  // the CLIs' first delta is often a whole sentence). TTFC is still ~one
  // display tick (16ms) since the drain timer runs the whole time.
  session.rawText += delta
  session.pendingText += delta
}

// A run past its deadline (maxRunSeconds, AiController's timer): shown as an
// error; the controller then stops the process, and its exit changes nothing.
function timeOut(gen) {
  if (isStale(gen)) return null
  if (session.state !== State.Starting && session.state !== State.Running) return null
  setError(session.agentLabel + " took longer than " + runtimeConfig.maxRunSeconds + " s and was stopped", "timeout")
  return snapshot()
}

function setError(message, kind) {
  if (!session) return
  // Nothing drains once in Error state (the display timer only runs for
  // Running/Draining), so any text already received but not yet displayed
  // would otherwise be stranded in pendingText forever — Ctrl+C already
  // copies rawText correctly per §16, but the visible panel should show
  // everything too. This alone only fixes the internal invariant
  // (displayedText === rawText even after an error); the answer panel in
  // Find.qml (aiAnswerText) is what actually renders displayedText
  // alongside errorMessage on Error instead of errorMessage alone — both
  // halves are required for the partial answer to actually be visible.
  if (session.pendingText.length > 0) {
    session.displayedText += session.pendingText
    session.pendingText = ""
  }
  session.state = State.Error
  session.errorMessage = message || "Unknown error"
  session.errorKind = kind || "unknown"
  session.canHandoff = false
  session.activity = null
}

// Only the tail is kept: it is what names the failure.
function handleStderrChunk(gen, chunk) {
  if (isStale(gen)) return
  var text = session.stderrText + String(chunk || "")
  session.stderrText = text.length > STDERR_TEXT_MAX ? text.slice(text.length - STDERR_TEXT_MAX) : text
}

// exitCode: the OS exit code of the (setsid-wrapped) agent process.
function handleExit(gen, exitCode) {
  if (isStale(gen)) return null
  if (session.state === State.Error) return snapshot()

  var adapter = AiAdapters.get(session.adapterId)

  // Defense in depth: no deltas were captured on the way through, but the
  // adapter did see one authoritative final string (e.g. Claude's "result"
  // event carries the full answer even if partial-message deltas were,
  // for some reason, never emitted).
  if (session.rawText.length === 0 && parserState &&
      typeof parserState.finalText === "string" && parserState.finalText.length > 0) {
    appendText(parserState.finalText)
  }

  var producedNothing = session.rawText.length === 0 && session.pendingText.length === 0
  if (exitCode !== 0 || producedNothing) {
    var classification = adapter ? adapter.classifyFailure(exitCode, session.stderrText) : null
    if (!classification) {
      // Unclassified failure — §19 asks to at least log the raw output even
      // when we can't produce a specific message for it.
      if (session.stderrText) console.warn("[omarchy-menu-omni/ai] unclassified failure, raw stderr: " + session.stderrText)
      classification = {
        message: producedNothing
          ? (session.agentLabel + " produced no output" + (exitCode !== 0 ? " (exit " + exitCode + ")" : ""))
          : (session.agentLabel + " exited unexpectedly (exit " + exitCode + ")"),
        kind: "unknown"
      }
    }
    setError(classification.message, classification.kind)
  } else {
    session.state = State.Draining
    if (session.pendingText.length === 0) finishDraining()
  }
  return snapshot()
}

function finishDraining() {
  session.state = State.Ready
  session.canHandoff = session.sessionRef !== null && session.continuity !== "none"
}

// -------------------------------------------------------------- drain -----

// Current reveal rate in chars/sec for a session that has spent
// `elapsedMs` of active reveal time so far: exponential ramp from the
// configured starting pace, doubling every rampDoubleMs, capped at maxCps.
// Deliberately a function of TIME only — never of backlog size (see the
// header comment above: backlog-proportional reveal is what burst).
function rampRateCps(elapsedMs, cfg) {
  var rate = cfg.drainBaseCps * Math.pow(2, elapsedMs / cfg.rampDoubleMs)
  return rate < cfg.maxCps ? rate : cfg.maxCps
}

// Called on a fixed timer (streamFlushMs = tick interval, default 16ms/60Hz
// — see AiConfig.js) while state is running/draining. Returns null on a
// tick that changed nothing visible (nothing pending, or the sub-character
// carry hasn't accumulated a whole char yet) so the caller can skip
// reassigning the QML-bound snapshot property (perf: avoid needless Text
// re-layout).
function tick() {
  if (!session) return null
  if (session.pendingText.length === 0) return null
  var dt = Math.max(1, runtimeConfig.streamFlushMs)
  var cfg = runtimeConfig
  // Rate is sampled BEFORE advancing the clock so the very first active
  // tick reveals at exactly drainBaseCps. `revealCarry` accumulates the
  // fractional character per tick (60cps at 60Hz is <1 char/frame) so the
  // slow start is smooth and no characters are gained or lost to rounding.
  var exact = (rampRateCps(session.revealElapsedMs, cfg) * dt) / 1000 + session.revealCarry
  var chars = Math.floor(exact)
  session.revealCarry = exact - chars
  if (chars > session.pendingText.length) {
    chars = session.pendingText.length
    session.revealCarry = 0
  }
  // The ramp clock counts only ACTIVE reveal time (this branch is behind
  // the pendingText check above), so mid-answer thinking pauses freeze the
  // ramp rather than inflating it. Draining advances the clock faster —
  // see DRAIN_RAMP_ACCEL — but through the same continuous law.
  session.revealElapsedMs += dt * (session.state === State.Draining ? DRAIN_RAMP_ACCEL : 1)
  if (chars > 0) {
    session.displayedText += session.pendingText.slice(0, chars)
    session.pendingText = session.pendingText.slice(chars)
  }
  if (session.state === State.Draining && session.pendingText.length === 0) {
    finishDraining()
    return snapshot()
  }
  return chars > 0 ? snapshot() : null
}

// ------------------------------------------------------------ lifecycle ---

// Full teardown back to Idle. Bumping currentGeneration is not required for
// correctness (isStale() already keys off session identity, and session is
// cleared here), but any in-flight process the caller is about to kill will
// naturally have its late callbacks ignored once session is null.
function cancel() {
  session = null
  parserState = null
}

// -------------------------------------------------------------- render ----

function snapshot() {
  if (!session) {
    var disp = agentDisplay()
    return {
      generation: currentGeneration,
      adapterId: disp.agentId,
      agentLabel: disp.agentLabel,
      modelLabel: disp.modelLabel,
      effortLabel: disp.effortLabel,
      supported: disp.supported,
      sessionRef: null,
      state: State.Idle,
      activity: null,
      rawText: "", displayedText: "", pendingText: "",
      prompt: "",
      canHandoff: false,
      errorMessage: disp.supported ? null : ("Unsupported agent \"" + disp.agentId + "\" in ai.json"),
      errorKind: disp.supported ? null : "config",
      continuity: "none"
    }
  }
  return {
    generation: session.generation,
    adapterId: session.adapterId,
    agentLabel: session.agentLabel,
    // Reflects the config frozen at spawn time, not whatever ai.json says
    // right now — a mid-run edit shouldn't make the chip flicker to a model
    // this answer wasn't actually generated with (QA P1-8).
    modelLabel: (session.config && session.config.model) || null,
    effortLabel: (session.config && session.config.effort) || null,
    supported: true,
    sessionRef: session.sessionRef,
    state: session.state,
    activity: session.activity,
    rawText: session.rawText,
    displayedText: session.displayedText,
    pendingText: session.pendingText,
    prompt: session.prompt || "",
    canHandoff: session.canHandoff,
    errorMessage: session.errorMessage,
    errorKind: session.errorKind,
    continuity: session.continuity
  }
}

// -------------------------------------------------------------- handoff ---

// Only valid once Ready + canHandoff. Returns argv for the CLI's own resume
// command (never a shell string) or null when handoff isn't currently safe.
// Uses the config frozen at spawn time (see beginGeneration), not whatever
// ai.json says right now (QA P1-8) — e.g. a model override that changed
// mid-run must not leak into the resume argv for a session it never ran.
function buildHandoffArgv() {
  if (!session || session.state !== State.Ready || !session.canHandoff || !session.sessionRef) return null
  var adapter = AiAdapters.get(session.adapterId)
  if (!adapter) return null
  return adapter.buildResume(session.sessionRef, session.config || runtimeConfig)
}

// Marks the session as mid-handoff so a second Enter (or key auto-repeat)
// can't dispatch a second terminal onto the same session — plan §4 has a
// dedicated Handoff state for exactly this (QA P0-3). Call buildHandoffArgv()
// FIRST (it still requires state === Ready), then this to transition, then
// spawn the terminal. Returns the new snapshot, or null if handoff wasn't
// actually available right now (stale call — caller should no-op).
function beginHandoff() {
  if (!session || session.state !== State.Ready || !session.canHandoff) return null
  session.state = State.Handoff
  return snapshot()
}

// Only used by the caller's terminal-launch failure path to let Enter be
// tried again instead of stranding the session in Handoff forever.
function cancelHandoff() {
  if (!session || session.state !== State.Handoff) return null
  session.state = State.Ready
  return snapshot()
}

// -------------------------------------------------------- process utils ---

// wrapForGroup() below makes the guard the leader of its own session and
// process group (setsid execs in place: same PID). The guard puts the agent in
// a group of its own and signals that whole group itself, so one TERM to the
// guard is all a caller ever sends.
// Output bounds. The agent's stdout and stderr reach the shell through
// newline-split parsers in the long-lived shell process, and what they carry
// is shaped by the model and by web pages it read, so nothing may arrive
// unbounded: OUTPUT_GUARD_PROGRAM sits between the agent and the shell and
// enforces these on the producer side, before a byte is buffered here.
//   OUTPUT_LINE_MAX  longest stdout line passed on; a longer one (JSON event
//                    or not) is dropped whole, terminated or not, and the
//                    lines after it still pass
//   OUTPUT_MAX       stdout bytes per run; past it the agent is stopped
//   STDERR_LINE_MAX, STDERR_MAX  the same for stderr, which only feeds error
//                    classification: past its cap it is read and discarded
// A session id taken from an agent's output, before it may reach an argv.
var SESSION_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

var OUTPUT_LINE_MAX = 1048576
var OUTPUT_MAX = 16777216
var STDERR_LINE_MAX = 16384
var STDERR_MAX = 262144
// What the session keeps in memory, whatever arrives: the answer text and
// the stderr tail used to classify a failure.
var ANSWER_TEXT_MAX = 524288
var STDERR_TEXT_MAX = 65536

// Runs argv as a child with both streams on pipes and relays them line by
// line within the bounds above (see the constants). Perl is a dependency of
// the omarchy package itself. Limits and argv arrive as arguments; there is
// no shell and nothing to quote. The program is the process-group leader
// (setsid). Its child owns a separate group, which the guard cleans before
// reaping the child. A single TERM to the guard is enough; no detached kills
// or QML fallback timers can outlive the process identity.
// SIGCHLD only sets a flag (the child stays unreaped, so its PID, which is
// also its pgid, cannot be reused before the group kill). It can interrupt a
// blocked syswrite, so emit retries EINTR/EAGAIN unless a stop is pending.
// Stops exit with the codes the old guard produced via the agent's TERM:
// 143 for cancel and for the output cap, 124 for the guard's own timeout.
var OUTPUT_GUARD_PROGRAM = [
  "use strict; use warnings; use POSIX (); use Time::HiRes qw(time sleep);",
  "my ($line_max, $out_max, $err_line_max, $err_max) = splice(@ARGV, 0, 4);",
  "shift @ARGV if @ARGV && $ARGV[0] eq \"--\";",
  "@ARGV or exit 2;",
  "my ($stop, $child_done) = (0, 0);",
  "$SIG{TERM} = sub { $stop = 143 }; $SIG{INT} = sub { $stop = 130 };",
  "$SIG{CHLD} = sub { $child_done = 1 };",
  "pipe(my $or, my $ow) or exit 2;",
  "pipe(my $er, my $ew) or exit 2;",
  "my $pid = fork() // exit 2;",
  "if ($pid == 0) {",
  "  $SIG{TERM} = $SIG{INT} = $SIG{CHLD} = \"DEFAULT\";",
  "  POSIX::setpgid(0, 0) == 0 or POSIX::_exit(127);",
  "  close $or; close $er;",
  "  open(STDOUT, \">&\", $ow) or POSIX::_exit(127);",
  "  open(STDERR, \">&\", $ew) or POSIX::_exit(127);",
  "  close $ow; close $ew;",
  "  { no warnings \"exec\"; exec { $ARGV[0] } @ARGV; }",
  "  print STDERR \"omarchy-menu-omni: cannot run $ARGV[0]: $!\\n\";",
  "  POSIX::_exit(127);",
  "}",
  "# Also set it from the parent, so cancellation cannot beat the child's setup.",
  "POSIX::setpgid($pid, $pid);",
  "close $ow; close $ew;",
  "binmode $_ for ($or, $er, *STDOUT, *STDERR);",
  "sub emit { my ($fh, $d) = @_; my $o = 0; while ($o < length $d) {",
  "  my $n = syswrite($fh, $d, length($d) - $o, $o);",
  "  if (!defined $n) { next if $!{EINTR} && !$stop; next if $!{EAGAIN} && !$stop && !sleep(0.01); return }",
  "  $o += $n } }",
  "my $noted = 0;",
  "sub note { emit(*STDERR, \"omarchy-menu-omni: $_[0]\\n\") }",
  "my @s = (",
  "  { fh => $or, to => *STDOUT, line => $line_max, max => $out_max, stop => 1 },",
  "  { fh => $er, to => *STDERR, line => $err_line_max, max => $err_max, stop => 0 });",
  "$_->{buf} = \"\", $_->{drop} = 0, $_->{total} = 0, $_->{open} = 1 for @s;",
  "sub feed { my ($st, $chunk) = @_;",
  "  $st->{buf} .= $chunk;",
  "  while ((my $i = index($st->{buf}, \"\\n\")) >= 0) {",
  "    my $l = substr($st->{buf}, 0, $i + 1, \"\");",
  "    if ($st->{drop}) { $st->{drop} = 0; next }",
  "    if (length($l) > $st->{line} + 1) { note(\"dropped an output line over $st->{line} bytes\") unless $noted++; next }",
  "    emit($st->{to}, $l) }",
  "  if (length($st->{buf}) > $st->{line}) {",
  "    $st->{buf} = \"\";",
  "    note(\"dropped an output line over $st->{line} bytes\") unless $st->{drop} || $noted++;",
  "    $st->{drop} = 1 } }",
  "my $finished_at;",
  "while (!$stop && grep { $_->{open} } @s) {",
  "  $finished_at //= time if $child_done;",
  "  # Drain a finished child's buffered output, without waiting on inherited pipes.",
  "  last if defined($finished_at) && time - $finished_at > 0.1;",
  "  my $rin = \"\"; vec($rin, fileno($_->{fh}), 1) = 1 for grep { $_->{open} } @s;",
  "  my $n = select(my $rout = $rin, undef, undef, 0.05);",
  "  if ($n < 0) { next if $!{EINTR}; $stop = 1; last }",
  "  for my $st (grep { $_->{open} && vec($rout, fileno($_->{fh}), 1) } @s) {",
  "    my $r = sysread($st->{fh}, my $chunk, 65536);",
  "    if (!defined $r) { next if $!{EINTR} || $!{EAGAIN}; $r = 0 }",
  "    if ($r == 0) { $st->{open} = 0; close $st->{fh}; next }",
  "    my $remaining = $st->{max} - $st->{total};",
  "    if ($r > $remaining) {",
  "      feed($st, substr($chunk, 0, $remaining)) if $remaining > 0;",
  "      $st->{total} = $st->{max}; $st->{buf} = \"\"; $st->{drop} = 1;",
  "      next unless $st->{stop};",
  "      note(\"output passed $st->{max} bytes; stopping the agent\");",
  "      $stop = 143; last;",
  "    }",
  "    $st->{total} += $r;",
  "    feed($st, $chunk);",
  "  }",
  "}",
  "for my $st (@s) { emit($st->{to}, $st->{buf}) if !$stop && !$st->{drop} && length $st->{buf} }",
  "# Keep the child unreaped until its group is gone: its PID cannot be reused.",
  "my $wait_until = time + 5;",
  "while (!$child_done && !$stop && time < $wait_until) { sleep 0.01 }",
  "$stop = 124 if !$child_done && !$stop;",
  "if ($stop) {",
  "  kill \"TERM\", -$pid;",
  "  my $until = time + 0.5;",
  "  while (time < $until) { sleep 0.01 }",
  "}",
  "kill \"KILL\", -$pid;",
  "while (waitpid($pid, 0) < 0) { last unless $!{EINTR} }",
  "my $status = $?;",
  "exit($stop || (($status & 127) ? 128 + ($status & 127) : $status >> 8));"
].join("\n")

// argv behind OUTPUT_GUARD_PROGRAM with the given limits. Also used by the
// menu for its provider and guard scripts, whose output reaches the same
// kind of newline-split parser.
function boundOutput(argv, lineMax, outMax, errLineMax, errMax) {
  return ["perl", "-e", OUTPUT_GUARD_PROGRAM, "--",
          String(lineMax), String(outMax), String(errLineMax), String(errMax), "--"].concat(argv)
}

// An answer made safe to render as Markdown (Text.MarkdownText): images are
// demoted to links, and every "<" is escaped so no raw HTML (an <img>
// fetching a URL the moment it is drawn) gets through. Every "!" right
// before a "[" is dropped, a whole run of them at once: dropping only the
// last one of !![x](url) would leave ![x](url) behind. The "<" escape has to
// survive backslashes already in the text: \<img would turn into \\<img, an
// escaped backslash followed by raw HTML. So each run of backslashes in
// front of "<" is kept and given one more when it is even. One pass over the
// text with no regex backtracking: the answer comes from the provider, and
// a long run of "!" or "\" must not stall the UI thread.
function markdownSafe(text) {
  var s = String(text || ""), out = [], slashes = 0
  for (var i = 0; i < s.length; i++) {
    var c = s[i]
    if (c === "[") {
      while (out.length > 0 && out[out.length - 1] === "!") out.pop()
    } else if (c === "<" && slashes % 2 === 0) {
      out.push("\\")
    }
    out.push(c)
    slashes = c === "\\" ? slashes + 1 : 0
  }
  return out.join("")
}

function wrapForGroup(argv) {
  return ["setsid"].concat(boundOutput(argv, OUTPUT_LINE_MAX, OUTPUT_MAX, STDERR_LINE_MAX, STDERR_MAX))
}
