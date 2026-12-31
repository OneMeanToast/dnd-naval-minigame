# Naval command rules, version 3

All geography, force counts, ship statistics and balance values are provisional game design. The campaign characters and narrative outcomes are preserved as specified in `SPEC.md`. This is a tactical abstraction, not a canonical map.

## Battle sequence

Campaign setup → War Council → Deployment → Turns in Initiative Order → Round End → Outcome. Operations temporarily replace the current tactical phase with an encounter pause. They never advance naval time. Autosave and exported JSON represent the same serializable state used by the rules engine.

Choose exactly three of five preparations. They apply once, upon confirming the council. Before battle, Revisiting War Council reconstructs the initial scenario and allows a fresh choice. Deployment must use legal, empty starting cells. Facing is editable from 0–5.

## Fleets, players and turns

Either side can have 1 to 30 ships, up to 12 of a class; the Kryn need at least one transport. The assault starts at 9 against 14 and the skirmish at 3 against 5. The DM can add ships during the battle, at the edge of the map or on any hex. They join the turn order next round.

There are eight player seats. A player can command any number of Kryn ships, hold a crew station, or both. Ships without a player belong to the DM. Seats and ships can be reassigned at any time.

When the battle begins every ship rolls initiative. A player rolls d20 plus their own bonus, once, for all their ships. Other ships roll d20 plus handling: +4 interceptors and hunters, +3 flagship, +2 wards and interdictors, +1 ships of the line. The order stays the same every round. The DM can type over any roll.

The highest ship acts first and receives 2 AP. Before giving an order it can **Wait**: it moves to just after the next ship and keeps that lower place in later rounds. The round ends when every ship has acted; hazards, objectives, statuses and forecast events then resolve. The Concordance acts on its own, or the DM can step through its orders. There is no timer.

The DM can switch to **Alternate fleets**, the version 2 rule: one Kryn ship, then one enemy, each side choosing any ship that has not acted.

## Hexes, wind and movement

Pointy-top hexes; the assault map is 112 by 74 with about 6,900 hexes that can be sailed, and the skirmish 36 by 24 with about 700. Islands are generated from the seed, so each seed is a different sea; every map is checked so that ships of the line can get through. Facing 0 is east, then clockwise: southeast, southwest, west, northwest, northeast.

A move costs 1 AP and follows a path within the ship's movement. Open sea costs 1, rough sea 2. Add 1 to a step that reverses the ship's heading or, under sail, goes straight into the wind. A ship ends facing the way it last sailed. A turn costs 1 AP and changes facing by one side.

A ship under sail with the wind astern or on either rear quarter moves 1 hex further. The wind can shift each round, and the next round's wind is shown in advance. The Concordance's engine-driven ships ignore wind.

Islands, reefs, batteries and other ships block movement. Ships of the line can't enter narrow channels. Slowed reduces movement by 1, never below 1. Invalid orders cost nothing.

Storm hexes are passable. Entering one leaves the ship exposed for the round; ending the round in one deals 6 damage. Burning deals 8 at round end.

**Full sail:** a ship with no detected enemy within 12 hexes moves 6 hexes further with each move.

## Charting and discoveries

Waters start under cloud. Kryn ships chart everything within 9 hexes (interceptors 12) as they sail. Enemy ships in uncharted water stay hidden, and their orders do not appear in the log.

A ship on or next to a discovery can investigate it for 1 AP. One player rolls; there is one attempt. A natural 20 always succeeds and a natural 1 always fails.

| Discovery | Check | Success | Failure |
|---|---|---|---|
| Drifting derelict | Investigation 13 | Ship regains 30 hull | 12 damage |
| Castaways | Athletics or Medicine 12 | Fleet gains 10 morale | Ship loses 10 morale |
| Ley-lit shoal | Arcana 14 | Full shields and an Aether Lance charge | Loses 20 shields |
| Tide obelisk | History or Arcana 15 | One perimeter charge removed | Exposed for 2 rounds |
| Smugglers' cove | Persuasion or Deception 13 | One extra raid | Loses 10 morale |
| Leviathan's rest | Nature or Animal Handling 16 | Nearest detected enemy within 12 takes 45 | Ship takes 25 |
| Dead lighthouse | Perception 12 | Charts 13 hexes, reveals the enemy for 2 rounds | Charts only nearby water |

