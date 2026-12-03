"""Offline tests for the Wow Forever Sync addon, in Lua 5.1 (the version WoW uses) via lupa.

    python addon/tests/run.py                   # run the tests
    python addon/tests/run.py --write-fixture   # also regenerate the sync agent's fixture

The fixture (sync-agent/test/fixtures/addon-output.lua) is the addon's SavedVariables as the game
would write them. The agent's tests parse it, so a layout change on this side that the agent
can't read fails there.
"""

import sys
from pathlib import Path

try:
    from lupa import lua51
except ImportError:
    sys.exit("lupa is missing: python -m pip install lupa")

HERE = Path(__file__).resolve().parent
CORE = HERE.parent / "WowForeverSync" / "Core.lua"
FIXTURE = HERE.parents[1] / "sync-agent" / "test" / "fixtures" / "addon-output.lua"

# A fake client: just the API Core.lua calls, driven by the __state table.
FAKE_CLIENT = r"""
__state = {
    name = "Origami", realm = "Camelot", class = "DRUID", race = "Tauren", faction = "Horde",
    level = 60, money = 1234567, zone = "Thunder Bluff", guild = "DGG", rank = "Member",
    now = 1796281805, equipment = { [1] = 16900, [3] = 16902, [16] = 19019 },
}
local s = __state
function UnitName() return s.name end
function GetRealmName() return s.realm end
function GetNormalizedRealmName() return s.realm and (s.realm:gsub("[%s%-]", "")) end
function UnitClass() return "Class", s.class, 11 end
function UnitRace() return "Race", s.race, 6 end
function UnitFactionGroup() return s.faction, s.faction end
function UnitLevel() return s.level end
function GetMoney() return s.money end
function GetRealZoneText() return s.zone end
function GetGuildInfo() if s.guild then return s.guild, s.rank, 3 end end
function GetInventoryItemID(_, slot) return s.equipment[slot] end
function GetServerTime() return s.now end
UNKNOWNOBJECT = "Unknown"

__printed = {}
DEFAULT_CHAT_FRAME = { AddMessage = function(_, message) table.insert(__printed, message) end }
SlashCmdList = {}

local frames = {}
function CreateFrame()
    local f = { events = {} }
    function f:RegisterEvent(e) self.events[e] = true end
    function f:UnregisterEvent(e) self.events[e] = nil end
    function f:SetScript(_, handler) self.handler = handler end
    table.insert(frames, f)
    return f
end
function __fire(event, ...)
    for _, f in ipairs(frames) do
        if f.events[event] and f.handler then f.handler(f, event, ...) end
    end
end
"""


def new_client(saved=None):
    """A fresh game session: fake API, optional SavedVariables source, then the addon."""
    lua = lua51.LuaRuntime(unpack_returned_tuples=True)
    lua.execute(FAKE_CLIENT)
    if saved:
        lua.execute(saved)
    chunk = lua.eval("loadstring")(CORE.read_text(encoding="utf-8"), "@Core.lua")
    if chunk is None:
        raise AssertionError("Core.lua does not compile")
    chunk("WowForeverSync", lua.table())
    return lua


def fire(lua, event, *args):
    lua.globals().__fire(event, *args)


def db(lua):
    return lua.globals().WowForeverSyncDB


def login(lua):
    fire(lua, "ADDON_LOADED", "WowForeverSync")
    fire(lua, "PLAYER_ENTERING_WORLD")


# ── WoW's SavedVariables format ────────────────────────────────────────────────


def lua_string(value):
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n") + '"'


def is_table(lua, value):
    return lua.eval("type")(value) == "table"


def serialize(lua, value, out):
    if not is_table(lua, value):
        if isinstance(value, bool):
            out.append("true" if value else "false")
        elif isinstance(value, (int, float)):
            out.append(str(int(value)) if float(value).is_integer() else repr(value))
        else:
            out.append(lua_string(value))
        return
    # Lua 5.1 numbers are doubles: make whole-number keys ints so 1.0 reads as [1].
    items = {
        (int(k) if isinstance(k, float) and k.is_integer() else k): v for k, v in value.items()
    }
    n = len(items)
    sequence = n > 0 and all(isinstance(k, int) and 1 <= k <= n for k in items)
    out.append("{\n")
    if sequence:
        for i in range(1, n + 1):
            serialize(lua, items[i], out)
            out.append(f", -- [{i}]\n")
    else:
        for key in sorted(items, key=lambda k: (isinstance(k, str), k)):
            out.append(f"[{key}] = " if isinstance(key, int) else f"[{lua_string(key)}] = ")
            serialize(lua, items[key], out)
            out.append(",\n")
    out.append("}")


