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

    ns.DB().probe = { at = ns.Now(), results = r }
    local count = 0
    for _ in pairs(r) do count = count + 1 end
    ns.Print(string.format("probe saved (%d checks). /reload to write it to disk. Bank open: %s, mailbox open: %s.",
        count, tostring(ns.bankOpen and true or false), tostring(ns.mailOpen and true or false)))
end
