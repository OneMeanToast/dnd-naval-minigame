# THE BATTLE FOR THE SHATTERED TEETH
## Cleanroom Implementation Specification for Codex

**Project:** D&D Act VI — Final Act / Meridian Astrolabe
**Artifact:** `SHATTERED_TEETH_NAVAL_WARGAME_SPEC.md`
**Revision:** 1.0 — 2026-11-29
**Status:** Implementation-ready specification; canon gaps explicitly marked
**Primary operator:** Dungeon Master (DM); six players collaboratively decide orders
**Implementation mandate:** Build a working, polished, local-first game, not a concept mockup, static UI, or a design-document generator.

---

## 0. CODEX EXECUTION DIRECTIVE (READ FIRST)

You are the principal engineer and game designer responsible for implementing this entire project end to end. **Do not stop at scaffolding, wireframes, a proof of concept, or a task list.** Deliver a playable browser game with the systems and acceptance criteria below. You may sequence your implementation into milestones internally, but continue through a tested vertical slice and the full specified gameplay loop before declaring completion. Make reasonable, clearly recorded engineering decisions without requesting permission for every detail.

1. Inspect the repository before making changes. If empty, initialize a new Next.js/TypeScript app. If an existing app exists, integrate without deleting unrelated work.
2. Read this document as the authoritative functional contract. Do not assume you can access earlier ChatGPT conversations. Preserve the **Established Canon** section; use **Provisional Game Design** values for mechanics and scenario layout.
3. Implement **game rules as a pure, deterministic TypeScript package** independent of React, Three.js, or the browser.
4. Implement the 3D tactical map using **React Three Fiber** and Three.js; implement all HUD, dialogs, DM controls, and accessibility using React DOM.
5. Provide a complete playable path: campaign setup → war council → deployment → tactical turns → optional Foundry encounter pause/resolution → outcome → export.
6. Include preconfigured playable scenarios, seeded random generation, persistent saves, replayable events, tests, build scripts, and a concise `README.md`.
7. Run typecheck, lint, tests, production build, and a browser smoke test if the environment supports one. Fix failures. Never claim unrun tests passed.
8. At the end, report what is implemented, how to launch, what was tested, remaining limitations, and how the DM exports battle consequences.

**Quality bar:** A live-tabletop-ready tactical experience that looks like an evocative fantasy naval command game and behaves like a small, coherent wargame. Favor completeness, reliability, and fast DM operation over sprawling systems or photorealistic assets.

---

## 1. PRODUCT VISION AND PLAYER EXPERIENCE

### 1.1 One-sentence pitch

A cinematic, turn-based, hex-driven **3D naval wargame** in which a six-character D&D party advises and directs the **Kryn Expeditionary Fleet** as it battles the **Concordance Navy** through the volcanic Shattered Teeth to breach the defenses of **Khedrisil's Meridian Astrolabe**, with optional short D&D 5e encounters resolved in Foundry VTT and fed back into the strategic battle.

### 1.2 Two linked layers

**Strategic layer (web app):** fleet deployment, movement, facing, firing arcs, damage, shields, hazards, enemy AI, objectives, preparation bonuses, scenario events, and naval victory conditions.

**Tactical down-and-in layer (Foundry VTT):** boarding, sabotage, extraction, infiltration, and command-ship raids. The web game generates an encounter brief, **pauses without advancing its clock**, and waits for the DM to enter success, partial success, or failure. It then applies an explicit, previewable strategic consequence and resumes.

The Foundry handoff is **manual and robust in v1**. Do not make the core game dependent on a running Foundry server, module installation, authentication, or network connection. Architect a future adapter but do not implement an untested real-time integration.

### 1.3 Audience and session constraints

- One DM operates the screen, while six players deliberate and vote verbally; no networked multiplayer required.
- A typical naval engagement should take **45–90 minutes** including one optional 10–20 minute Foundry encounter. Adjustable pacing must allow a shorter 20–30 minute demonstration.
- A DM should understand the next actionable choice within seconds, with no rulebook lookup.
- Strategic actions must be consequential but **bounded**: players are not being asked to invent an unlimited naval campaign the software cannot model.
- The experience is **not** a replacement for D&D roleplay. Creative proposals may be handled as short Foundry encounters or DM overrides with standardized game effects.
- Support desktop browsers first; an ultrawide or 16:9 monitor projected to the party is the main display. Mobile editing is not required, but the app must not crash on a small viewport.

### 1.4 Design touchstones

**Battlefleet Gothic-style** facing, positioning, broadsides, and high-stakes maneuvers; **Civilization-level** legibility and action economy; dark, regal **Kryn** naval aesthetics; mysterious, dangerous **Aeorian** magitech; volcanic black-rock islands, teal ocean, violet storms, and the distant monumental Astrolabe.

---

## 2. LORE: ESTABLISHED CANON VS. PROVISIONAL ASSUMPTIONS

### 2.1 Established campaign canon — preserve

- Setting: Exandria, Shattered Teeth archipelago; this is Act VI / the final assault arc.
- Antagonist: **Khedrisil**, an ancient Aeorian archmage leading the Concordance of Aethras. His greater objective concerns the Divine Gate, his lost daughters, and the Meridian Astrolabe.
- Strategic objective: the **Kryn Navy** assaults the **Concordance Navy** to create an approach for the party to reach and assault the **Meridian Astrolabe**.
- The Meridian Astrolabe is an immense, elaborate Aeorian installation with arcane architecture and multiple interior levels. A visual motif of dark stone/metal, gold geometric filigree, violet arcane energy, elevated structures, and concentric astrolabe rings is established.
- The **Drowned Caldera / Mnemonic Crucible** is an Astrolabe power source that consumes **sentient Aeorian consciousness preserved in water**. The party may destroy the engine or liberate the trapped minds.
- A **psionic veil** hid the genocide from **Aerenya**, Khedrisil's daughter; after its removal she arrives and Khedrisil may confront her. Their encounter can produce variable outcomes.
- **Professor Elgin Ruhl** is a gnomish Aeorian scholar and technical ally who can interpret Aeorian systems.
- Kryn, Concordance, Aerenya, Khedrisil, the Crucible, and the Aeorian collective must all have visible strategic relevance.
- The party has **six player characters**. This game must not force each player into an independent network session.
- Existing visual direction: stormy teal sea, jagged black volcanic islands, Kryn dark hulls and violet banners, warm deck lanterns, distant immense gold-and-violet Aeorian rings, ominous cloudscapes.

