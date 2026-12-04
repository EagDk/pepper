"""Offline tests for Pepper, in Lua 5.1 (the version WoW uses) via lupa.

    python addon/tests/run.py                   # run the tests
    python addon/tests/run.py --write-fixture   # also regenerate the sync agent's fixture

The fake client copies what Forever does today (2026-12): blank realm names (the ruleset
stands in), first name and surname as two values from UnitName, character bank tabs, secret
values. Every guild-mutating or traffic-sending API is a trap: calling one fails the run.

The fixture (sync-agent/test/fixtures/addon-output.lua) is Pepper's SavedVariables as the game
would write them. The agent's and the web's tests parse it.
"""

import sys
from pathlib import Path

try:
    from lupa import lua51
except ImportError:
    sys.exit("lupa is missing: python -m pip install lupa")

HERE = Path(__file__).resolve().parent
ADDON = HERE.parent / "Pepper"
FIXTURE = HERE.parents[1] / "sync-agent" / "test" / "fixtures" / "addon-output.lua"


def toc_files():
    lines = (ADDON / "Pepper.toc").read_text(encoding="utf-8").splitlines()
    return [line.strip() for line in lines if line.strip().endswith(".lua")]


FAKE_CLIENT = r"""
-- Secret values: unreadable. Concatenating, comparing or indexing one errors, as in the game.
SECRET = setmetatable({}, {
    __concat = function() error("used a secret value in a string") end,
    __lt = function() error("compared a secret value") end,
    __le = function() error("compared a secret value") end,
    __index = function() error("indexed a secret value") end,
})
function issecretvalue(v) return v == SECRET end

__state = {
    first = "Origami", surname = "Dolphin", guid = "Player-91-0A1B2C3D",
    realm = "", rules = { HardcoreRuleset = false, RPRuleset = false, PvPRuleset = false },
    region = "US", class = "DRUID", race = "Tauren", faction = "Horde", level = 60,
    money = 1234567, zone = "Thunder Bluff", guild = "DGG", rank = "Member",
    now = 1796281805, combat = false,
    -- slot -> { id, ench, enchText }
    equipped = { [1] = { 16900, 0 }, [5] = { 16897, 1891, "+4 All Stats" }, [16] = { 19019, 2504, "+30 Spell Power" } },
    -- bag id -> slot -> { id, count, secret? }
    bags = { [0] = { { 13444, 5 }, { 13444, 15 }, { 13512, 1 } }, [1] = { { 20749, 2 } } },
    bank = { [6] = { { 13444, 20 }, { 13511, 3 } }, [7] = {} },
    mail = {},
    roster = {},
    showOffline = true, officer = false,
}
local s = __state
__forbidden = {}

local function trap(name)
    return function() table.insert(__forbidden, name) end
end
for _, name in ipairs({ "GuildRoster", "SetGuildRosterShowOffline", "GuildRosterSetPublicNote",
    "GuildRosterSetOfficerNote", "GuildPromote", "GuildDemote", "GuildUninvite", "GuildInvite",
    "SetGuildRosterSelection", "SendAddonMessage", "SendChatMessage" }) do
    _G[name] = trap(name)
end
C_ChatInfo = { SendAddonMessage = trap("C_ChatInfo.SendAddonMessage") }

C_GuildInfo = {
    GuildRoster = trap("C_GuildInfo.GuildRoster"),
    CanViewOfficerNote = function() return s.officer end,
}

function UnitName() return s.first, s.surname end
function UnitGUID() return s.guid end
function GetRealmName() return s.realm end
function GetNormalizedRealmName() return s.realm and (s.realm:gsub("[%s%-]", "")) end
Enum = {
    GameRule = { HardcoreRuleset = 1, RPRuleset = 2, PvPRuleset = 3 },
    BagIndex = { Backpack = 0, Bag_1 = 1, Bag_2 = 2, Bag_3 = 3, Bag_4 = 4, ReagentBag = 5,
                 CharacterBankTab_1 = 6, CharacterBankTab_2 = 7 },
    TooltipDataLineType = { ItemEnchantmentPermanent = 15 },
}
local ruleById = { [1] = "HardcoreRuleset", [2] = "RPRuleset", [3] = "PvPRuleset" }
C_GameRules = { IsGameRuleActive = function(id) return s.rules[ruleById[id]] end }
function GetCurrentRegionName() return s.region end
function UnitClass() return "Druid", s.class, 11 end
function UnitRace() return "Tauren", s.race, 6 end
function UnitFactionGroup() return s.faction, s.faction end
function UnitLevel() return s.level end
function GetMoney() return s.money end
function GetRealZoneText() return s.zone end
function GetGuildInfo() if s.guild then return s.guild, s.rank, 3 end end
function IsInGuild() return s.guild ~= nil end
function GetServerTime() return s.now end
function InCombatLockdown() return s.combat end
UNKNOWNOBJECT = "Unknown"
function GetBuildInfo() return "1.16.0", "70170", "Nov 1 2026", 16001 end
WOW_PROJECT_ID = 18

local function link(id, ench) return "|cffa335ee|Hitem:" .. id .. ":" .. (ench or 0) .. ":0:0:0:0:0:0:60:0:0:0|h[Item]|h|r" end
function GetInventoryItemLink(_, slot) local e = s.equipped[slot] return e and link(e[1], e[2]) end
function GetInventoryItemID(_, slot) local e = s.equipped[slot] return e and e[1] end
C_TooltipInfo = { GetInventoryItem = function(_, slot)
    local e = s.equipped[slot]
    if not e then return nil end
    return { lines = { { type = 0, leftText = "Item" }, e[3] and { type = 15, leftText = e[3] } or nil } }
end }

local function container(bag) return s.bags[bag] or s.bank[bag] end
C_Container = {
    GetContainerNumSlots = function(bag) local c = container(bag) return c and #c or 0 end,
    GetContainerItemInfo = function(bag, slot)
        local item = (container(bag) or {})[slot]
        if not item then return nil end
        return { itemID = item[1], stackCount = item[3] and SECRET or item[2], hyperlink = link(item[1]) }
    end,
}
C_Item = { GetItemInfo = function(id)
    return "Item " .. id, link(id), 1, 60, 0, "Consumable", "Potion", 20, "", 0, 0, 0, 1
end }

-- Recipes: retail's C_TradeSkillUI, answering for two made-up recipes only. Everything else is
-- nil, one id raises (as some clients do for a spell that is no recipe) and one has a secret
-- output: the probe must survive both.
local SCHEMATICS = {
    [17635] = { name = "Test Flask", outputItemID = 13510, quantityMin = 1, quantityMax = 1,
        reagentSlotSchematics = {
            { reagents = { { itemID = 8846 } }, quantityRequired = 30, reagentType = 1 },
            { reagents = { { itemID = 8925 } }, quantityRequired = 1, reagentType = 1 },
        } },
    [1249959] = { name = "Test Tea", outputItemID = 249867, quantityMin = 2, quantityMax = 2, reagentSlotSchematics = {} },
    [1250000] = { name = "Secret", outputItemID = SECRET },
}
C_TradeSkillUI = {
    GetRecipeSchematic = function(id)
        if id == 12345 then error("not a recipe") end
        return SCHEMATICS[id]
    end,
    GetRecipeInfo = function(id)
        local r = SCHEMATICS[id]
        return r and { name = r.name, learned = id == 1249959 } or nil
    end,
}
local clockMs = 0
function debugprofilestop() clockMs = clockMs + 0.001 return clockMs end

-- mail: { { money, cod, { {id, count}, ... } }, ... }
ATTACHMENTS_MAX_RECEIVE = 16
function GetInboxNumItems() return #s.mail, #s.mail end
function GetInboxHeaderInfo(i) local m = s.mail[i] return nil, nil, "Sender", "Subject", m[1], m[2], 30, #m[3] end
function GetInboxItem(i, a) local it = s.mail[i][3][a] if it then return "Item", it[1], 0, it[2], 1, true end end
function GetInboxItemLink(i, a) local it = s.mail[i][3][a] return it and link(it[1]) end

-- roster: { { name, rank, rankIndex, level, class, zone, note, onote, online, guid, lastOnline = {y,m,d,h} } }
function GetNumGuildMembers() return #s.roster, #s.roster, #s.roster end
function GetGuildRosterInfo(i)
    local m = s.roster[i]
    return m[1], m[2], m[3], m[4], "Class", m[6], m[7], m[8], m[9], 0, m[5], 0, 0, false, false, 0, m[10]
end
function GetGuildRosterLastOnline(i) local lo = s.roster[i].lastOnline if lo then return lo[1], lo[2], lo[3], lo[4] end end
function GetGuildRosterShowOffline() return s.showOffline end

__printed = {}
DEFAULT_CHAT_FRAME = { AddMessage = function(_, message) table.insert(__printed, message) end }
SlashCmdList = {}

__timers = {}
C_Timer = { After = function(_, fn) table.insert(__timers, fn) end }
function __flush()
    while #__timers > 0 do table.remove(__timers, 1)() end
end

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
    """A fresh game session: fake API, optional SavedVariables, then the addon's files."""
    lua = lua51.LuaRuntime(unpack_returned_tuples=True)
    lua.execute(FAKE_CLIENT)
    if saved:
        lua.execute(saved)
    ns = lua.table()
    for name in toc_files():
        chunk = lua.eval("loadstring")((ADDON / name).read_text(encoding="utf-8"), "@" + name)
        if chunk is None:
            raise AssertionError(f"{name} does not compile")
        chunk("Pepper", ns)
    return lua


