
-- A made-up GuildMuster.lua in the layout Guild-Muster 0.31.79 saves (no real players). It
-- holds what the agent must read (guild profiles, _saved) and what it must leave alone
-- (blacklist, officer data, the hub export, settings). The two "Bibo" profiles are Forever's
-- short names: `name` is the first word only, the key is the roster's full name.
RevenantDB = {
["_saved"] = 1796281805,
["acct"] = "ACC-0000-0001",
["settings"] = {
["hubExport"] = true,
},
["myBlacklist"] = {
},
["hubExport"] = {
["DGG"] = {
["v"] = 1,
["updated"] = 1796200000,
["members"] = {
},
},
},
["guild"] = {
["DGG"] = {
["blacklist"] = {
["someone rude"] = {
["reason"] = "officers only",
},
},
["secure"] = {
["officerOnly"] = true,
},
["profiles"] = {
["mira dawnfield"] = {
["key"] = "mira dawnfield",
["name"] = "Mira Dawnfield",
["class"] = "PRIEST",
["race"] = "Human",
["level"] = 60,
["role"] = "healer",
["flex"] = "ranged",
["ready"] = true,
["main"] = true,
["mainAt"] = 1796000000,
["acct"] = "a1",
["att"] = "onyxia",
["attv"] = "onyxia",
["profs"] = "Enchanting:300:300,Tailoring:289:300,Cooking:150:150",
["gear"] = "1:16921:0,5:16923:1891,15:16926:0,16:18608:2504",
["gearAt"] = 1796281000,
["rev"] = 1796281000123,
},
["mira twoboxer"] = {
["key"] = "mira twoboxer",
["name"] = "Mira Twoboxer",
["class"] = "WARRIOR",
["level"] = 15,
["role"] = "tank",
["ready"] = false,
["main"] = false,
["acct"] = "a1",
["att"] = "",
["profs"] = "Herbalism:35:75,Mining:12:75",
["gear"] = "",
["gearAt"] = 1796100000,
},
["mira oldmain"] = {
["key"] = "mira oldmain",
["name"] = "Mira Oldmain",
["class"] = "MAGE",
["level"] = 60,
["main"] = true,
["mainAt"] = 1795000000,
["acct"] = "a1",
["att"] = "",
["profs"] = "",
["gear"] = "",
["gearAt"] = 0,
},
["toby flint"] = {
["key"] = "toby flint",
["name"] = "Toby Flint",
["class"] = "ROGUE",
["level"] = 60,
["role"] = "melee",
["flex"] = "melee",
["ready"] = false,
["main"] = true,
["att"] = "onyxia,hyjal,ONYXIA;drop,",
["attv"] = "",
["profs"] = "Leatherworking:300:300,Skinning:9999:300,Bad,Skinning:300:300",
["gear"] = "x:1:2,20:5:0,3:0:0,7:12345:0,7:999:0,8:2222:-15",
["gearAt"] = 1796281500,
},
["no name"] = {
["key"] = "no name",
["class"] = "MAGE",
},
["bibo hairyfoot"] = {
["key"] = "bibo hairyfoot",
["name"] = "Bibo",
["class"] = "DRUID",
["level"] = 60,
["role"] = "ranged",
["flex"] = "tank",
["ready"] = true,
["main"] = true,
["att"] = "onyxia",
["attv"] = "",
["profs"] = "Leatherworking:300:300",
["gear"] = "",
},
["bibo stonehand"] = {
["key"] = "bibo stonehand",
["name"] = "Bibo",
["class"] = "WARRIOR",
["level"] = 42,
},
},
},
["Empty Guild"] = {
["kos"] = {
},
},
},
}
LFGFilterDB = {
["playstyle"] = 1,
}
RevenantCharDB = nil
