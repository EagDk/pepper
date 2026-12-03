-- Pepper: keeps what the Wow Forever Sync website needs in PepperDB.
--
-- Addons can't make network calls. The game writes SavedVariables to
-- WTF/Account/<account>/SavedVariables/Pepper.lua on logout and /reload; the sync agent
-- (sync-agent/ in this repo) reads that file and uploads it.
--
-- Contract v1.0 (schema 1). The agent refuses any other schema: change a field's meaning and
-- bump SCHEMA here and ADDON_SCHEMA in sync-agent/src/payload.ts together.
--
--   PepperDB = {
--     schema = 1,
--     characters = {
--       [guid] = {                                   -- UnitGUID("player"): stable on Forever,
--         name, world, ruleset, region,              -- where realm names are not (see World())
--         info     = { capturedAt, class, race, faction, level, money, zone, guild, guildRank },
--         equipped = { capturedAt, items = { { slot, id, ench, suffix, enchText }, ... } },
--         bags     = { capturedAt, items = { { id, count, ench, suffix }, ... } },
--         bank     = { capturedAt, items = { ... } },          -- only while the bank is open
--         mail     = { capturedAt, items = { ... }, money },   -- only while the mailbox is open
--       },
--     },
--     guilds = { [world .. "/" .. guild] = { world, guild, region, capturedAt, capturedBy,
--                includesOffline, members = { { name, guid, rank, rankIndex, level, class,
--                zone, note, officerNote, online, lastOnlineHours }, ... } } },
--     items  = { [itemID] = { name, quality, classID, subclassID } },   -- names for the website
--     probe  = { ... },                                -- /pepper probe; never uploaded
--     status = { lastError, lastSkipped },             -- for /pepper; never uploaded
--   }
--
-- Each section has its own capturedAt (GetServerTime()). The server replaces a section only
-- with a newer one, so re-reading the same file stores nothing new.

local ADDON, ns = ...
ns.SCHEMA = 1

local PREFIX = "|cffff7d4fPepper:|r "

function ns.Print(message)
    DEFAULT_CHAT_FRAME:AddMessage(PREFIX .. message)
end

function ns.Now()
    if GetServerTime then return GetServerTime() end
    return time()
end

-- Retail's secret values (Forever has them): unreadable by addons, and an error to compare,
-- concatenate or use as a table key. Everything read from the game goes through these.
function ns.IsSecret(value)
    return issecretvalue ~= nil and issecretvalue(value) and true or false
end

function ns.Text(value)
    if ns.IsSecret(value) or type(value) ~= "string" or value == "" then return nil end
    return value
end

function ns.Number(value)
    if ns.IsSecret(value) or type(value) ~= "number" then return nil end
    return value
end

-- "item:16900:2504:0:0:0:0:0:..." out of a link: id, permanent enchant id, suffix id.
function ns.ParseItemLink(link)
    link = ns.Text(link)
    local itemString = link and link:match("item[%-?%d:]+")
    if not itemString then return nil end
    local fields, i = {}, 0
    for field in (itemString .. ":"):gmatch("([^:]*):") do
        i = i + 1
        fields[i] = field
    end
    local id = tonumber(fields[2] or "")
    if not id then return nil end
    local ench, suffix = tonumber(fields[3] or ""), tonumber(fields[8] or "")
    return id, (ench and ench ~= 0) and ench or nil, (suffix and suffix ~= 0) and suffix or nil
end

-- Identity ------------------------------------------------------------------------------

-- "Origami Dolphin". Since build 70009 UnitName returns the first name and the surname as
-- two values; earlier builds returned both in the first.
function ns.PlayerName()
    local first, surname = UnitName("player")
    first, surname = ns.Text(first), ns.Text(surname)
    if not first or first == UNKNOWNOBJECT then return nil end
    if surname then return first .. " " .. surname end
    return first
end

local STAND_IN = { normal = "PvE", pvp = "PvP", rp = "RP", rppvp = "RPPvP", hardcore = "Hardcore" }

local function RuleOn(rules, name)
    if rules[name] == nil then return false end
    local ok, on = pcall(C_GameRules.IsGameRuleActive, rules[name])
    if not ok or ns.IsSecret(on) then return nil end
    return on and true or false
end

-- "normal", "pvp", "rp", "rppvp" or "hardcore"; nil when the game can't say for sure.
function ns.Ruleset()
    local rules = Enum and Enum.GameRule
    if not rules or not (C_GameRules and C_GameRules.IsGameRuleActive) then return nil end
    local hardcore = RuleOn(rules, "HardcoreRuleset")
    if hardcore then return "hardcore" end
    local rp, pvp = RuleOn(rules, "RPRuleset"), RuleOn(rules, "PvPRuleset")
    if hardcore == nil or rp == nil or pvp == nil then return nil end
    if rp and pvp then return "rppvp" end
    if rp then return "rp" end
    if pvp then return "pvp" end
    return "normal"
end