### 2.2 Unknown canonical details — do NOT fabricate as established fact

- Exact cartographic placement, coastline shapes, channel widths, distances, and navigability of individual Shattered Teeth islands.
- Exact naval order of battle, named admirals, fleet sizes, ship classes, and historical ship statistics.
- Exact external geometry and location of the Meridian Astrolabe relative to all islands.
- Final canonical outcome of the Crucible, Aerenya–Khedrisil confrontation, or Aeorian collective.
- The exact Foundry VTT world, scene IDs, or module APIs available in the DM's installation.

**Required solution:** Build a clearly labeled **"Tactical abstraction — not to scale"** scenario map. Store map layout, ship rosters, names, and mechanics as editable data. Never assert that invented island coordinates, fleet names, or tactical statistics are campaign canon. If the repository includes reliable map/room-graph references, inspect and adopt them with provenance; otherwise retain the editable abstraction.

### 2.3 Provisional game design — authorized for implementation

All specific numbers, ship archetypes, island positions, AI priorities, combat math, and victory thresholds in this specification are **design defaults**, not previously established lore. Make them configurable through typed scenario data and expose critical balance parameters to the DM.

---

## 3. REQUIRED TECHNOLOGY AND BOUNDARIES

### 3.1 Stack

- **Next.js** with App Router, **React**, **TypeScript** (`strict: true`).
- **Three.js** through `@react-three/fiber` and `@react-three/drei` for the battlefield.
- **Plain TypeScript** deterministic simulation core (no React imports in `/src/game`).
- Lightweight client state management (Zustand or equivalent) and pure reducers/commands.
- CSS Modules, Tailwind, or equivalent for a polished, accessible DOM HUD.
- **Vitest** for deterministic unit/integration tests; Playwright for smoke/e2e tests if available.
- Browser **localStorage** or IndexedDB for local-first persistence; versioned JSON import/export. No authentication, paid service, database, or mandatory backend.
- Pin compatible package versions and provide package-lock (or equivalent). Avoid unnecessary frameworks.

### 3.2 Hard architectural invariants

1. **The engine owns truth:** hex coordinates, ship state, RNG state, objectives, turn state, and battle outcomes exist in serializable game state; Three.js is only a renderer.
2. **Deterministic commands:** `applyCommand(state, command) -> {state, events}`. Same initial state + seed + command sequence yields identical results.
3. **No rules hidden in UI callbacks:** UI dispatches typed commands; core validates legality and returns clear rejection reasons.
4. **No inaccessible 3D-only controls:** every ship action is available in a DOM action panel; 3D selection is optional convenience.
5. **No magic network dependencies:** the game works offline after installation, without an external map, model, or asset service.
6. **No automatic Foundry API calls in v1:** encounter bridge is JSON and human adjudication.
7. **One battle-state source of truth:** autosave, manual save, replay, and exported result all derive from the same model.
8. **Narrative state is explicit:** never silently force Aerenya's fate, Khedrisil's posture, or Crucible outcome.

### 3.3 Suggested repository layout

```text
/
  SPEC.md                          # copy of this specification
  README.md
  package.json
  src/
    app/
      page.tsx
      layout.tsx
    game/
      types.ts
      rules/
        hex.ts
        movement.ts
        combat.ts
        visibility.ts
        objectives.ts
        operations.ts
        ai.ts
        resolve.ts
      scenarios/
        shatteredTeeth.ts
        tutorial.ts
      persistence/
        schema.ts
        migrations.ts
      tests/
    components/
      BattlefieldCanvas.tsx
      HexGrid.tsx
      ShipModel.tsx
      IslandTerrain.tsx
      AstrolabeBackdrop.tsx
      HUD.tsx
      WarCouncil.tsx
      DeploymentPanel.tsx
      ShipOrders.tsx
      EventLog.tsx
      EncounterModal.tsx
      DMConsole.tsx
      OutcomeReport.tsx
    store/
      battleStore.ts
    styles/
  public/
    assets/                        # optional local art, sounds, and 3D assets
  docs/
    RULES.md
    FOUNDRY_HANDOFF.md
    DESIGN_DECISIONS.md
  e2e/
```

Refactor filenames as needed but preserve separation of concerns.

---

## 4. THE GAME LOOP AND PHASE MACHINE

### 4.1 Phase sequence

```text
CAMPAIGN_SETUP
  -> WAR_COUNCIL
  -> DEPLOYMENT
  -> BATTLE_KRYN_ACTIVATION <-> BATTLE_CONCORDANCE_ACTIVATION
       -> ENCOUNTER_PAUSED -> ENCOUNTER_RESOLVED -> prior battle phase
       -> ROUND_END -> next round
  -> OUTCOME
  -> EXPORTED
```

The game must enforce valid transitions and show the current phase in the HUD.

### 4.2 Campaign setup

DM selects the outcomes of the preceding adventure using these fields:

| Variable | Values | Gameplay purpose |
|---|---|---|
| `crucibleStatus` | `destroyed`, `liberated`, `operational` | Alters Astrolabe defenses and energy supply |
| `collectiveStatus` | `saved`, `lost`, `captive` | Determines Aeorian support/intelligence |
| `aerenyaStatus` | `allied`, `with_khedrisil`, `unavailable` | Enables defensive aid or alternate consequences |
| `khedrisilPosture` | `disrupted`, `prepared`, `fixated_on_aerenya`, `severely_weakened` | Changes enemy tempo, reinforcements, or command quality |

Include a **Custom/Uncertain** narrative note field and a DM override toggle for combinations that appear contradictory. Warn rather than silently rejecting combinations: the actual campaign may justify unusual outcomes. Provide a **neutral sample preset** clearly marked as a demo, not a declaration of canon.

### 4.3 War council — choose exactly three of five

The Kryn admiralty already has a baseline assault plan. The PCs allocate support to **three** preparations:

