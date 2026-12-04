-- /pepper probe: what this client offers, saved to PepperDB.probe for the developer to read
-- from the SavedVariables file after a /reload. Never uploaded. It records types and
-- shapes, plus your own character's values; for guildmates, only the shape of a roster row.
-- Open the bank or mailbox first to include those.

local _, ns = ...

local function Describe(...)
    local n = select("#", ...)
    local parts = {}
    for i = 1, n do
        local v = select(i, ...)
        if ns.IsSecret(v) then
            parts[i] = "<secret>"
        elseif type(v) == "string" then
            parts[i] = string.format("%q", v)
        else
            parts[i] = tostring(v)
        end
    end
    return n == 0 and "(nothing)" or table.concat(parts, ", ")
end

local function Has(path)
    local value = _G
    for part in path:gmatch("[^%.]+") do
        if type(value) ~= "table" then return false end
        value = value[part]
    end
    return value ~= nil
end

-- Recipes, for the website's crafting costs. Can this client describe a recipe nobody on this
-- account has learned, with no profession window open? A schematic would give the item made,
-- how many, and the reagents. The samples are Classic spell ids, picked for the recipes they
-- should be; the names in the answers show what they really are on Forever.
local RECIPE_SAMPLES = {
    17635, -- Flask of the Titans (alchemy)
    17636, -- Flask of Distilled Wisdom
    17571, -- Elixir of the Mongoose
    17573, -- Greater Arcane Elixir
    17580, -- Major Mana Potion
    25130, -- Brilliant Wizard Oil (enchanting)
    16641, -- Dense Sharpening Stone (blacksmithing)
    15935, -- Crispy Bat Wing (cooking)
    3275, -- Linen Bandage (first aid)
    1249959, -- Root Tea (cooking, a Forever recipe)
}

-- Spell id ranges to sweep, to see whether every recipe can be found this way and what it
-- costs: Classic's ids, and the range Forever's own recipes sit in. Each sweep stops after
-- its time budget, so the probe pauses the game for about two seconds at most.
local RECIPE_SWEEPS = {
    { "classic ids", 1, 30000 },
    { "forever ids", 1225000, 1260000 },
}
local SWEEP_BUDGET_MS = 1000

local function Shown(v)
    if ns.IsSecret(v) then return "<secret>" end
    return tostring(v)
end

local function DescribeSchematic(s)
    if type(s) ~= "table" then return Shown(s) end
    local reagents = {}
    local slots = type(s.reagentSlotSchematics) == "table" and s.reagentSlotSchematics or {}
    for i, slot in ipairs(slots) do
        local first = type(slot) == "table" and type(slot.reagents) == "table" and slot.reagents[1]
        reagents[i] = Shown(type(first) == "table" and first.itemID) .. "x" .. Shown(slot.quantityRequired)
            .. "/t" .. Shown(slot.reagentType)
    end
    return string.format("name=%s out=%s x%s-%s reagents=%s", Shown(s.name), Shown(s.outputItemID),
        Shown(s.quantityMin), Shown(s.quantityMax), table.concat(reagents, ","))
end

