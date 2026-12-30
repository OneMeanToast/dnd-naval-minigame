# Design decisions

- **One DM drives, the table decides.** There is no backend. Eight player seats share one screen: the game calls each player in initiative order. Letting players act from their own devices needs a server or connection service, which a static page doesn't have.
- **Rules are separate from pictures.** `src/game` is pure TypeScript. Every order, from players, the AI or the DM, goes through `applyCommand`, which rejects illegal orders without side effects.
- **Saves are a list of orders.** Loading replays them from the seed, so a save can't disagree with the rules. Changing the rules, maps or fleets can therefore break older saves. Don't update the game mid-battle.
- **Seas are generated, then checked.** At this size maps can't be drawn by hand. Each seed grows its own islands and is tested for a route to the Astrolabe.
- **Full sail keeps a big map moving.** Ships cross empty water quickly and slow down when an enemy is near, so distance costs few turns.
- **Everything visible is generated in code.** No model or texture files, so the whole game fits in one HTML file of about 2 MB.
- **The transport was the balance problem.** In simulation the first version of the battle was won every time. The transport is now weaker, and the crew's rolls are what tilt a hard fight back toward the players.
- **Graphics drop on weak machines.** A computer with no graphics acceleration automatically gets lower resolution with no shadows or glow. Adding `#high` to the address forces full quality.

## Provisional, for the DM to replace

Ship names, sea layouts and discovery text were invented for this game and are not campaign canon.

## Not included

Online multiplayer, a direct Foundry connection, a map editor on screen, and music.