G = lambda lua: lua.globals()  # noqa: E731


def fire(lua, event, *args):
    G(lua).__fire(event, *args)


def login(lua):
    fire(lua, "ADDON_LOADED", "Pepper")
    fire(lua, "PLAYER_ENTERING_WORLD")
    G(lua).__flush()


def db(lua):
    return G(lua).PepperDB


def py(lua, value):
    """A Lua value as plain Python: sequences become lists, other tables dicts."""
    if lua.eval("type")(value) != "table":
        return value
    items = {(int(k) if isinstance(k, float) and k.is_integer() else k): v for k, v in value.items()}
    n = len(items)
    if n and all(isinstance(k, int) and 1 <= k <= n for k in items):
        return [py(lua, items[i]) for i in range(1, n + 1)]
    return {k: py(lua, v) for k, v in items.items()}


def me(lua):
    return py(lua, db(lua).characters["Player-91-0A1B2C3D"])


# ── WoW's SavedVariables format ────────────────────────────────────────────────


def lua_string(value):
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n") + '"'


def serialize(lua, value, out):
    if lua.eval("type")(value) != "table":
        if isinstance(value, bool):
            out.append("true" if value else "false")
        elif isinstance(value, (int, float)):
            out.append(str(int(value)) if float(value).is_integer() else repr(value))
        else:
            out.append(lua_string(value))
        return
    items = {(int(k) if isinstance(k, float) and k.is_integer() else k): v for k, v in value.items()}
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
    out = ["\nPepperDB = "]
    serialize(lua, db(lua), out)
    out.append("\n")
    return "".join(out)


