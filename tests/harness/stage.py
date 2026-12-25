"""The whole menu offscreen: a staged copy of the plugin, loaded with fixtures
instead of a machine. menu.py drives it.

Quickshell and Hyprland are stood in for by imports/, and every process by
Harness.qml. The shell's own qs.Commons and qs.Ui are the installed ones
(OMARCHY_SHELL, default /usr/share/omarchy/shell). PLUGIN_ROOT names another
tree to load, so the same tests can be run on an older version.
"""
import json
import os
import re
import shutil
import sys
import time

os.environ["QT_QPA_PLATFORM"] = "offscreen"
os.environ["QT_QPA_PLATFORMTHEME"] = "generic"
os.environ.pop("QT_SCALE_FACTOR", None)

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.environ.get("PLUGIN_ROOT") or os.path.dirname(os.path.dirname(HERE))
SHELL = os.environ.get("OMARCHY_SHELL", "/usr/share/omarchy/shell")

from PySide6.QtCore import QEvent, QUrl  # noqa: E402
from PySide6.QtGui import QGuiApplication  # noqa: E402
from PySide6.QtQml import QQmlComponent, QQmlEngine  # noqa: E402
from PySide6.QtQuick import QQuickItem, QQuickWindow  # noqa: E402,F401  (converters)

APP = QGuiApplication.instance() or QGuiApplication(sys.argv)


def _read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def _write(path, text):
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def stage_plugin(dst, src=ROOT):
    """A copy of the plugin to load: its QML, JS and catalogs, minus what only
    a compositor has (the layer-shell attached properties), with a text cursor
    that does not blink, and an import dir with the stand-ins and the shell's
    modules."""
    os.makedirs(dst)
    for name in os.listdir(src):
        path = os.path.join(src, name)
        if name.endswith((".qml", ".js")) and os.path.isfile(path):
            shutil.copy2(path, dst)
    for folder in ("ai", "i18n"):
        shutil.copytree(os.path.join(src, folder), os.path.join(dst, folder))

    menu = os.path.join(dst, "Menu.qml")
    # A layer-shell binding, with any continuation lines (more indented,
    # starting with an operator) after it.
    _write(menu, re.sub(r"^(\s*)WlrLayershell\.[a-zA-Z]+:.*(?:\n\1\s+[:?|&+].*)*$", "", _read(menu), flags=re.M))
    blink = os.path.join(dst, "CursorBlink.qml")
    _write(blink, re.sub(r"interval:\s*\d+", "interval: 100000000", _read(blink)))

    shutil.copy2(os.path.join(HERE, "Harness.qml"), dst)
    imports = os.path.join(dst, "_imports")
    shutil.copytree(os.path.join(HERE, "imports"), imports)
    for module in ("Commons", "Ui"):
        shutil.copytree(os.path.join(SHELL, module), os.path.join(imports, "qs", module))
    for folder, _, names in os.walk(dst):
        for name in names:
            if name.endswith(".qml"):
                _qualify_color(os.path.join(folder, name))
    return dst


def _qualify_color(path):
    """Under Qt 6.12 a bare `Color` in a file that imports QtQuick is QtQuick's
    own type, not the shell's singleton (in Quickshell the shell's wins), so
    the shell's components read every theme colour as undefined. Staged files
    reach the singleton through a named import instead."""
    text = _read(path)
    if "Color." not in text:
        return
    lines = text.split("\n")
    last = max((i for i, line in enumerate(lines) if line.startswith("import ")), default=-1)
    if last < 0:
        return
    body = re.sub(r"(?<![\w.\"])Color\.(?=[a-zA-Z_])", "HarnessCommons.Color.", "\n".join(lines[last + 1:]))
    _write(path, "\n".join(lines[:last + 1] + ["import qs.Commons as HarnessCommons"]) + "\n" + body)