## Crew stations

Each station acts once per round, free, aboard the ship that is activating. The DC is 11 on story, 13 on standard and 15 on hard.

| Station | Check | Success | Natural 20 |
|---|---|---|---|
| Captain | Persuasion or Intimidation | +1 AP (maximum 3) | Also +15 morale |
| Helm | Survival or water vehicles | Moves 1 hex further this round | Also clears slowed and interdicted |
| Gunner | Perception or Sleight of Hand | Next shot +5 to hit | Also +1 AP |
| Arcanist | Arcana or Religion | +20 shields | +40 instead |
| Bosun | Athletics or carpenter's tools | +15 hull, stops burning | +30 instead |
| Lookout | Perception or Nature | Charts 12 hexes, reveals the enemy this round | Next round too |

## Guns, arcs and damage

Port covers relative directions 4 and 5; starboard covers 1 and 2; bow covers 0. Stern direction 3 is outside those arcs. Battery weapons cover all directions. Bearing is computed in hex/world geometry, never screen coordinates.

Bow guns: range 1–4, accuracy +5, damage 2d10+7. Broadsides: range 1–5, accuracy +5, damage 2d10+15. Coastal lance: range 1–6, accuracy +5, damage 2d10+15. Each side/weapon may fire once per activation. Firing costs 1 AP.

A hit requires `d20 + accuracy + modifiers >= target defense`. Natural 1 always misses; natural 20 always hits and doubles rolled damage. Modifiers are:

- +2 attacking the target's stern.
- −3 against a target in a storm or under Storm Veil (not stacked).
- −2 when attacker morale is below 35.
- −1 when attacker is exposed; +2 when target is exposed.
- −2 to attacks longer than 3 hexes in an ash cloud round.

Islands and battery terrain block intervening line of sight. Range, detection, arc and cooldown are validated before spending AP or rolling. Damage removes shields, then hull. Ward subtracts 6 from weapon damage. Criticals and modifiers are visible in the chronicle. Hull 0 means destroyed and ineligible for activation. Hull damage reduces morale by 5 per hit.

Baseline line squadron: 120 hull/40 shields, speed 3, defense 12. Interceptor/hunter: 65/15, speed 4, defense 14. Ward frigate: 75/55, speed 3, defense 12. Battery: 95/20, stationary. Command and interdictor share the line chassis with different charges. The assault transport has 200 hull; shields are 60 in the skirmish and 80 in the assault, and its speed is 3.

## Arcane and support actions

Every implemented ability costs 1 AP. Charges and cooldowns are displayed. Cooldown decreases when that formation next activates: cooldown 1 is usable at its next activation; cooldown 2 skips the next activation. Temporary statuses expire at round ends, with their remaining duration displayed.

| Ability | Effect | Initial availability |
|---|---|---|
| Repair / rally | +15 hull and +15 morale, capped | 2 per formation |
| Brace | Ward for 2 round ends; reduce weapon damage by 6 | 99 uses |
| Ward Screen | Ally within 4 with line of sight: +25 shields capped at max, ward for 2 round ends | Ward frigates: 3; allied Aerenya adds 1 per Kryn formation |
| Disruption Pulse | Detected enemy within 4: −25 shields, interdicted for 2 round ends | Interdictor: 3; preparation/story may add charges |
| Storm Veil | Detection radius falls to 2, enemy accuracy −3, for 2 round ends | Interceptors/hunters: 2 |
| Aether Lance | Detected enemy within 7 and line of sight: 30 shield-first damage; cooldown 2 | Lines/command: 2 |
| Emergency Translation | Empty legal hex within 3, no path traversal | Transport: 1 |

