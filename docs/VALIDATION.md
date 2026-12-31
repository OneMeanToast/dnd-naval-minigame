# Validation

## Checked

- Typecheck and lint pass; 44 of 44 rules tests pass; the static site and single-file build both succeed.
- Played in Chromium from the title screen with no console errors: fleet and player setup, council, deployment, initiative, waiting, typed initiative, placing a reinforcement on the map, turning, firing, launching a raid, enemy turns, the outcome screen, undo (including back across an enemy turn), and reopening an autosave.
- Camera tested with real pointer and key input: drag, wheel zoom, right-drag, WASD, F, C and dragging the small map.
- A large battle, 18 ships against 27 with eight players, ran through its opening turns.
- Late in a default assault the game's own code took about 3 ms per frame, not counting drawing.
- Layout checked at 1280x720, 1000x640 and a 390px phone. A laptop is the intended screen.

## Simulated battles

20 per row, default fleets, standard difficulty, the computer playing both sides. "Fleet" uses no crew rolls or discoveries; "party" uses both.

| Battle | Table | Decisive | Partial | Withdrawal | Defeat | Average rounds |
|---|---|---:|---:|---:|---:|---:|
| Skirmish | Fleet | 9 | 5 | 2 | 4 | 13.05 |
| Skirmish | Party | 20 | 0 | 0 | 0 | 11.9 |
| Assault | Fleet | 9 | 6 | 0 | 5 | 21.35 |
| Assault | Party | 14 | 5 | 0 | 1 | 21.6 |

These show the battle can be lost and that crew rolls matter. They don't predict how real players will do.

## Not checked

- Frame rate on a real graphics card. Testing used a software renderer.
- Balance of any fleet other than the defaults. The builder's difficulty note is an estimate from ship counts.
- Two-finger touch gestures, Safari and Firefox.
- Sound, by ear.
- How long a session takes with real players. Run the skirmish once before game night.