1. **Intelligence Preparation:** reveal a selected enemy group or hidden hazard at deployment; show enemy intent preview for one round (or an equivalent measurable reconnaissance advantage).
2. **Fleet Reinforcement:** add one reserve Kryn support squadron or grant a defined shield/hull pool to Kryn units at battle start.
3. **Arcane Sabotage:** begin one Astrolabe-linked coastal battery or defensive pylon disabled for a specified number of rounds.
4. **Covert Infiltration:** unlock an alternate deployment zone and a boarding/sabotage special-operation opportunity.
5. **Aeorian Exploitation:** provide a bonus conditioned on `collectiveStatus` and `crucibleStatus`; saved minds provide superior intelligence or an arcane disruption charge, while lost/captive minds provide lesser Ruhl-derived technical support. Never grant an impossible liberation benefit when the minds were lost.

All five must be selectable; show the **exact mechanical effect** before confirmation. Once the player locks the three, record the selections in the save and event log. Allow a DM reset before battle begins. Ensure no selected option is a trap or a purely cosmetic choice.

### 4.4 Deployment

- Display Kryn starting zones, known enemy formations, obstacles, and approach corridors.
- Let DM position friendly squadrons within legal zones and set facing (0–5).
- Support auto-deploy and reset-deployment buttons.
- Apply war-council effects once, not again on load or replay.
- Confirm to begin the first tactical round.

### 4.5 Tactical round

Default: **alternating formation activations**. Kryn activates one eligible formation; Concordance AI activates one; repeat until both sides have activated all surviving formations. If one side runs out, the other finishes its remaining activations. Then resolve round-end effects, objectives, reinforcements, hazard progression, and victory checks.

Each formation has **2 action points (AP)** per activation. The DM can spend them on movement, turn, broadside, arcane ability, repair/rally, or a contextual operation; action legality and cost must be visible. A formation cannot activate twice in a round unless a named special rule explicitly permits it. The DM may choose to **Auto-Resolve Enemy Activation** or step through it with event explanations.

### 4.6 End conditions

At minimum, support **decisive victory**, **costly/partial victory**, **stalemate/withdrawal**, and **defeat**. Do not reduce the campaign to a single binary flag. A decisive result requires opening and maintaining an insertion corridor or disabling the principal defensive screen, while preserving enough Kryn strength to exploit the breach. A partial victory allows insertion with casualties/complications. Defeat means the assault is repulsed or the Kryn fleet cannot deliver the party.

Show an **Outcome Report** with actual losses, objectives, surviving assets, strategic consequences, and a machine-readable export for the Astrolabe dungeon. Permit DM adjudication if players resolve the battle through unexpected tabletop actions.

---

## 5. HEX MAP AND 3D WORLD

### 5.1 Hex coordinate standard

Use **pointy-top axial hex coordinates** `(q, r)` and cube-derived distance:

`distance(a,b) = (abs(a.q-b.q) + abs(a.q+a.r-b.q-b.r) + abs(a.r-b.r))/2`

Implement and unit-test axial neighbors, ring, radius, rotation, line interpolation, line of sight, and axial-to-world/world-to-axial conversion. All map logic uses integer hexes. Choose a consistent 3D world orientation and document it.

**Default battlefield:** approximately **24 × 18 playable hexes** (or an equivalent bounded axial footprint), with a small number of island clusters and navigable channels. Include a smaller **tutorial** map around 10 × 10 hexes.

### 5.2 Terrain types

- `open_sea`: passable, normal movement.
- `rough_sea`: passable, +1 movement cost and/or accuracy penalty.
- `reef`: impassable to deep-draft units unless a special route is enabled; damaging collision hazard.
- `volcanic_island`: impassable, blocks direct fire and line of sight.
- `narrow_channel`: passable, may restrict large formations/turns.
- `arcane_storm`: passable, hazard/visibility modifier.
- `coastal_battery`: static enemy emplacement anchored to land, with explicit health and range.
- `astrolabe_perimeter`: strategic objective area; visual backdrop is not a physically traversable ship hex unless the scenario explicitly defines it.

Render terrain as attractive 3D silhouettes: choppy water plane, hex overlay, extruded jagged basalt formations, lava fissures, mist, glowing wards, and visible coastal installations. **Keep the gameplay surface legible** under atmospheric effects. Use a map legend and optional tactical-flat rendering mode.

### 5.3 Ships and squadrons

The simulation controls **squadrons/formations** as single units; visual models may show one flagship plus smaller escorts. Do not simulate hundreds of independent ships.

Default full battle: **6–8 Kryn formations vs. 8–12 Concordance formations**, with smaller tutorial/vertical-slice scenarios. Ship archetypes are provisional:

| Archetype | Identity | Gameplay role |
|---|---|---|
| Kryn line squadron | armored broadside ships | resilient front line |
| Kryn interceptor | agile raiders | flanking and reconnaissance |
| Kryn ward frigate | protective spellship | shield support and anti-arcane defense |
| Kryn assault transport | carries insertion forces | must survive to reach breach |
| Concordance line squadron | heavy Aeorian artillery | dangerous broadside threat |
| Concordance hunter | agile pursuit ship | flank, intercept, board |
| Concordance interdiction vessel | anti-magic projector | suppress movement/arcane abilities |
| Concordance command ship | flagship | enhances AI command and reinforcement timing |
| Coastal battery | stationary arcane artillery | area denial; can be sabotaged |

Use data-driven hull, shields, morale, movement, AP, range, weapon damage, and ability definitions; do not hardcode archetypes into renderer branches.

### 5.4 Ship orientation and weapon arcs

- Each formation occupies one hex and has a facing integer `0..5` corresponding to the six axial directions.
- Facing affects movement cost, legal turns, and weapons.
- **Port and starboard broadsides** have side arcs; bow chasers have forward arcs. Implement a documented hex-direction arc calculation, not an arbitrary screen-space angle.
- A ship may not shoot through an island or another blocking terrain feature; line of sight is deterministic.
- Highlight legal movement cells, targetable enemies, firing arcs, range rings, and cover before the player commits an action.
- A visible **facing arrow** on each ship is mandatory.

### 5.5 3D camera and controls

- Default isometric/oblique camera showing the full tactical map.
- Pan, orbit, zoom, reset, and focus-selected controls; constrain camera so it cannot disappear under the water or get lost outside the map.
- Click/select a ship; hover hex shows coordinate, terrain, and reachable/targetable state.
- Animated movement between hex centers and broadside VFX; **game state commits immediately** and animations cannot block game progress or cause desync.
- Support reduced-motion mode and a tactical clarity toggle (less fog, simpler effects, stronger hex contrast).
- Maintain 30+ FPS on a typical modern laptop for the default scenario; prefer instancing and low-poly procedural models over heavy external assets.