Enemy interdictors within 3 of the departure or arrival cell block translation unless disabled. The interdicted status also blocks it. Translation still costs 1 AP. A dedicated translation selector exposes every legal destination within three hexes, including destinations behind an obstacle.

## Detection and enemy decisions

A formation detects enemies within 9 hexes (interceptors and hunters 12) with line of sight. Veil reduces this to 2. Reconnaissance grants Kryn temporary full detection. The DM can reveal fog, but the Concordance's own detection remains independent of that display setting.

The deterministic utility AI activates insertion assets first when running the test Kryn bot; the Concordance prioritizes legal shots at insertion threats and damaged formations. It seeks firing arcs, repairs, wards nearby damaged allies, and navigates around blockers using a route-distance field. With no detected enemies, each ship patrols its own post and chases what it can see within 20 hexes, or a transport within 34. Every proposed AI action is processed by the same command validator used for the DM's orders.

## Preparations and campaign modifiers

The UI shows exact preparation effects before commitment. Intelligence reveals the first round; Reinforcement adds 20 hull/current maximum to each Kryn formation; Sabotage disables the first battery for 3 rounds; Infiltration expands the deployment zone by four columns and operation trigger range by 3; Exploitation grants 2 disruption charges per Kryn formation with saved minds/liberated Crucible, or 1 Ruhl-derived charge otherwise.

The Crucible sets defensive charges: operational 3, liberated 1, destroyed 0. Saved minds plus a liberated Crucible grant 2 rounds of reconnaissance and one disruption charge per Kryn ship. Captive minds enable Free the Echoes. Lost minds never grant living-collective aid.

Allied Aerenya grants one ward charge per Kryn formation. With Khedrisil consumes one operation opportunity due to diplomatic uncertainty; it does not imply villainy, mind control, capture or death. Unavailable has no direct bonus.

Prepared Khedrisil sends reserves round 8 on the assault map. Disrupted delays them to 10 and reduces enemy morale by 15. Fixated delays them to 11 and disables his command ship for 2 rounds. Severely weakened removes defensive charges and enemy lance/disruption charges. Narrative edits after setup are audited but do not silently reapply starting bonuses.

Story difficulty scales enemy hull by 0.75; standard uses 1.0; hard uses 1.2. No difficulty mode changes dice after a roll. Forecast events repeat every six rounds: ash on the 2nd, storm drift on the 3rd, Ruhl's insight (+5 Kryn morale) on the 4th, adverse current (slowed for that round) on the 5th. Reserves are announced, and grow with the enemy fleet.

## Operations and victory

Operations cost one opportunity and normally trigger with a Kryn formation within 5 of an eligible target (8 with infiltration). Rescue uses a damaged friendly vessel; Free the Echoes requires captive minds. Exactly one operation may be pending. Default budget is 2; setup permits 0–99. Each standard template can be resolved once; custom operations accept 1–2 typed effect tokens.

Success applies the previewed three-unit effect; partial applies one. Failure costs 10 direct hull to the first surviving Kryn formation. Aborting spends the opportunity with no further effect. No operation dictates a player character's fate. Resolution must match the pending operation's ID and can only be applied once.

An insertion corridor is open while route support is active, defense charges are depleted, or all batteries are destroyed/disabled. Holding it through two round ends completes the corridor objective. Delivering a surviving assault transport onto a gold perimeter hex with an open corridor ends the battle. With two corridor holds and at least 60% of starting Kryn formations alive, the result is decisive; otherwise it is partial. If all assault-capable formations are lost before delivery, the result is defeat. At the configured round limit, an undelivered fleet withdraws. The DM can order withdrawal or explicitly adjudicate any result with an audited reason.

Outcome exports contain suggestions for the dungeon, not automatic canon. The naval game opens an approach; the party resolves the final dungeon and Khedrisil's personal climax in D&D.
