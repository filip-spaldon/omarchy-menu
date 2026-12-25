#!/usr/bin/env python3
"""The whole menu, driven by keys: the real Menu.qml in a Qt engine, on a
machine described by fixtures (tests/harness/). Nothing is drawn and nothing
is run, so it needs no desktop.

Needs PySide6 and the installed Omarchy shell (OMARCHY_SHELL, default
/usr/share/omarchy/shell) for its qs.Commons and qs.Ui.

Run with: python3 tests/integration_test.py [-v] [Class[.test] ...]
"""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SHELL = os.environ.get("OMARCHY_SHELL", "/usr/share/omarchy/shell")

try:
    import PySide6  # noqa: F401
except ImportError:
    print("no PySide6")
    sys.exit(77)
if not all(os.path.isdir(os.path.join(SHELL, module)) for module in ("Commons", "Ui")):
    print("no Omarchy shell at " + SHELL)
    sys.exit(77)

from PySide6.QtCore import QObject  # noqa: E402

sys.path.insert(0, os.path.join(HERE, "harness"))
from menu import Menu, cleanup, window  # noqa: E402

WINDOWS = [
    window("firefox", "Mozilla Firefox — Fire safety tips", workspace=1, recency=0),
    window("Alacritty", "~/src", workspace=2, recency=1),
    window("obsidian", "notes — Obsidian", workspace=3, recency=2),
]


class Search(unittest.TestCase):
    """Opening, typing, moving through results and leaving."""

    def setUp(self):
        self.m = Menu(clients=WINDOWS).open()

    def test_it_opens_as_an_empty_prompt(self):
        self.assertTrue(self.m.prop("opened"))
        self.assertEqual(self.m.prop("activeTab"), "all")
        self.assertEqual((self.m.rows(), self.m.selected()), ([], None))

    def test_typing_fills_all_in_section_order_with_the_cursor_on_the_first_row(self):
        m = self.m.type("fire")
        self.assertEqual(m.sections(), ["Apps", "Windows", "System", "Files", "Folders"])
        self.assertEqual(m.labels("app"), ["Firefox", "Firewall Settings", "Fireworks Demo"])
        self.assertEqual(m.labels("window"), ["Mozilla Firefox — Fire safety tips"])
        self.assertEqual(m.selected()["label"], "Firefox")

    def test_down_and_up_move_the_cursor(self):
        m = self.m.type("fire").press("Down")
        self.assertEqual(m.selected()["label"], "Firewall Settings")
        self.assertEqual(m.press("Up").selected()["label"], "Firefox")

    def test_tab_goes_to_the_next_tab_and_keeps_the_query(self):
        m = self.m.type("fire").press("Tab")
        self.assertEqual((m.prop("activeTab"), m.prop("filterText")), ("apps", "fire"))
        self.assertEqual({row["kind"] for row in m.rows()}, {"app"})

    def test_enter_starts_the_app_and_closes(self):
        m = self.m.type("firew").press("Enter")
        self.assertFalse(m.prop("opened"))
        self.assertEqual(len(m.launched()), 1)
        self.assertIn("firewall-settings", m.launched()[0])

    def test_emptying_the_query_goes_back_to_the_prompt(self):
        self.assertEqual(self.m.type("fire").clear().rows(), [])

    def test_escape_clears_the_query_first_then_closes(self):
        m = self.m.type("fire").press("Esc")
        self.assertEqual((m.prop("opened"), m.prop("filterText")), (True, ""))
        self.assertFalse(m.press("Esc").prop("opened"))

    def test_it_opens_clean_the_next_time(self):
        m = self.m.type("fire").press("Esc").press("Esc").open()
        self.assertEqual((m.prop("opened"), m.prop("filterText"), m.rows()), (True, "", []))