### 5.6 Art direction

**Palette:** black/navy hulls, dark bronze and gold Aeorian ornament, violet Kryn sails and magic, cold teal sea, ember-orange volcanic glow, muted storm clouds. **Silhouette:** Kryn ships distinct from Concordance ships at a glance; Concordance is harsher, angular, and mechanized. **Backdrop:** enormous but distant Meridian Astrolabe, concentric rings and suspended towers, luminous purple core; it must not obscure units.

**Do not use:** generic sci-fi spacecraft, modern naval vessels, bright cartoon colors, randomly placed human character tokens, excessive bloom, or interface decorations that conceal tactical data.

Use procedurally built low-poly ships/islands if no local GLB assets exist. Add an asset-replacement interface so custom GLBs can later be swapped in without changing gameplay IDs or coordinates. Never depend on unlicensed third-party art or network-fetched models for the playable core.

---

## 6. COMBAT RULES — PLAYABLE DEFAULTS

These are **provisional balance defaults**; implement centrally as data/config. Prefer a coherent small ruleset over importing the entire D&D 5e ship-combat system.

### 6.1 Formation baseline

Every formation has:

- `hull` / `maxHull`: structural survival.
- `shields` / `maxShields`: magical protection, depleted before hull.
- `morale` 0–100: below thresholds, accuracy/initiative or retreat behavior worsens.
- `speed`: movement points per move action (typically 2–4 hexes).
- `turnCost`: cost of changing facing (usually 1 AP or a movement penalty).
- `ap`: 2 per activation.
- `weapons`: port, starboard, bow, special with range, damage, accuracy, cooldown, and arc.
- `statusEffects`: `burning`, `slowed`, `warded`, `interdicted`, `exposed`, etc., each with explicit duration.
- `faction`, `archetype`, `position`, `facing`, `activatedThisRound`, `abilityCharges`.

**Illustrative starting values:** line squadron 120 hull / 40 shields / speed 2; interceptor 65 hull / 15 shields / speed 4; ward frigate 75 hull / 55 shields / speed 3; transport 90 hull / 30 shields / speed 2. Concordance variants should be similar in total effective strength, with distinct roles. Final values must be tuned through tests/simulations.

### 6.2 Actions and AP costs

| Action | Default cost | Effect |
|---|---:|---|
| Move | 1 AP | traverse up to speed movement points; no illegal cells |
| Turn | 1 AP | rotate facing by one hex side (allow ship-specific agility) |
| Fire weapon | 1 AP | one legal broadside or bow attack; per-side once per activation |
| Rally/repair | 1 AP | small limited-use morale or hull restoration |
| Arcane ability | 1–2 AP | class-specific support/disruption with cooldown/charges |
| Prepare/brace | 1 AP | temporary defense until next activation |
| Special operation | scenario trigger | pauses battle; consumes an explicit opportunity resource, not a hidden free action |

A movement path must be legal and costed before committing. An invalid action does not consume AP or advance the RNG.

### 6.3 Attack resolution

Use a **seeded d20** model, visible in the combat log:

`attackTotal = d20 + weaponAccuracy + statusModifiers - targetEvasion - coverPenalty`

A hit occurs when `attackTotal >= targetDefense` (or an equivalent consistently documented formula). Avoid double-counting evasion. On hit, apply deterministic/seeded damage from the weapon profile, subtract shields first, then hull; critical on natural 20 may add a defined multiplier. A natural 1 always misses. Display roll, modifiers, shield damage, hull damage, and statuses. Use integer values for all combat state.

**Default target defense:** 12–16 depending on archetype; **weapon accuracy:** +2 to +6; **broadside damage:** ~18–35 before modifiers; tune for battles that resolve in ~8–12 rounds, not one-shot exchanges or 40-round slogs.

### 6.4 Naval positioning

- Firing arcs and island cover must matter at least as much as raw ship HP.
- Flanking or crossing an enemy's stern may grant a modest accuracy bonus; expose it in targeting UI.
- Collisions with reefs/islands are prohibited by default; scenario hazards may damage units entering marked hexes.
- A destroyed formation is removed from activation and leaves a visual wreck marker that may affect movement only if the scenario defines it.
- Retreat/withdrawal is a legal tactical outcome; ships may exit designated map edges when an objective permits it.

### 6.5 Arcane warfare

Implement a **small, reliable ability set**, not an open-ended spell system:

- `Ward Screen`: grant temporary shields to one nearby friendly formation.
- `Disruption Pulse`: temporarily suppress target shields or an arcane ability.
- `Storm Veil`: conceal or reduce hit chance in a small area for a limited duration.
- `Aether Lance`: focused long-range damage with cooldown.
- `Emergency Translation`: rare short-distance reposition for a qualifying unit; interdiction zones block it.

Khedrisil, Aerenya, Ruhl, and the Aeorian collective should modify **strategic resources and scenario events**, not become free-roaming godlike units that solve the entire naval battle.

### 6.6 Difficulty and balancing

Provide `story`, `standard`, and `hard` presets affecting enemy composition/AI aggression and starting resources, **not** secretly changing rolls after they occur. Story should be approachable for six D&D players unfamiliar with naval tactics; standard should demand sound positioning; hard should be punishing but fair. Include a quick tutorial overlay and an optional tactical recommendation button that suggests legal actions without executing them.

---

## 7. ENEMY AI

### 7.1 Principles

The Concordance should feel **organized and ruthless**, not omniscient. It may use known positions and its own detection state, but it must not target units hidden by fog of war. AI actions go through the same legal-command validator as player actions. AI behavior must be deterministic given state and seed.

### 7.2 Behavior priorities

1. Prevent the Kryn assault transport/insertion group from reaching the Astrolabe approach.
2. Defend coastal batteries and command ships when threatened.
3. Seek favorable broadside arcs and avoid exposing weak flanks.
4. Focus damaged or isolated Kryn formations when a tactically sound opportunity exists.
5. Exploit interdiction and shield-breaking synergies.
6. Withdraw crippled vessels or rally morale when appropriate.

Use a readable utility-score AI, not a language model or an external inference service. Give each AI decision an explainable log reason, e.g., `Interdicting assault transport: insertion threat 0.87`.