# ── Tests ──────────────────────────────────────────────────────────────────────

tests = []


def test(fn):
    tests.append(fn)
    return fn


@test
def creates_the_db_on_load_and_ignores_other_addons():
    lua = new_client()
    fire(lua, "ADDON_LOADED", "SomethingElse")
    assert db(lua) is None
    fire(lua, "ADDON_LOADED", "Pepper")
    assert db(lua).schema == 1


@test
def logout_saves_the_character_with_forevers_identity():
    lua = new_client()
    login(lua)
    G(lua).__state.money = 1300000
    G(lua).__state.now = 1796281900
    fire(lua, "PLAYER_LOGOUT")
    c = me(lua)
    assert (c["name"], c["world"], c["ruleset"], c["region"]) == ("Origami Dolphin", "PvE", "normal", "US"), c
    assert c["info"]["capturedAt"] == 1796281900 and c["info"]["money"] == 1300000
    assert c["info"]["class"] == "DRUID" and c["info"]["guild"] == "DGG"


@test
def equipped_items_keep_enchant_ids_and_text():
    lua = new_client()
    login(lua)
    by_slot = {i["slot"]: i for i in me(lua)["equipped"]["items"]}
    assert by_slot[1] == {"slot": 1, "id": 16900}, by_slot[1]
    assert by_slot[5] == {"slot": 5, "id": 16897, "ench": 1891, "enchText": "+4 All Stats"}, by_slot[5]
    assert by_slot[16]["ench"] == 2504


