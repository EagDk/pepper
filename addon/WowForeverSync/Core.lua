-- Wow Forever Sync: keeps a snapshot of each character in WowForeverSyncDB.
--
-- Addons can't make network calls. The game writes SavedVariables to
-- WTF/Account/<account>/SavedVariables/WowForeverSync.lua on logout and /reload; the sync agent
-- (sync-agent/ in this repo) reads that file and uploads it.
--
-- Layout, schema 1. The agent refuses any other schema, so bump SCHEMA here and ADDON_SCHEMA in
-- sync-agent/src/payload.ts together when a field changes meaning.
--
--   WowForeverSyncDB = {
--     schema = 1,
--     characters = {
--       [realm] = {
--         [name] = {
--           capturedAt = <GetServerTime(), epoch seconds>,
--           class, race, faction, level, money (copper), zone, guild, guildRank,
--           equipment = { [slot] = itemID },   -- inventory slots 1-19
--         },
--       },
--     },
--   }
--
-- capturedAt is what makes uploads idempotent: the same snapshot read twice has the same
-- (realm, name, capturedAt), which the server stores once.

local SCHEMA = 1
local FIRST_SLOT, LAST_SLOT = 1, 19
local PREFIX = "|cff66ccffWow Forever Sync:|r "

local function Print(message)
    DEFAULT_CHAT_FRAME:AddMessage(PREFIX .. message)
end

local function Now()
    if GetServerTime then return GetServerTime() end
    return time()
end

-- The display name ("Camelot", "Some Realm"). Falls back to the normalized one.
local function RealmName()
    local realm = GetRealmName and GetRealmName()
    if realm and realm ~= "" then return realm end
    realm = GetNormalizedRealmName and GetNormalizedRealmName()
    if realm and realm ~= "" then return realm end
    return nil
end

local function Equipment()
    local items = {}
    for slot = FIRST_SLOT, LAST_SLOT do
        local itemID = GetInventoryItemID("player", slot)
        if itemID then items[slot] = itemID end
    end
    return items
end

local function EnsureDB()
    -- A missing or foreign-shaped table starts over. The website keeps the history.
    if type(WowForeverSyncDB) ~= "table" or WowForeverSyncDB.schema ~= SCHEMA then
        WowForeverSyncDB = { schema = SCHEMA, characters = {} }
    end
    if type(WowForeverSyncDB.characters) ~= "table" then
        WowForeverSyncDB.characters = {}
    end
    return WowForeverSyncDB
end

-- Returns realm, name, snapshot; or nil while the character isn't fully loaded.
local function TakeSnapshot()
    local name = UnitName("player")
    local realm = RealmName()
    if not name or name == "" or name == UNKNOWNOBJECT or not realm then return nil end

    local _, class = UnitClass("player")
    local _, race = UnitRace("player")
    local guild, guildRank = GetGuildInfo("player")

    return realm, name, {
        capturedAt = Now(),
        class = class,
        race = race,
        faction = UnitFactionGroup("player"),
        level = UnitLevel("player"),
        money = GetMoney(),
        zone = GetRealZoneText(),
        guild = guild,
        guildRank = guildRank,
        equipment = Equipment(),
    }
end

local function Save()
    local realm, name, snapshot = TakeSnapshot()
    if not realm then return false end
    local db = EnsureDB()
    db.characters[realm] = db.characters[realm] or {}
    db.characters[realm][name] = snapshot
    return true
end

local frame = CreateFrame("Frame")
frame:RegisterEvent("ADDON_LOADED")
frame:RegisterEvent("PLAYER_ENTERING_WORLD")
frame:RegisterEvent("PLAYER_LOGOUT")
frame:SetScript("OnEvent", function(self, event, arg1)
    if event == "ADDON_LOADED" then
        if arg1 == "WowForeverSync" then
            EnsureDB()
            self:UnregisterEvent("ADDON_LOADED")
        end
    else
        -- Login, /reload and zoning keep the in-memory copy current; logout takes the snapshot
        -- the game writes to disk.
        Save()
    end
end)

SLASH_WOWFOREVERSYNC1 = "/wfs"
SlashCmdList.WOWFOREVERSYNC = function()
    local db = EnsureDB()
    local count = 0
    for _, byName in pairs(db.characters) do
        for _ in pairs(byName) do count = count + 1 end
    end
    Print(string.format("%d character(s) saved. The game writes them to disk when you log out or /reload, and the sync agent uploads them from there.", count))
end