### 7.3 Khedrisil command posture modifiers

- `prepared`: coordinated enemy reserves or stronger command cohesion.
- `disrupted`: delayed reinforcements or reduced first-round coordination.
- `fixated_on_aerenya`: enemy command diverts one elite asset toward a narratively relevant objective; player can exploit but not automatically win.
- `severely_weakened`: weaker Astrolabe defensive support or fewer arcane charges.

These are transparent scenario modifiers, not a predetermined story outcome.

---

## 8. OBJECTIVES, EVENTS, AND CAMPAIGN CONSEQUENCES

### 8.1 Objectives

**Primary:** open an insertion corridor to the Astrolabe and escort at least one assault-capable Kryn formation to the designated approach before the battle ends.

**Secondary (configurable):** neutralize a coastal battery, defeat/disrupt the Concordance command ship, preserve Kryn flagship/transport, capture an intelligence vessel, prevent a reinforcement convoy, and keep allied casualties below a threshold.

Use **objective progress indicators** with explicit success/failure criteria. The game must not abruptly end simply because one side has no remaining ships if the narrative objective has already been achieved; adjudicate against the objective definitions.

### 8.2 Environmental and story events

Provide a small deck of seeded, deterministic events: arcane storm movement, volcanic ash visibility, a temporary current, Concordance reinforcement, Ruhl technical insight, and conditional Aeorian resonance. Events must be telegraphed before resolving when they materially threaten player assets.

### 8.3 Campaign-state effects

- `crucibleStatus = destroyed`: reduced Astrolabe power or fewer defensive charges; no rescued-minds bonus.
- `crucibleStatus = liberated`: weakened extraction network plus optional consciousness-based assistance, conditional on `collectiveStatus = saved`.
- `crucibleStatus = operational`: stronger Astrolabe arcane defenses.
- `collectiveStatus = saved`: reconnaissance/resonance advantage or one targeted disruption, **not** unlimited divine intervention.
- `collectiveStatus = lost`: no living-collective aid; Ruhl may still provide ordinary engineering analysis.
- `collectiveStatus = captive`: a risk/reward liberation special operation may become available.
- `aerenyaStatus = allied`: limited defensive ward or emergency intervention resource; cannot auto-win the battle.
- `aerenyaStatus = with_khedrisil`: do not assume mind control or villainy; expose a different diplomatic/intelligence complication.
- `aerenyaStatus = unavailable`: no direct Aerenya action.

### 8.4 Outcome export to the final dungeon

Export a JSON object plus a readable DM summary including:

- outcome category and battle seed;
- selected preparations and their applied effects;
- Kryn/Concordance surviving formations, losses, and morale;
- disabled/coastal defenses, captured assets, and opened insertion routes;
- all special operations and adjudicated outcomes;
- caldera campaign-state variables, unchanged unless explicitly edited;
- Khedrisil's final command posture;
- `insertionAdvantage` / `insertionComplication` arrays;
- recommended final-dungeon starting conditions, clearly marked as **suggestions for DM approval**.

The exported report must **not** declare a PC dead, Aerenya captured, or Khedrisil defeated unless the DM explicitly recorded that fact.

---

## 9. FOUNDRY VTT SPECIAL-OPERATION BRIDGE

### 9.1 Required v1 behavior

A special operation may be offered when an eligible ship/hex/objective/war-council condition is met. The player sees an operation card with **objective, suggested D&D encounter, stakes, estimated play time, cost, and possible consequences**. On launch:

1. Validate trigger, resource budget, and current phase.
2. Serialize and autosave battle state.
3. Transition to `ENCOUNTER_PAUSED` and **freeze all tactical turns, hazards, cooldowns, and RNG**.
4. Display a copyable/printable encounter brief for Foundry VTT.
5. DM runs the encounter in Foundry using existing scenes, actors, and 5e rules.
6. DM selects `success`, `partial_success`, `failure`, or `aborted` and may add narrative notes.
7. Show exact proposed changes to naval state **before applying** them.
8. DM confirms; apply once using a unique `operationResolutionId`; log the outcome; resume the prior activation.

**Idempotence is mandatory:** reloading or pressing confirm twice cannot apply rewards or damage twice.

### 9.2 Standardized operation templates

| Template | Suggested Foundry encounter | Default strategic effect |
|---|---|---|
| `silence_the_guns` | assault an Aeorian coastal artillery battery | disable target battery for 3 rounds (success); 1 round (partial) |
| `cut_the_head` | board Concordance command vessel | enemy command debuff and delayed reserves (success) |
| `break_the_ward` | sabotage perimeter shield pylon | reduce Astrolabe defensive charges / open approach |
| `rescue_the_lost` | rescue Kryn sailors amid wreckage | restore morale or preserve a damaged formation |
| `steal_the_charts` | infiltrate an intelligence ship | reveal hidden enemy assets/hazards |
| `free_the_echoes` | rescue captive Aeorian minds at relay | conditional intelligence/disruption support |

Failure must have bounded, explicit consequences (time/resource cost, squadron damage, lost opportunity), not an arbitrary total-party kill imposed by the web app. The actual Foundry encounter can, of course, have serious D&D stakes adjudicated by the DM.

### 9.3 Custom player creativity

Include a **Custom Operation** modal allowing the DM to type a title and narrative description, then map it to **one or two standardized effect tokens** from a bounded list:

- `enemy_command_disrupted`
- `coastal_defense_disabled`
- `friendly_reinforcement`
- `enemy_intelligence_revealed`
- `insertion_route_opened`
- `friendly_morale_restored`
- `enemy_shields_reduced`

Custom narrative flavor is unrestricted; mechanical consequences remain typed, inspectable, and testable. **Default budget: two special-operation opportunities per battle**, with a DM setting to raise, lower, or waive the cap. One operation at a time; no overlapping paused encounters.

### 9.4 Foundry-ready handoff

Provide an encounter brief in readable Markdown/plain text and a versioned JSON envelope with:

```ts
interface FoundryEncounterHandoff {
  schemaVersion: 1;
  operationId: string;
  operationType: string;
  title: string;
  context: string;
  strategicRound: number;
  targetFormationId?: string;
  targetHex?: Hex;
  suggestedDurationMinutes: number;
  encounterObjective: string;
  suggestedEnemies: string[]; // labels, not unverified actor IDs
  hazards: string[];
  successCriteria: string[];
  failureConsequences: string[];
  allowedOutcomes: Array<'success' | 'partial_success' | 'failure' | 'aborted'>;
  outcomeEffects: Record<string, EffectSpec[]>;
  dmNotes?: string;
}
```

