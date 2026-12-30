# Validation

## Checked

- Typecheck and lint pass; 34 of 34 rules tests pass; the static site and single-file build both succeed.
- Played in Chromium at 1280x720, 1366x768 and 1920x1080 with no console errors: setup, council, deployment, a full skirmish through to its result, sailing by clicking a hex, firing, an Aether Lance, an enemy turn, a discovery, a raid from launch to result, saving, reopening a save file, undo, the DM console and the outcome screen.
- The single file runs straight from disk. The layout fits a 390px phone, though a laptop is the intended screen.

## Simulated battles

20 per row, standard difficulty, the computer playing both sides. "Fleet" uses no crew rolls or discoveries; "party" uses both.

| Battle | Table | Decisive | Partial | Withdrawal | Defeat | Average rounds |
|---|---|---:|---:|---:|---:|---:|
| Skirmish | Fleet | 16 | 2 | 0 | 2 | 7.4 |
| Skirmish | Party | 17 | 2 | 1 | 0 | 4.4 |
| Assault | Fleet | 10 | 3 | 0 | 7 | 10.75 |
| Assault | Party | 15 | 5 | 0 | 0 | 9.2 |

These show the battle can be lost and that crew rolls matter. They don't predict how six people will do.

## Not checked

- Frame rate on a real graphics card. Testing used a software renderer.
- Safari and Firefox.
- Sound, by ear.
- How long a session takes with real players. Run the skirmish once before game night.
