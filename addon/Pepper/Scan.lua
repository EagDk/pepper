-- What the logged-in character has: info, equipped gear, bags, and the bank and mailbox while
-- they are open (the game only lets an addon read them then).

local _, ns = ...

local FIRST_SLOT, LAST_SLOT = 1, 19

-- Containers ----------------------------------------------------------------------------

-- Bag ids from Enum.BagIndex where this client has them; the classic numbers otherwise.
local function BagIds()
    local index, ids = Enum and Enum.BagIndex, {}
    if index then
        for _, name in ipairs({ "Backpack", "Bag_1", "Bag_2", "Bag_3", "Bag_4", "ReagentBag", "Keyring" }) do
            if index[name] then ids[#ids + 1] = index[name] end
        end
    end
    if #ids == 0 then ids = { 0, 1, 2, 3, 4 } end
    return ids
end

-- Forever's bank is retail's: character bank tabs (unbought tabs report 0 slots). Older
-- layouts (one bank container plus bank bags) are the fallback.
local function BankIds()
    local index, ids = Enum and Enum.BagIndex, {}
    if index then
        for i = 1, 9 do
            local id = index["CharacterBankTab_" .. i]
            if id then ids[#ids + 1] = id end
        end
        if #ids == 0 and index.Bank then
            ids[1] = index.Bank
            for i = 1, 7 do
                if index["BankBag_" .. i] then ids[#ids + 1] = index["BankBag_" .. i] end
            end
        end
    end
    if #ids == 0 then ids = { -1, 5, 6, 7, 8, 9, 10, 11 } end
    return ids
end

-- Item info for the website's names, cached account-wide. Uncached items fill in on a later
-- scan, once the game has loaded them.
local function Remember(id)
    local items = ns.DB().items
    if items[id] then return end
    local getInfo = (C_Item and C_Item.GetItemInfo) or GetItemInfo
    if not getInfo then return end
    local name, _, quality, _, _, _, _, _, _, _, _, classID, subclassID = getInfo(id)
    name = ns.Text(name)
    if name then
        items[id] = { name = name, quality = ns.Number(quality), classID = ns.Number(classID), subclassID = ns.Number(subclassID) }
    end
end

-- Stacks of the same item (and enchant and suffix) are counted together.
local function Collector()
    local byKey, list = {}, {}
    local function add(id, count, link)
        -- A secret id or count is skipped, not guessed: a wrong count is worse than none.
        if ns.IsSecret(id) or ns.IsSecret(count) then return end
        id, count = ns.Number(id), ns.Number(count) or 1
        if not id or id <= 0 or count <= 0 then return end
        local _, ench, suffix = ns.ParseItemLink(link)
        local key = id .. ":" .. (ench or 0) .. ":" .. (suffix or 0)
        local entry = byKey[key]
        if entry then
            entry.count = entry.count + count
        else
            entry = { id = id, count = count, ench = ench, suffix = suffix }
            byKey[key] = entry
            list[#list + 1] = entry
            Remember(id)
        end
    end
    local function result()
        table.sort(list, function(a, b)
            if a.id ~= b.id then return a.id < b.id end
            if (a.ench or 0) ~= (b.ench or 0) then return (a.ench or 0) < (b.ench or 0) end
            return (a.suffix or 0) < (b.suffix or 0)
        end)
        return list
    end
    return add, result
end

local function ReadContainers(ids)
    local add, result = Collector()
    for _, bag in ipairs(ids) do
        local slots = ns.Number(C_Container.GetContainerNumSlots(bag)) or 0
        for slot = 1, slots do
            local info = C_Container.GetContainerItemInfo(bag, slot)
            if type(info) == "table" then add(info.itemID, info.stackCount, info.hyperlink) end
        end
    end
    return result()
end

-- Equipped gear ---------------------------------------------------------------------------

-- The enchant's own words ("+8 Stamina") from the tooltip, where the client offers that.
local function EnchantText(slot)
    local lineType = Enum and Enum.TooltipDataLineType and Enum.TooltipDataLineType.ItemEnchantmentPermanent
    if not (lineType and C_TooltipInfo and C_TooltipInfo.GetInventoryItem) then return nil end
    local ok, data = pcall(C_TooltipInfo.GetInventoryItem, "player", slot)
    if not ok or type(data) ~= "table" or type(data.lines) ~= "table" then return nil end
    for _, line in ipairs(data.lines) do
        if line.type == lineType then return ns.Text(line.leftText) end
    end
end

local function ReadEquipped()
    local items = {}
    for slot = FIRST_SLOT, LAST_SLOT do
        local link = GetInventoryItemLink("player", slot)
        local id, ench, suffix = ns.ParseItemLink(link)
        id = id or ns.Number(GetInventoryItemID("player", slot))
        if id then
            Remember(id)
            items[#items + 1] = { slot = slot, id = id, ench = ench, suffix = suffix, enchText = ench and EnchantText(slot) or nil }
        end
    end
    return items
end

-- Tasks -----------------------------------------------------------------------------------

-- Info, equipped and bags: readable any time out of combat.
ns.Task("character", function()
    local me = ns.Me()
    if not me then return end
    local now = ns.Now()
    local _, class = UnitClass("player")
    local _, race = UnitRace("player")
    local guild, guildRank = GetGuildInfo("player")
    me.info = {
        capturedAt = now,
        class = ns.Text(class),
        race = ns.Text(race),
        faction = ns.Text(UnitFactionGroup("player")),
        level = ns.Number(UnitLevel("player")),
        money = ns.Number(GetMoney()),
        zone = ns.Text(GetRealZoneText()),
        guild = ns.Text(guild),
        guildRank = ns.Text(guildRank),
    }
    me.equipped = { capturedAt = now, items = ReadEquipped() }
    me.bags = { capturedAt = now, items = ReadContainers(BagIds()) }
end)

ns.Task("bank", function()
    if not ns.bankOpen then return end
    local me = ns.Me()
    if not me then return end
    me.bank = { capturedAt = ns.Now(), items = ReadContainers(BankIds()) }
end)

ns.Task("mail", function()
    if not ns.mailOpen then return end
    local me = ns.Me()
    if not me then return end
    local add, result = Collector()
    local money = 0
    local maxAttachments = ATTACHMENTS_MAX_RECEIVE or 16
    for i = 1, ns.Number(GetInboxNumItems()) or 0 do
        local _, _, _, _, gold, cod = GetInboxHeaderInfo(i)
        gold, cod = ns.Number(gold), ns.Number(cod)
        if gold and gold > 0 and not (cod and cod > 0) then money = money + gold end
        for a = 1, maxAttachments do
            local _, id, _, count = GetInboxItem(i, a)
            if id then add(id, count, GetInboxItemLink and GetInboxItemLink(i, a)) end
        end
    end
    me.mail = { capturedAt = ns.Now(), items = result(), money = money }
end)

-- When to scan ------------------------------------------------------------------------------

for _, event in ipairs({ "PLAYER_ENTERING_WORLD", "BAG_UPDATE_DELAYED", "PLAYER_EQUIPMENT_CHANGED",
    "PLAYER_MONEY", "PLAYER_LEVEL_UP", "ZONE_CHANGED_NEW_AREA", "PLAYER_GUILD_UPDATE" }) do
    ns.On(event, function() ns.Request("character", 2) end)
end

ns.On("BANKFRAME_OPENED", function()
    ns.bankOpen = true
    ns.Request("bank", 0.5)
end)
ns.On("BANKFRAME_CLOSED", function() ns.bankOpen = false end)
for _, event in ipairs({ "PLAYERBANKSLOTS_CHANGED", "BAG_UPDATE_DELAYED" }) do
    ns.On(event, function()
        if ns.bankOpen then ns.Request("bank", 1) end
    end)
end

ns.On("MAIL_SHOW", function() ns.mailOpen = true end)
ns.On("MAIL_CLOSED", function() ns.mailOpen = false end)
ns.On("MAIL_INBOX_UPDATE", function()
    if ns.mailOpen then ns.Request("mail", 1) end
end)

-- The game writes SavedVariables right after this, so the logout snapshot runs now, not on
-- a timer. (/reload fires it too.)
ns.On("PLAYER_LOGOUT", function() ns.RunTask("character") end)