Do **not** assume a particular Foundry world, scene ID, actor ID, or stat-block importer format. Provide clear `docs/FOUNDRY_HANDOFF.md` instructions for manually using the brief and recording the result. The web app should not attempt to generate playable Foundry scenes or proprietary assets automatically in v1.

---

## 10. GAME DATA CONTRACTS (TYPE-SAFE)

Use these interfaces as semantic requirements; refine them to make invalid states unrepresentable. Runtime-validate imported JSON and saves (Zod or equivalent).

```ts
type Faction = 'kryn' | 'concordance';
type Phase =
  | 'campaign_setup' | 'war_council' | 'deployment'
  | 'battle_kryn_activation' | 'battle_concordance_activation'
  | 'encounter_paused' | 'outcome';

type Hex = { q: number; r: number };
type Facing = 0 | 1 | 2 | 3 | 4 | 5;
type TerrainType =
  | 'open_sea' | 'rough_sea' | 'reef' | 'volcanic_island'
  | 'narrow_channel' | 'arcane_storm' | 'coastal_battery'
  | 'astrolabe_perimeter';

type CrucibleStatus = 'destroyed' | 'liberated' | 'operational';
type CollectiveStatus = 'saved' | 'lost' | 'captive';
type AerenyaStatus = 'allied' | 'with_khedrisil' | 'unavailable';
type KhedrisilPosture =
  | 'disrupted' | 'prepared' | 'fixated_on_aerenya' | 'severely_weakened';

type Preparation =
  | 'intelligence' | 'reinforcement' | 'arcane_sabotage'
  | 'covert_infiltration' | 'aeorian_exploitation';

interface CampaignState {
  crucibleStatus: CrucibleStatus;
  collectiveStatus: CollectiveStatus;
  aerenyaStatus: AerenyaStatus;
  khedrisilPosture: KhedrisilPosture;
  narrativeNotes: string;
  allowContradictoryStates: boolean;
}

interface WeaponProfile {
  id: string;
  label: string;
  arc: 'port' | 'starboard' | 'bow' | 'all';
  minRange: number;
  maxRange: number;
  accuracy: number;
  damage: { dice: number; sides: number; bonus: number };
  cooldownActivations: number;
}

interface Formation {
  id: string;
  name: string;
  faction: Faction;
  archetype: string;
  position: Hex;
  facing: Facing;
  hull: number;
  maxHull: number;
  shields: number;
  maxShields: number;
  morale: number;
  speed: number;
  ap: number;
  activatedThisRound: boolean;
  weapons: WeaponProfile[];
  statusEffects: StatusEffect[];
  abilityCharges: Record<string, number>;
  isAssaultCapable?: boolean;
}

interface Scenario {
  id: string;
  label: string;
  mapLabel: string;
  isCanonicalGeography: false;
  hexes: Array<{ hex: Hex; terrain: TerrainType; elevation?: number }>;
  deploymentZones: Record<Faction, Hex[]>;
  formations: Formation[];
  objectives: ObjectiveSpec[];
  reinforcements: ReinforcementSpec[];
  events: EventSpec[];
  balance: BalanceConfig;
}

interface GameState {
  schemaVersion: number;
  gameId: string;
  scenarioId: string;
  seed: number;
  rngState: number;
  phase: Phase;
  round: number;
  activeFormationId: string | null;
  campaign: CampaignState;
  preparations: Preparation[];
  formations: Formation[];
  terrain: Scenario['hexes'];
  objectives: ObjectiveState[];
  eventLog: GameEvent[];
  pendingEncounter: FoundryEncounterHandoff | null;
  appliedOperationResolutionIds: string[];
  specialOperationsRemaining: number;
  outcome: BattleOutcome | null;
}

type GameCommand =
  | { type: 'SET_CAMPAIGN'; patch: Partial<CampaignState> }
  | { type: 'SELECT_PREPARATIONS'; selections: Preparation[] }
  | { type: 'CONFIRM_WAR_COUNCIL' }
  | { type: 'DEPLOY'; formationId: string; to: Hex; facing: Facing }
  | { type: 'START_BATTLE' }
  | { type: 'ACTIVATE'; formationId: string }
  | { type: 'MOVE'; formationId: string; path: Hex[] }
  | { type: 'TURN'; formationId: string; direction: -1 | 1 }
  | { type: 'FIRE'; formationId: string; weaponId: string; targetId: string }
  | { type: 'USE_ABILITY'; formationId: string; abilityId: string; target?: string | Hex }
  | { type: 'END_ACTIVATION' }
  | { type: 'LAUNCH_OPERATION'; operationId: string }
  | { type: 'RESOLVE_OPERATION'; resolutionId: string; outcome: OperationOutcome; notes?: string }
  | { type: 'DM_OVERRIDE'; change: AuditedOverride }
  | { type: 'ADVANCE_PHASE' };
```

Define `StatusEffect`, `ObjectiveSpec`, `EffectSpec`, `GameEvent`, and remaining referenced types explicitly. Keep all state JSON serializable (no Maps, Sets, Dates, functions, class instances, or Three.js objects in persisted state). Use a seedable PRNG such as mulberry32 or xorshift with state carried in `GameState`.

### 10.1 Persistence and export

- Autosave after each accepted command and before entering an encounter pause.
- Manual Save, Load, Export Save JSON, Import Save JSON, New Battle, and Reset Scenario.
- Runtime schema validation and migration handling for schema version changes.
- One-click **Copy DM Summary** and **Export Campaign Outcome JSON**.
- Keep a capped event log with deterministic battle events; allow viewing a full exported log.
- Support a **replay** by preserving initial seed + accepted commands or a reproducible event sequence; at minimum, implement a read-only event log and deterministic command replay tests.

---

## 11. UI / UX REQUIREMENTS

### 11.1 Main tactical screen

**Center:** full 3D hex map with ships, terrain, target highlights, selection, and visual battle effects.

**Top bar:** battle title, phase, round, initiative/activation indicator, Kryn vs. Concordance strength, objectives, pause status, and menu.