def saved_variables(lua):
    out = ["\nWowForeverSyncDB = "]
    serialize(lua, db(lua), out)
    out.append("\n")
    return "".join(out)


# ── Tests ──────────────────────────────────────────────────────────────────────

tests = []


def test(fn):
    tests.append(fn)
    return fn


@test
def creates_the_db_on_first_load():
    lua = new_client()
    fire(lua, "ADDON_LOADED", "WowForeverSync")
    assert db(lua).schema == 1
    assert len(dict(db(lua).characters.items())) == 0


@test
def ignores_other_addons_loading():
    lua = new_client()
    fire(lua, "ADDON_LOADED", "SomethingElse")
    assert db(lua) is None


@test
def saves_a_full_snapshot_on_logout():
    lua = new_client()
    login(lua)
    lua.globals().__state.money = 1300000
    lua.globals().__state.now = 1796281900
    fire(lua, "PLAYER_LOGOUT")
    c = db(lua).characters["Camelot"]["Origami"]
    assert c.capturedAt == 1796281900
    assert (c["class"], c.race, c.faction, c.level) == ("DRUID", "Tauren", "Horde", 60)
    assert c.money == 1300000
    assert (c.zone, c.guild, c.guildRank) == ("Thunder Bluff", "DGG", "Member")
    assert dict(c.equipment.items()) == {1: 16900, 3: 16902, 16: 19019}


@test
def keeps_every_character_of_the_account():
    lua = new_client()
    login(lua)
    fire(lua, "PLAYER_LOGOUT")
    saved = saved_variables(lua)

    # Next session, an alt on the same realm.
    lua = new_client(saved)
    s = lua.globals().__state
    s.name, s["class"], s.level, s.guild = "Twig", "MAGE", 12, None
    login(lua)
    fire(lua, "PLAYER_LOGOUT")
    camelot = db(lua).characters["Camelot"]
    assert sorted(dict(camelot.items())) == ["Origami", "Twig"]
    assert camelot["Twig"].guild is None


@test
def does_nothing_before_the_character_is_loaded():
    lua = new_client()
    lua.globals().__state.name = None
    login(lua)
    fire(lua, "PLAYER_LOGOUT")
    assert len(dict(db(lua).characters.items())) == 0


@test
def starts_over_from_a_db_of_another_shape():
    for saved in ('WowForeverSyncDB = "junk"', "WowForeverSyncDB = { schema = 2, characters = {} }",
                  "WowForeverSyncDB = { schema = 1, characters = 5 }"):
        lua = new_client(saved)
        login(lua)
        fire(lua, "PLAYER_LOGOUT")
        assert db(lua).schema == 1, saved
        assert db(lua).characters["Camelot"]["Origami"] is not None, saved


@test
def slash_command_reports_the_count():
    lua = new_client()
    login(lua)
    lua.globals().SlashCmdList.WOWFOREVERSYNC("")
    assert "1 character(s) saved" in lua.globals().__printed[1]


@test
def output_reloads_as_lua():
    lua = new_client()
    login(lua)
    fire(lua, "PLAYER_LOGOUT")
    again = new_client(saved_variables(lua))
    assert again.globals().WowForeverSyncDB.characters["Camelot"]["Origami"].level == 60


def fixture_text():
    """Two characters, one with full equipment 1..3 (a Lua sequence), one unguilded."""
    lua = new_client()
    login(lua)
    fire(lua, "PLAYER_LOGOUT")
    lua = new_client(saved_variables(lua))
    s = lua.globals().__state
    s.name, s["class"], s.race, s.faction, s.level = "Åsa", "MAGE", "Gnome", "Alliance", 12
    s.money, s.zone, s.guild, s.now = 523, 'Dun Morogh "Coldridge"', None, 1796200000
    s.equipment = lua.table_from({1: 2575, 2: 2576, 3: 2577})
    login(lua)
    fire(lua, "PLAYER_LOGOUT")
    return saved_variables(lua)


def main():
    failed = 0
    for fn in tests:
        try:
            fn()
            print(f"ok    {fn.__name__}")
        except Exception as error:  # noqa: BLE001 — report every failure, then exit non-zero
            failed += 1
            print(f"FAIL  {fn.__name__}: {error!r}")
    if "--write-fixture" in sys.argv:
        FIXTURE.write_text(fixture_text(), encoding="utf-8", newline="\n")
        print(f"wrote {FIXTURE.relative_to(HERE.parents[1])}")
    print(f"{len(tests) - failed}/{len(tests)} passed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