@test
def bags_count_stacks_together_and_remember_item_names():
    lua = new_client()
    login(lua)
    bags = me(lua)["bags"]["items"]
    assert bags == [{"id": 13444, "count": 20}, {"id": 13512, "count": 1}, {"id": 20749, "count": 2}], bags
    assert py(lua, db(lua)["items"][13444])["name"] == "Item 13444"


@test
def skips_secret_counts_instead_of_guessing():
    lua = new_client()
    G(lua).__state.bags[0][3] = lua.table(13512, 9, True)  # a secret stack count
    login(lua)
    assert [i["id"] for i in me(lua)["bags"]["items"]] == [13444, 20749]


@test
def uses_the_realm_name_when_the_game_gives_one():
    lua = new_client()
    G(lua).__state.realm = "CAMWOW US1 Realm 3 PvE"
    login(lua)
    assert me(lua)["world"] == "CAMWOWUS1Realm3PvE"


@test
def rpppvp_and_hardcore_worlds():
    for rules, world in (({"RPRuleset": True, "PvPRuleset": True}, "RPPvP"), ({"HardcoreRuleset": True}, "Hardcore")):
        lua = new_client()
        for k, v in rules.items():
            G(lua).__state.rules[k] = v
        login(lua)
        assert me(lua)["world"] == world, (rules, me(lua)["world"])


@test
def saves_nothing_when_the_world_is_unknown_and_says_why():
    # What broke the first build in the real client: no realm name and no ruleset answer.
    lua = new_client()
    G(lua).C_GameRules = None
    login(lua)
    fire(lua, "PLAYER_LOGOUT")
    assert len(py(lua, db(lua).characters) or {}) == 0
    assert "world false" in db(lua).status.lastSkipped


@test
def scans_are_debounced():
    lua = new_client()
    login(lua)
    for event in ("BAG_UPDATE_DELAYED", "PLAYER_MONEY", "PLAYER_EQUIPMENT_CHANGED"):
        fire(lua, event)
    assert len(G(lua).__timers) == 1
    G(lua).__flush()


@test
def never_scans_in_combat_and_catches_up_after():
    lua = new_client()
    login(lua)
    G(lua).__state.combat = True
    G(lua).__state.money = 1
    fire(lua, "PLAYER_MONEY")
    G(lua).__flush()
    assert me(lua)["info"]["money"] == 1234567
    G(lua).__state.combat = False
    fire(lua, "PLAYER_REGEN_ENABLED")
    G(lua).__flush()
    assert me(lua)["info"]["money"] == 1


@test
def reads_the_bank_only_while_it_is_open():
    lua = new_client()
    login(lua)
    fire(lua, "PLAYERBANKSLOTS_CHANGED")
    G(lua).__flush()
    assert "bank" not in me(lua)
    fire(lua, "BANKFRAME_OPENED")
    G(lua).__flush()
    assert me(lua)["bank"]["items"] == [{"id": 13444, "count": 20}, {"id": 13511, "count": 3}]
    fire(lua, "BANKFRAME_CLOSED")
    G(lua).__state.bank[6] = lua.table()
    fire(lua, "PLAYERBANKSLOTS_CHANGED")
    G(lua).__flush()
    assert len(me(lua)["bank"]["items"]) == 2, "a closed bank must not be rescanned"


@test
def reads_mail_while_the_mailbox_is_open():
    lua = new_client()
    s = G(lua).__state
    s.mail = lua.table(
        lua.table(5000, 0, lua.table(lua.table(13444, 10), lua.table(13512, 1))),
        lua.table(0, 2000, lua.table(lua.table(13444, 5))),  # COD: its money is not ours
        lua.table(100, 0, lua.table()),
    )
    login(lua)
    fire(lua, "MAIL_INBOX_UPDATE")
    G(lua).__flush()
    assert "mail" not in me(lua)
    fire(lua, "MAIL_SHOW")
    fire(lua, "MAIL_INBOX_UPDATE")
    G(lua).__flush()
    mail = me(lua)["mail"]
    assert mail["money"] == 5100, mail
    assert mail["items"] == [{"id": 13444, "count": 15}, {"id": 13512, "count": 1}], mail