class LetterArrows(unittest.TestCase):
    """Ctrl+H and Ctrl+L do what Left and Right do."""

    def walk(self, keys, setup, **fixtures):
        """What the menu shows after each key."""
        m = setup(Menu(clients=WINDOWS, **fixtures).open())
        seen = []
        for key in keys:
            m.press(key)
            seen.append((m.prop("opened"), m.prop("activeTab"), m.prop("selectedIndex"), m.prop("systemPane"),
                         m.prop("systemCategoryIndex"), m.prop("deleteConfirmOpen"), m.prop("filterText"),
                         m.labels(), m.launched()))
        return seen

    def same(self, arrows, setup, **fixtures):
        letters = [{"Left": "Ctrl+H", "Right": "Ctrl+L"}.get(key, key) for key in arrows]
        seen = self.walk(arrows, setup, **fixtures)
        self.assertEqual(self.walk(letters, setup, **fixtures), seen)
        return seen

    def test_in_the_apps_grid(self):
        for look in ("classic", "axis", "konstrukt"):
            with self.subTest(look=look):
                seen = self.same(["Right", "Right", "Left"], lambda m: m.press("Ctrl+2"), look=look, state={"appsView": "grid"})
                self.assertEqual(len({step[2] for step in seen}), 2)

    def test_along_the_app_tiles_of_all(self):
        seen = self.same(["Right", "Right", "Left"], lambda m: m.type("fire"), state={"allAppsView": "grid"})
        self.assertEqual([step[2] for step in seen], [1, 2, 1])

    def test_into_and_out_of_a_system_menu(self):
        seen = self.same(["Right", "Left"], lambda m: m.open(menu="system"))
        self.assertNotEqual(seen[0], seen[1])

    def test_on_a_row_right_opens_it(self):
        seen = self.same(["Right"], lambda m: m.type("firew"))
        self.assertEqual((seen[0][0], len(seen[0][-1])), (False, 1))

    def test_in_the_uninstall_dialog(self):
        # Uninstall is preselected; one step to the side is Cancel.
        def removed(*keys):
            m = Menu().open().type("firew").press("Delete")
            for key in keys:
                m.press(key)
            self.assertFalse(m.prop("deleteConfirmOpen"))
            return any("remove-launcher-entry" in command for command in m.launched())
        self.assertTrue(removed("Enter"))
        for key in ("Left", "Ctrl+H", "Ctrl+L"):
            self.assertFalse(removed(key, "Enter"), key)

    def test_with_shift_they_go_through_the_tabs(self):
        def tabs(keys):
            m = Menu().open().type("fire")
            return [(m.press(key).prop("activeTab"), m.prop("filterText")) for key in keys]
        count = len(Menu().prop("orderedTabs"))
        there, back = tabs(["Ctrl+Shift+L"] * count), tabs(["Ctrl+Shift+H"] * count)
        self.assertEqual(there, tabs(["Tab"] * count))
        self.assertEqual(there[-1], ("all", "fire"))  # once around
        self.assertEqual([tab for tab, _ in back[:-1]], [tab for tab, _ in there[:-1]][::-1])

    def test_ctrl_l_stays_the_result_limit_in_files(self):
        m = Menu().open()
        while m.prop("activeTab") != "files":
            m.press("Tab")
        m.type("fire")
        shown = {len(m.press("Ctrl+L").rows()) for _ in range(5)}  # once around the limits
        self.assertTrue(m.prop("opened"))
        self.assertLessEqual({15, 30}, shown)


class ChangeOfForm(unittest.TestCase):
    """Alt+F: the form's name is said beside the prompt, never in its place."""

    def said(self, m):
        """What the card's search line says, and the sign at its end."""
        line = next(it for it in m.menu.findChildren(QObject, "formQuery") if it.property("formText") is None)
        sign = m.menu.findChild(QObject, "formSign")
        return line.property("text"), sign.property("text") if sign and sign.property("visible") else ""

    def test_the_prompt_keeps_its_words_on_the_way_to_compact(self):
        m = Menu(look="classic", style={"form": "full"}, clients=WINDOWS).open().press("Alt+F")
        self.assertEqual(m.prop("form"), "compact")
        self.assertEqual(self.said(m), ("Search everything…", "Compact · alt F full screen"))

    def test_with_a_footer_that_says_it(self):
        m = Menu(look="classic", style={"form": "full"}, clients=WINDOWS).open().press("Tab").press("Alt+F")
        self.assertEqual((m.prop("form"), m.prop("activeTab")), ("compact", "apps"))
        self.assertEqual(self.said(m), ("Search applications…", ""))

    def test_where_the_card_went_still_takes_the_prompts_place(self):
        m = Menu(look="classic", clients=WINDOWS).open().press("Alt+F").press("Alt+F").press("Alt+Left")
        self.assertEqual(m.prop("form"), "compact")
        self.assertEqual(self.said(m), (m.prop("positionHint"), ""))


if __name__ == "__main__":
    try:
        unittest.main()
    finally:
        cleanup()