**Left panel:** fleet roster with faction colors, hull/shields/morale, selection, and remaining activations.

**Right panel:** selected ship card with facing, weapon arcs, legal actions, AP, cooldowns, target preview, and confirmation controls.

**Bottom strip:** event log with concise outcomes and combat rolls; optional expansion for detailed history.

**Contextual overlays:** war council, deployment, special-operation briefing, encounter resolution, DM console, battle result.

### 11.2 DM console

Must support:

- Reveal/hide fog of war and enemy intent.
- Adjust formation hull/shields/morale, reposition ships, toggle status effects.
- Set/override campaign variables and objectives.
- Pause/unpause and skip a broken animation safely.
- Trigger a custom operation or mark a strategic objective complete.
- Apply an audited override with a mandatory short reason (e.g., `PCs sabotaged the flagship in Foundry`).
- Undo the last **non-random, non-irreversible** UI command when safe; if general undo is complex, provide a **restore autosave/checkpoint** path instead. Do not corrupt RNG state.
- Set story/standard/hard difficulty and special-operation budget before battle.

DM overrides must be logged and included in exported reports. The game should never hide a rules intervention.

### 11.3 UX and accessibility

- Visible text labels in addition to colors; do not rely on red/green distinction.
- Keyboard-focusable action controls and semantic buttons.
- Tooltips explaining every major statistic and ability.
- An **always-visible Next Action** prompt, e.g., `Select a Kryn formation to activate`.
- Confirmation before irreversible high-impact actions.
- No long modal chains for ordinary movement or attacks.
- Responsive panels that can collapse to maximize map area.
- Reduced-motion and tactical-clarity toggles; animation speed 0.5× / 1× / 2×.
- Avoid overly verbose in-world prose during turns; keep flavor in tooltips, briefs, and event interludes.

### 11.4 Audio

Optional, local-only, muted by default. No required soundtrack or remote audio asset. Do not block delivery on sound design.

---

## 12. CONTENT: TWO PLAYABLE SCENARIOS

### 12.1 Scenario A — Tactical Tutorial (mandatory)

- Approximately 10 × 10 hexes.
- **3 Kryn formations vs. 4 Concordance formations**, two island obstacles, one coastal battery.
- Objective: open a passage and escort a transport to an extraction/approach hex.
- At least one eligible special operation: disable the coastal battery.
- All essential actions available: move, turn, broadside, enemy AI, AP/round progression, operation pause/resume, win/lose.
- Complete in approximately 10–20 minutes of active play.

### 12.2 Scenario B — Battle for the Shattered Teeth (mandatory)

- Approximately 24 × 18 hexes with 3–5 abstract island clusters, reefs, arcane storm sectors, multiple channels, and the distant Astrolabe.
- **6–8 Kryn formations vs. 8–12 Concordance formations**; 1–3 coastal batteries or defensive nodes.
- All five preparations have measurable effects; choose three.
- All four campaign-state axes affect gameplay.
- At least three special-operation templates can trigger in a normal playthrough; all six exist as data-driven templates.
- Enemy reinforcements and a command-ship objective.
- Multiple viable approaches: direct engagement, flank/alternate route, and sabotage-assisted breach.
- A complete battle can end decisively, partially, in withdrawal, or in defeat.

### 12.3 Scenario provenance

Display in the map description: **"Playable tactical abstraction of the Shattered Teeth. Island placement, fleet counts, and ship specifications are provisional game-design assumptions pending canonical map/ORBAT integration."**

---

## 13. TEST PLAN AND ACCEPTANCE CRITERIA

Codex must implement tests, not merely write them in this document.

### 13.1 Pure engine unit tests

1. Axial distance, neighbors, ring, conversion, and rotation are correct.
2. A movement path through an island is rejected without AP loss.
3. Movement across rough sea charges correct movement cost.
4. Facing changes correctly alter port/starboard/bow target legality.
5. Island line of sight blocks fire.
6. Range limits are enforced and invalid shots do not consume AP or RNG.
7. Damage depletes shields before hull; destroyed ships cannot activate.
8. Status effects and cooldowns expire at the correct boundaries.
9. Each formation activates at most once per round unless explicitly authorized.
10. AI issues only legal commands and cannot attack unseen targets.
11. The same seed + commands yields identical event logs and end state.
12. War council requires exactly three distinct selections.
13. Every preparation produces its documented effect exactly once.
14. All campaign variables alter scenario setup or tactical behavior as documented.
15. Paused Foundry encounters freeze round/AI/RNG progression.
16. A special-operation resolution cannot be applied twice.
17. Custom operations use only allowed effect tokens.
18. Save → load → continue yields the same outcome as uninterrupted play.
19. Corrupt or incompatible imported saves fail gracefully with actionable messages.
20. Win, partial win, withdrawal, and defeat are each reachable and correctly exported.

### 13.2 Integration and browser tests

- Load tutorial without runtime errors; render 3D map and HUD.
- Select ship via 3D click **and** via DOM roster; both reflect same selected unit.
- Deploy, move, turn, fire, end activation, and watch AI response.
- Launch Foundry operation, export/copy brief, refresh, resume and adjudicate.
- Finish scenario, inspect outcome, export JSON and readable summary.
- Open DM console, apply override, verify audit entry and export.
- Load saved game after refresh and verify positions, AP, round, and pending operation.
- Verify UI is usable at 1920×1080 and 1366×768.
- Check no major console errors or uncaught promise rejections.

### 13.3 Balance smoke tests

Run at least 20 seeded autoplay simulations on tutorial and full scenario using simple Kryn bot behavior or scripted legal commands. Record win rates, average rounds, crashes, and stalemates. Adjust provisional stats so the default game typically concludes in **8–12 rounds**, while avoiding automatic first-turn victory or an unwinnable objective. Do not fake the test results.

### 13.4 Definition of done (ALL required)