def roster(lua):
    return lua.table(
        lua.table("Origami Dolphin", "Member", 3, 60, "DRUID", "Orgrimmar", "tank", "officer says hi", True, "Player-91-0A1B2C3D"),
        lua.table("Mira Dawnfield", "Officer", 1, 60, "PRIEST", "Ironforge", "", "", False, "Player-91-00000002"),
        lua.table("Hidden Name", "Member", 3, 55, "MAGE", "", "", "", False, None),
    )


@test
def roster_is_read_only_and_follows_permissions():
    lua = new_client()
    s = G(lua).__state
    s.roster = roster(lua)
    s.roster[2].lastOnline = lua.table(0, 0, 2, 5)
    s.roster[3][1] = G(lua).SECRET  # a secret name: skipped
    login(lua)
    fire(lua, "GUILD_ROSTER_UPDATE")
    G(lua).__flush()
    g = py(lua, db(lua).guilds["PvE/DGG"])
    assert (g["world"], g["guild"], g["region"], g["includesOffline"]) == ("PvE", "DGG", "US", True), g
    assert g["capturedBy"] == "Player-91-0A1B2C3D"
    assert [m["name"] for m in g["members"]] == ["Origami Dolphin", "Mira Dawnfield"]
    assert "officerNote" not in g["members"][0], "officer notes need permission"
    assert g["members"][1]["lastOnlineHours"] == 53 and g["members"][1]["online"] is False
    s.officer = True
    fire(lua, "GUILD_ROSTER_UPDATE")
    G(lua).__flush()
    assert py(lua, db(lua).guilds["PvE/DGG"])["members"][0]["officerNote"] == "officer says hi"


@test
def a_failing_scan_is_recorded_not_raised():
    lua = new_client()
    login(lua)
    G(lua).C_Container.GetContainerNumSlots = lua.eval("function() error('boom') end")
    fire(lua, "BAG_UPDATE_DELAYED")
    G(lua).__flush()
    assert "boom" in db(lua).status.lastError
    assert any("error" in m for m in G(lua).__printed.values())


@test
def slash_command_and_probe():
    lua = new_client()
    G(lua).__state.roster = roster(lua)
    login(lua)
    fire(lua, "BANKFRAME_OPENED")
    fire(lua, "MAIL_SHOW")
    G(lua).SlashCmdList.PEPPER("")
    G(lua).SlashCmdList.PEPPER("probe")
    printed = "\n".join(G(lua).__printed.values())
    assert "1 character(s) saved" in printed and "probe saved" in printed, printed
    results = py(lua, db(lua).probe["results"])
    assert results["Pepper world"] == "PvE"
    assert results["slot 5 parsed id/ench/suffix"].startswith("16897, 1891"), results["slot 5 parsed id/ench/suffix"]
    assert results["slot 5 tooltip enchant"] == '"+4 All Stats"'
    assert results["GetGuildRosterInfo(1) types"].count(",") == 16
    assert not any(v.startswith("error") for k, v in results.items() if k != "GetRealmID"), results
    # Recipes: a schematic is described with its product and reagents; the sweeps count them.
    assert results["has C_TradeSkillUI.GetRecipeSchematic"] == "true"
    assert results["recipe 17635 schematic"] == '"name=Test Flask out=13510 x1-1 reagents=8846x30/t1,8925x1/t1"', results["recipe 17635 schematic"]
    assert results["recipe 17635 info"] == '"name=Test Flask learned=false"'
    assert results["recipe 1249959 info"] == '"name=Test Tea learned=true"'
    assert results["recipe 25130 schematic"] == '"nil"'
    assert results["recipe schematic fields"] == "name outputItemID quantityMax quantityMin reagentSlotSchematics"
    assert results["recipe sweep classic ids"].startswith('"checked 30000 of 30000, 1 schematics, 1 make an item'), results["recipe sweep classic ids"]
    assert "17635>13510" in results["recipe sweep classic ids"]
    # The secret output is counted as a schematic, not as an item.
    assert results["recipe sweep forever ids"].startswith('"checked 35001 of 35001, 2 schematics, 1 make an item'), results["recipe sweep forever ids"]
    assert results["has C_AuctionHouse.GetBrowseResults"] == "false"


@test
def probe_without_the_recipe_api():
    lua = new_client()
    G(lua).C_TradeSkillUI = None
    login(lua)
    G(lua).SlashCmdList.PEPPER("probe")
    results = py(lua, db(lua).probe["results"])
    assert results["has C_TradeSkillUI.GetRecipeSchematic"] == "false"
    assert not any(k.startswith("recipe ") for k in results), results