def fake_apps():
    names = ["Firefox", "Alacritty", "Files", "Obsidian", "Signal", "Calculator", "Image Viewer", "Document Viewer",
             "Firewall Settings", "Fireworks Demo", "Foxit Reader", "Fonts", "Terminal", "Disk Usage", "Printers"]
    out = []
    for i, name in enumerate(names):
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        out.append({"id": slug, "name": name, "genericName": "Application" if i % 3 else "", "icon": slug,
                    "noDisplay": False, "keywords": [], "comment": ""})
    return out


def fake_files():
    """Paths under the home directory: (files, folders)."""
    folders = ["Documents", "Documents/notes", "Downloads", "Pictures", "src", "src/firefox-tweaks", "work/firebase-app"]
    stems = ["firefox", "firewall", "fire-notes", "campfire", "wildfire", "report", "notes", "todo", "budget", "photo"]
    endings = [".md", ".txt", ".png", ".pdf", ".json"]
    files = ["%s/%s%s" % (folder, stem, endings[(i + len(folder)) % len(endings)])
             for folder in folders for i, stem in enumerate(stems)]
    return files, folders


def catalog_texts(plugin_dir, home):
    """The English string catalogs, at the paths the plugin reads them from."""
    out = {}
    for path in (os.path.join(plugin_dir, "i18n", "en.json"), os.path.join(os.path.dirname(SHELL), "default/i18n/en/shell.json")):
        if os.path.exists(path):
            out[path] = _read(path)
    return out


class Stage:
    """One menu with its machine: style.json (`style`, with "look" set to
    `look`), state.json (`state`), the user's own menu file (`own_menu`, its
    text), the monitors ({name, x, y, width, height, scale}; a new window
    lands on the one at index `focused`) and the open windows (`clients`, as
    `hyprctl -j clients` lists them)."""

    def __init__(self, plugin_dir, look="classic", home="/home/tester", state=None, style=None, own_menu=None,
                 monitors=None, focused=0, clients=None):
        files, folders = fake_files()
        rules = [
            {"match": "default/omarchy/omarchy-menu.jsonc", "out": _read(os.path.join(HERE, "omarchy-menu.jsonc"))},
            {"match": "extensions/omarchy-menu.jsonc", "out": own_menu or "", "code": 0 if own_menu else 1},
            {"match": "launcher.hides", "out": ""},
            {"match": "style.json", "out": json.dumps(dict({"look": look}, **(style or {})))},
            {"match": "state.json", "out": json.dumps(state or {})},
        ]
        fixtures = {"env": {"HOME": home, "OMARCHY_PATH": "/usr/share/omarchy"}, "home": home, "rules": rules,
                    "apps": fake_apps(), "files": files, "folders": folders, "clients": clients or [],
                    "monitors": monitors or [], "focusedMonitor": focused, "texts": catalog_texts(plugin_dir, home)}
        self.engine = QQmlEngine()
        self.engine.addImportPath(os.path.join(plugin_dir, "_imports"))
        self.engine.rootContext().setContextProperty("harnessFixtures", json.dumps(fixtures))
        self.component = QQmlComponent(self.engine, QUrl.fromLocalFile(os.path.join(plugin_dir, "Harness.qml")))
        self.root = self.component.create()
        if self.root is None:
            raise RuntimeError("the menu does not load:\n" + "\n".join(e.toString() for e in self.component.errors()))
        self.menu = self.root.property("menu")
        self.win = None

    def dispose(self):
        """Take the menu down: its window, its timers and its engine. One left
        standing keeps ticking under every later test."""
        if self.root is None:
            return
        if self.win is not None:
            self.win.hide()
        for obj in (self.root, self.component, self.engine):
            obj.deleteLater()
        self.root = self.menu = self.win = self.component = self.engine = None
        APP.sendPostedEvents(None, QEvent.Type.DeferredDelete)
        APP.processEvents()

    def pump(self, ms):
        """Let the event loop run for that long."""
        end = time.perf_counter() + ms / 1000.0
        while True:
            APP.processEvents()
            left = end - time.perf_counter()
            if left <= 0:
                break
            time.sleep(min(0.002, left))