-- Which world a character lives in. Forever has no realm list, and since a game update in
-- late November 2026 both realm names are empty, so the ruleset stands in for it (as
-- AltsForever does). nil when neither answers: then nothing is saved, rather than filed
-- under a guess that would split the character in two later.
function ns.World()
    local realm = ns.Text(GetNormalizedRealmName and GetNormalizedRealmName())
    if realm then return realm end
    realm = ns.Text(GetRealmName and GetRealmName())
    if realm then return (realm:gsub("[%s%-]", "")) end
    local ruleset = ns.Ruleset()
    return ruleset and STAND_IN[ruleset]
end

function ns.Region()
    local name = ns.Text(GetCurrentRegionName and GetCurrentRegionName())
    if name then return name end
    local id = ns.Number(GetCurrentRegion and GetCurrentRegion())
    return ({ [1] = "US", [2] = "KR", [3] = "EU", [4] = "TW", [5] = "CN" })[id or 0]
end

-- The DB --------------------------------------------------------------------------------

function ns.DB()
    -- A missing or foreign-shaped table starts over: the website keeps everything uploaded.
    if type(PepperDB) ~= "table" or PepperDB.schema ~= ns.SCHEMA then
        PepperDB = { schema = ns.SCHEMA }
    end
    for _, key in ipairs({ "characters", "guilds", "items", "status" }) do
        if type(PepperDB[key]) ~= "table" then PepperDB[key] = {} end
    end
    return PepperDB
end

-- The logged-in character's entry, with its identity refreshed; nil until the game can say
-- who and where the character is.
function ns.Me()
    local guid = ns.Text(UnitGUID and UnitGUID("player"))
    local name, world = ns.PlayerName(), ns.World()
    if not (guid and name and world) then
        ns.DB().status.lastSkipped = string.format("%d: character not identified yet (guid %s, name %s, world %s)",
            ns.Now(), tostring(guid ~= nil), tostring(name ~= nil), tostring(world ~= nil))
        return nil
    end
    local characters = ns.DB().characters
    local me = characters[guid]
    if type(me) ~= "table" then
        me = {}
        characters[guid] = me
    end
    me.name, me.world, me.ruleset, me.region = name, world, ns.Ruleset(), ns.Region()
    return me, guid
end

-- Tasks: debounced, never in combat, never raising into the game -----------------------

local tasks, pending, deferred = {}, {}, {}

function ns.Task(name, fn) tasks[name] = fn end

function ns.RunTask(name)
    pending[name] = nil
    if InCombatLockdown and InCombatLockdown() then
        deferred[name] = true
        return
    end
    local ok, err = pcall(tasks[name])
    if not ok then
        local status = ns.DB().status
        status.lastError = string.format("%d: %s: %s", ns.Now(), name, tostring(err))
        if not ns.errorShown then
            ns.errorShown = true
            ns.Print("|cffff4444error|r in " .. name .. ": " .. tostring(err) .. " (/pepper shows the last one)")
        end
    end
end

-- Run a task after `delay` seconds; requests meanwhile fold into that one run.
function ns.Request(name, delay)
    if pending[name] then return end
    pending[name] = true
    if C_Timer and C_Timer.After then
        C_Timer.After(delay or 2, function() ns.RunTask(name) end)
    else
        ns.RunTask(name)
    end
end

-- Events --------------------------------------------------------------------------------

local handlers = {}
local frame = CreateFrame("Frame")
frame:SetScript("OnEvent", function(_, event, ...)
    for _, handler in ipairs(handlers[event]) do handler(...) end
end)

function ns.On(event, handler)
    if not handlers[event] then
        handlers[event] = {}
        frame:RegisterEvent(event)
    end
    table.insert(handlers[event], handler)
end

ns.On("ADDON_LOADED", function(name)
    if name == ADDON then ns.DB() end
end)

ns.On("PLAYER_REGEN_ENABLED", function()
    for name in pairs(deferred) do
        deferred[name] = nil
        ns.Request(name, 1)
    end
end)

-- Slash command -------------------------------------------------------------------------

local function Ago(capturedAt)
    if not capturedAt then return "never" end
    local minutes = math.floor((ns.Now() - capturedAt) / 60)
    if minutes < 1 then return "just now" end
    if minutes < 120 then return minutes .. " min ago" end
    return math.floor(minutes / 60) .. " h ago"
end

SLASH_PEPPER1 = "/pepper"
SlashCmdList.PEPPER = function(input)
    local command = (input or ""):lower():match("^%s*(%S*)")
    if command == "probe" then
        ns.Probe()
        return
    end
    local db = ns.DB()
    local count = 0
    for _ in pairs(db.characters) do count = count + 1 end
    ns.Print(string.format("%d character(s) saved. The game writes them to disk when you log out or /reload; the sync agent uploads them from there.", count))
    local me = ns.Me()
    if me then
        ns.Print(string.format("%s (%s): bags %s, bank %s, mail %s.", me.name, me.world,
            Ago(me.bags and me.bags.capturedAt), Ago(me.bank and me.bank.capturedAt), Ago(me.mail and me.mail.capturedAt)))
    end
    if db.status.lastSkipped then ns.Print("last skipped: " .. db.status.lastSkipped) end
    if db.status.lastError then ns.Print("last error: " .. db.status.lastError) end
    ns.Print("/pepper probe checks this client's APIs and saves the answers for the website's developer.")
end