-- The fields a schematic has, once: Forever's names may differ from retail's.
local function SchematicKeys(s)
    local keys = {}
    for k in pairs(s) do keys[#keys + 1] = tostring(k) end
    table.sort(keys)
    return table.concat(keys, " ")
end

local function Sweep(first, last)
    local schematic = C_TradeSkillUI.GetRecipeSchematic
    local clock = debugprofilestop or function() return GetTime() * 1000 end
    local start = clock()
    local checked, tables, made, sample = 0, 0, 0, {}
    for id = first, last do
        local ok, s = pcall(schematic, id, false)
        checked = checked + 1
        if ok and type(s) == "table" then
            tables = tables + 1
            local out = s.outputItemID
            if out and not ns.IsSecret(out) then
                made = made + 1
                if #sample < 12 then sample[#sample + 1] = id .. ">" .. tostring(out) end
            end
        end
        if checked % 500 == 0 and clock() - start > SWEEP_BUDGET_MS then break end
    end
    return string.format("checked %d of %d, %d schematics, %d make an item, %.0f ms; e.g. %s",
        checked, last - first + 1, tables, made, clock() - start, table.concat(sample, " "))
end

local function ProbeRecipes(put, try)
    for _, path in ipairs({ "C_TradeSkillUI.GetRecipeSchematic", "C_TradeSkillUI.GetRecipeInfo",
        "C_TradeSkillUI.GetAllRecipeIDs", "C_TradeSkillUI.GetRecipeItemLink", "C_TradeSkillUI.GetRecipeOutputItemData",
        "C_TradeSkillUI.IsTradeSkillReady", "debugprofilestop" }) do
        put("has " .. path, Has(path))
    end
    if not Has("C_TradeSkillUI.GetRecipeSchematic") then return end
    local TS = C_TradeSkillUI
    if TS.IsTradeSkillReady then try("trade skill window ready", TS.IsTradeSkillReady) end
    local keysShown = false
    for _, id in ipairs(RECIPE_SAMPLES) do
        try("recipe " .. id .. " schematic", function()
            local s = TS.GetRecipeSchematic(id, false)
            if type(s) == "table" and not keysShown then
                keysShown = true
                put("recipe schematic fields", SchematicKeys(s))
            end
            return DescribeSchematic(s)
        end)
        if TS.GetRecipeInfo then
            try("recipe " .. id .. " info", function()
                local info = TS.GetRecipeInfo(id)
                if type(info) ~= "table" then return Shown(info) end
                return "name=" .. Shown(info.name) .. " learned=" .. Shown(info.learned)
            end)
        end
    end
    for _, sweep in ipairs(RECIPE_SWEEPS) do
        try("recipe sweep " .. sweep[1], Sweep, sweep[2], sweep[3])
    end
end

-- The auction house, for prices from your own searches: which of retail's calls exist.
local function ProbeAuctionHouse(put)
    for _, path in ipairs({ "C_AuctionHouse.GetBrowseResults", "C_AuctionHouse.GetNumItemSearchResults",
        "C_AuctionHouse.GetItemSearchResultInfo", "C_AuctionHouse.GetNumCommoditySearchResults",
        "C_AuctionHouse.GetCommoditySearchResultInfo", "C_AuctionHouse.GetItemKeyInfo",
        "QueryAuctionItems", "GetAuctionItemInfo" }) do
        put("has " .. path, Has(path))
    end
end

function ns.Probe()
    local r = {}
    local function put(key, value) r[key] = tostring(value) end
    local function try(key, fn, ...)
        local ok, result = pcall(function(...) return Describe(fn(...)) end, ...)
        r[key] = ok and result or ("error: " .. tostring(result))
    end

    -- Client
    try("GetBuildInfo", GetBuildInfo)
    put("WOW_PROJECT_ID", WOW_PROJECT_ID)

    -- Who and where
    try("UnitName(player)", UnitName, "player")
    try("UnitGUID(player)", UnitGUID, "player")
    try("GetRealmName", GetRealmName)
    try("GetNormalizedRealmName", GetNormalizedRealmName)
    if GetRealmID then try("GetRealmID", GetRealmID) end
    put("Pepper ruleset", ns.Ruleset())
    put("Pepper world", ns.World())
    if GetCurrentRegion then try("GetCurrentRegion", GetCurrentRegion) end
    if GetCurrentRegionName then try("GetCurrentRegionName", GetCurrentRegionName) end

    -- APIs Pepper relies on
    for _, path in ipairs({ "C_Container.GetContainerItemInfo", "C_Container.GetContainerNumSlots",
        "GetInboxNumItems", "GetInboxHeaderInfo", "GetInboxItem", "GetInboxItemLink", "ATTACHMENTS_MAX_RECEIVE",
        "C_TooltipInfo.GetInventoryItem", "Enum.TooltipDataLineType.ItemEnchantmentPermanent", "issecretvalue",
        "GetGuildRosterInfo", "GetGuildRosterLastOnline", "GetGuildRosterShowOffline",
        "C_GuildInfo.CanViewOfficerNote", "C_Club.GetGuildClubId", "C_GameRules.IsGameRuleActive",
        "C_Item.GetItemInfo", "C_Timer.After", "GetServerTime" }) do
        put("has " .. path, Has(path))
    end

    -- Bag ids
    if Enum and Enum.BagIndex then
        local names = {}
        for name, id in pairs(Enum.BagIndex) do names[#names + 1] = name .. "=" .. tostring(id) end
        table.sort(names)
        put("Enum.BagIndex", table.concat(names, " "))
    else
        put("Enum.BagIndex", "missing")
    end
    try("backpack slot 1", function()
        return C_Container.GetContainerNumSlots(0), C_Container.GetContainerItemInfo(0, 1) ~= nil
    end)
    try("GetMoney secret?", function() return ns.IsSecret(GetMoney()) end)

    -- Equipped: the item string's fields and the tooltip's enchant line
    for _, slot in ipairs({ 5, 16 }) do
        local link = GetInventoryItemLink("player", slot)
        put("slot " .. slot .. " item string", link and link:match("item[%-?%d:]+") or "empty")
        put("slot " .. slot .. " parsed id/ench/suffix", Describe(ns.ParseItemLink(link)))
        try("slot " .. slot .. " tooltip enchant", function()
            local data = C_TooltipInfo.GetInventoryItem("player", slot)
            local lineType = Enum.TooltipDataLineType.ItemEnchantmentPermanent
            for _, line in ipairs(data and data.lines or {}) do
                if line.type == lineType then return line.leftText end
            end
            return "none"
        end)
    end

    -- Bank and mail, only while open
    put("bank open", ns.bankOpen and true or false)
    if ns.bankOpen and Enum and Enum.BagIndex and Enum.BagIndex.CharacterBankTab_1 then
        try("bank tab 1 slots", C_Container.GetContainerNumSlots, Enum.BagIndex.CharacterBankTab_1)
    end
    put("mail open", ns.mailOpen and true or false)
    if ns.mailOpen then
        try("GetInboxNumItems", GetInboxNumItems)
        if (GetInboxNumItems() or 0) > 0 then
            try("GetInboxHeaderInfo(1) count", function() return select("#", GetInboxHeaderInfo(1)) end)
            try("GetInboxItem(1, 1) types", function()
                local out = {}
                for i, v in ipairs({ GetInboxItem(1, 1) }) do out[i] = type(v) end
                return table.concat(out, ",")
            end)
        end
    end

    -- Guild roster: the shape only
    try("IsInGuild", IsInGuild)
    if IsInGuild and IsInGuild() then
        try("GetGuildInfo(player)", GetGuildInfo, "player")
        try("GetNumGuildMembers", GetNumGuildMembers)
        if GetGuildRosterShowOffline then try("GetGuildRosterShowOffline", GetGuildRosterShowOffline) end
        if C_GuildInfo and C_GuildInfo.CanViewOfficerNote then try("CanViewOfficerNote", C_GuildInfo.CanViewOfficerNote) end
        try("GetGuildRosterInfo(1) types", function()
            local values, out = { GetGuildRosterInfo(1) }, {}
            for i = 1, select("#", GetGuildRosterInfo(1)) do
                out[i] = ns.IsSecret(values[i]) and "secret" or type(values[i])
            end
            return table.concat(out, ",")
        end)
    end

    ProbeRecipes(put, try)
    ProbeAuctionHouse(put)

    ns.DB().probe = { at = ns.Now(), results = r }
    local count = 0
    for _ in pairs(r) do count = count + 1 end
    ns.Print(string.format("probe saved (%d checks). /reload to write it to disk. Bank open: %s, mailbox open: %s.",
        count, tostring(ns.bankOpen and true or false), tostring(ns.mailOpen and true or false)))
end
