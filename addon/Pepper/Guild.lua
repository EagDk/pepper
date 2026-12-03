-- The guild roster, read-only.
--
-- The guild also runs Guild-Muster, which manages the roster. Pepper only reads what the game
-- has already loaded and never changes guild state or adds traffic. It never calls:
--   GuildRoster / C_GuildInfo.GuildRoster       (asks the server for the roster)
--   SetGuildRosterShowOffline                   (changes the roster UI setting; Guild-Muster sets it)
--   GuildRosterSetPublicNote / GuildRosterSetOfficerNote, GuildPromote / GuildDemote,
--   GuildUninvite, GuildInvite, SetGuildRosterSelection
--   SendAddonMessage / C_ChatInfo.SendAddonMessage, or any chat send
-- It only listens for GUILD_ROSTER_UPDATE, which the default UI and Guild-Muster trigger.
-- addon/tests/run.py fails if any of those is called.

local _, ns = ...

-- GetGuildRosterLastOnline's years/months/days/hours as hours (months as 30 days).
local function HoursAgo(index)
    if not GetGuildRosterLastOnline then return nil end
    local y, m, d, h = GetGuildRosterLastOnline(index)
    y, m, d, h = ns.Number(y), ns.Number(m), ns.Number(d), ns.Number(h)
    if not (y or m or d or h) then return nil end
    return (y or 0) * 8760 + (m or 0) * 720 + (d or 0) * 24 + (h or 0)
end

ns.Task("roster", function()
    if not (IsInGuild and IsInGuild()) then return end
    local guild = ns.Text(GetGuildInfo("player"))
    local world = ns.World()
    local guid = ns.Text(UnitGUID and UnitGUID("player"))
    if not (guild and world) then return end

    local total = ns.Number(GetNumGuildMembers()) or 0
    if total == 0 then return end -- not loaded yet: wait for the next update

    local officerNotes = C_GuildInfo and C_GuildInfo.CanViewOfficerNote and C_GuildInfo.CanViewOfficerNote()
    local members = {}
    for i = 1, total do
        -- Retail's order, as Guild-Muster reads it on Forever.
        local name, rank, rankIndex, level, _, zone, note, officerNote, online, _, class, _, _, _, _, _, memberGuid =
            GetGuildRosterInfo(i)
        name = ns.Text(name)
        if name then
            online = (not ns.IsSecret(online)) and online and true or false
            members[#members + 1] = {
                name = name,
                guid = ns.Text(memberGuid),
                rank = ns.Text(rank),
                rankIndex = ns.Number(rankIndex),
                level = ns.Number(level),
                class = ns.Text(class),
                zone = ns.Text(zone),
                note = ns.Text(note),
                officerNote = (officerNotes and not ns.IsSecret(officerNotes)) and ns.Text(officerNote) or nil,
                online = online,
                lastOnlineHours = (not online) and HoursAgo(i) or nil,
            }
        end
    end

    -- Whether offline members were in the list: Pepper reads the setting, never sets it.
    local includesOffline = nil
    if GetGuildRosterShowOffline then
        local shown = GetGuildRosterShowOffline()
        if not ns.IsSecret(shown) then includesOffline = shown and true or false end
    end

    ns.DB().guilds[world .. "/" .. guild] = {
        world = world,
        guild = guild,
        region = ns.Region(),
        capturedAt = ns.Now(),
        capturedBy = guid,
        includesOffline = includesOffline,
        members = members,
    }
end)

ns.On("GUILD_ROSTER_UPDATE", function() ns.Request("roster", 5) end)