- [ ] Fresh install succeeds from documented commands.
- [ ] Production build, typecheck, and tests pass.
- [ ] Both scenarios are playable from start to finish.
- [ ] 3D hex battlefield is interactive and visually coherent.
- [ ] Ship facing, movement, firing arcs, cover, damage, shields, and AP work.
- [ ] Enemy AI plays complete legal turns.
- [ ] All five preparations work; exactly three are selected.
- [ ] Caldera campaign-state inputs affect gameplay.
- [ ] Foundry encounter bridge pauses, generates brief, accepts result, and resumes.
- [ ] DM console can safely override state and records changes.
- [ ] Autosave/load, manual import/export, and outcome export work.
- [ ] Outcomes include persistent final-dungeon consequences.
- [ ] README, rules, and Foundry handoff instructions exist.
- [ ] No mandatory external APIs, authentication, or paid services.
- [ ] All invented geography and fleet statistics are labeled provisional.

---

## 14. IMPLEMENTATION ORDER — OPTIMIZED FOR A ONE-SHOT BUILD

**Milestone 1 — Deterministic engine:** types, scenario loading, hex math, movement, combat, round machine, seeded RNG, AI, objectives, tests. Make it playable through headless scripted commands first.

**Milestone 2 — 3D vertical slice:** procedural ocean, islands, hex overlay, ships with facing, selection, move/attack highlights, camera, core HUD. Complete tutorial scenario end-to-end.

**Milestone 3 — Campaign + war council:** caldera state, all five preparations, deployment, scenario modifiers, full-battle scenario, enemy reserves, and strategic objectives.

**Milestone 4 — Foundry bridge + DM controls:** operation triggers, pause/resume, brief generation, standardized resolution, custom operations, override audit log, persistence.

**Milestone 5 — Presentation + polish:** Astrolabe backdrop, environmental effects, combat feedback, event log, tutorial, responsive layout, accessibility, balance, export report, smoke tests.

**Stop condition:** Stop only after the Definition of Done is satisfied or an actual environment blocker prevents further work. If blocked, preserve the runnable state, document the blocker precisely, and finish every independent task possible.

---

## 15. ENGINEERING DECISIONS AND PITFALLS

- **Do not conflate render coordinates with hex coordinates.** The 3D map can be reskinned without changing rules.
- **Do not couple game progression to animations.** State changes are atomic; animation is presentational.
- **Do not use `Math.random()` inside core game logic.** Pass/advance the seeded PRNG state.
- **Do not allow AI to bypass action validators.** The AI selects legal commands only.
- **Do not calculate special-operation effects inside UI components.** Use typed effect resolvers.
- **Do not auto-generate Foundry actors or scenes from guessed IDs.** Manual v1 handoff is deliberate.
- **Do not build an unrestricted free-text LLM strategy interpreter.** Custom operations map narrative creativity to bounded effect tokens.
- **Do not treat visual spectacle as functional completion.** A pretty map with nonworking combat is not acceptable.
- **Do not turn the PCs into generic naval units.** They are decision-makers who occasionally resolve special operations in Foundry.
- **Do not hardcode Aerenya as a villain, a hostage, or a guaranteed ally.** Her state is selected from actual campaign events.
- **Do not force Khedrisil's death or survival through the naval game.** His personal climax remains a D&D story event.
- **Do not make the Astrolabe itself an ordinary ship target.** The fleet opens an insertion route; the party completes the final dungeon.
- **Do not invent canonical island names, admiral names, or ship histories** without labeling them provisional placeholders.

---

## 16. HANDOFF OUTPUTS CODEX MUST DELIVER

1. A working Next.js app with all dependencies and a reproducible local run command.
2. `README.md` with setup, launch, controls, game flow, save/export, and troubleshooting.
3. `docs/RULES.md` explaining naval mechanics in 2–4 readable pages.
4. `docs/FOUNDRY_HANDOFF.md` explaining how to use generated briefs with the existing Foundry VTT campaign and record outcomes.
5. `docs/DESIGN_DECISIONS.md` documenting any deviations, provisional balance decisions, and unresolved canon.
6. Automated tests, results, and any balance simulation notes.
7. A fully playable tutorial and full Shattered Teeth scenario.
8. A concise completion summary with actual test commands/results and known limitations.

### Required first-run UX

On first launch, show a title screen with **"Battle for the Shattered Teeth"**, **"Play Tutorial"**, **"Begin Campaign Battle"**, and **"Continue Saved Battle"** (disabled if no save). Provide an optional **"DM Quick Start"** overlay explaining the five-step game loop. Do not land on a blank canvas or developer-only dashboard.

---

## 17. FINAL PRODUCT TEST — THE TABLETOP NIGHT

Imagine six players at a table. The DM opens the game on a large screen, selects the caldera outcomes they just played, and asks the party to choose three naval preparations. They deploy their Kryn squadrons around ominous black islands beneath a distant violet-gold Astrolabe. Ships advance on visible hexes; facing matters; broadsides exchange fire; a Concordance interdiction vessel blocks the approach. The party chooses a boarding raid, the DM pauses the naval game, runs a short Foundry encounter, returns, records partial success, and sees the interdiction field flicker out for one round. The Kryn transport pushes through at great cost. The app generates a report identifying the surviving fleet, disabled defenses, insertion corridor, and complications the party will face in the Meridian Astrolabe.

**If that complete experience works without the DM opening a code editor, the build has succeeded.**

---

## 18. OPTIONAL NEXT ITERATION — NOT V1 BLOCKERS

- Direct Foundry VTT module integration using a versioned adapter/API.
- Import canonical island maps, room graphs, and custom GLB ship models.
- Split-screen or browser-based player voting and order proposals.
- Advanced formation doctrines, simultaneous order planning, and richer admiral AI.
- Weather forecasting, persistent fleet logistics, naval campaign branching.
- Export encounter journal entries directly into a Foundry world when authorized.

**Do not implement these before the v1 Definition of Done is met.**

---

## 19. READY-TO-PASTE CODEX LAUNCH PROMPT

> Read `SHATTERED_TEETH_NAVAL_WARGAME_SPEC.md` in full. Treat it as the authoritative implementation contract. Build the complete playable Next.js + React Three Fiber hex-based 3D naval wargame, including deterministic TypeScript engine, tactical tutorial, full Shattered Teeth battle, war council, campaign-state effects, enemy AI, Foundry VTT encounter pause/resume bridge, DM controls, persistence, outcome export, and tests. Do not stop after planning or scaffolding. Inspect the repository first, implement in milestones, run typecheck/tests/build/browser smoke tests, fix defects, and deliver a playable local app. Preserve campaign canon, label provisional geography/ORBAT, and document any deviations. Make reasonable decisions independently and report the actual completed functionality and test results at the end.