@test
def a_sweep_stops_at_its_time_budget():
    lua = new_client()
    # A slow client: every clock read is 600 ms later, and the clock is read every 500 ids.
    lua.execute("local t = 0; function debugprofilestop() t = t + 600; return t end")
    login(lua)
    G(lua).SlashCmdList.PEPPER("probe")
    sweep = py(lua, db(lua).probe["results"])["recipe sweep classic ids"]
    assert sweep.startswith('"checked 1000 of 30000'), sweep


@test
def starts_over_from_a_db_of_another_shape():
    for saved in ('PepperDB = "junk"', "PepperDB = { schema = 2 }", "PepperDB = { schema = 1, characters = 5 }"):
        lua = new_client(saved)
        login(lua)
        assert db(lua).schema == 1 and me(lua)["name"] == "Origami Dolphin", saved


@test
def output_reloads_as_lua_and_keeps_other_characters():
    lua = new_client()
    login(lua)
    fire(lua, "PLAYER_LOGOUT")
    again = new_client(saved_variables(lua))
    s = G(again).__state
    s.guid, s.first, s.surname = "Player-91-0BBBBBBB", "Pocket", "Change"
    login(again)
    assert sorted(py(again, db(again).characters)) == ["Player-91-0A1B2C3D", "Player-91-0BBBBBBB"]


def fixture_text():
    """Main (bags, bank, mail, equipped, roster) and a bank alt (bags, bank, mail)."""
    lua = new_client()
    s = G(lua).__state
    s.roster = roster(lua)
    s.roster[2].lastOnline = lua.table(0, 0, 2, 5)
    s.mail = lua.table(lua.table(5000, 0, lua.table(lua.table(13444, 10))))
    login(lua)
    for event in ("BANKFRAME_OPENED", "MAIL_SHOW", "MAIL_INBOX_UPDATE", "GUILD_ROSTER_UPDATE"):
        fire(lua, event)
    G(lua).__flush()
    fire(lua, "PLAYER_LOGOUT")

    alt = new_client(saved_variables(lua))
    s = G(alt).__state
    s.guid, s.first, s.surname, s["class"], s.race, s.level = "Player-91-0BBBBBBB", "Pocket", "Change", "MAGE", "Undead", 12
    s.money, s.zone, s.guild, s.now = 98765432, "Orgrimmar", None, 1796290000
    s.equipped = alt.table()
    s.bags = alt.table_from({0: alt.table(alt.table(13446, 40), alt.table(13444, 60))})
    s.bank = alt.table_from({6: alt.table(alt.table(13510, 6))})
    s.mail = alt.table()
    login(alt)
    for event in ("BANKFRAME_OPENED", "MAIL_SHOW", "MAIL_INBOX_UPDATE"):
        fire(alt, event)
    G(alt).__flush()
    fire(alt, "PLAYER_LOGOUT")
    return saved_variables(alt)


def main():
    failed = 0
    forbidden = []
    for fn in tests:
        try:
            fn()
            print(f"ok    {fn.__name__}")
        except Exception as error:  # noqa: BLE001 — report every failure, then exit non-zero
            failed += 1
            print(f"FAIL  {fn.__name__}: {error!r}")
    # Every test's client is gone by now; the fixture run checks the traps once more.
    lua_text = fixture_text()
    check = new_client()
    check.globals().__state.roster = roster(check)
    login(check)
    for event in ("GUILD_ROSTER_UPDATE", "BANKFRAME_OPENED", "MAIL_SHOW", "MAIL_INBOX_UPDATE", "PLAYER_LOGOUT"):
        fire(check, event)
    check.globals().SlashCmdList.PEPPER("probe")
    check.globals().__flush()
    forbidden = list(check.globals().__forbidden.values())
    if forbidden:
        failed += 1
        print(f"FAIL  read_only_guild: called {forbidden}")
    else:
        print("ok    read_only_guild: no guild-mutating or traffic-sending call")
    if "--write-fixture" in sys.argv:
        FIXTURE.write_text(lua_text, encoding="utf-8", newline="\n")
        print(f"wrote {FIXTURE.relative_to(HERE.parents[1])}")
    total = len(tests) + 1
    print(f"{total - failed}/{total} passed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
