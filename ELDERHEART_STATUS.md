# Elderheart Village: status

Branch `elderheart-village` (from `main` at 09465a3). Spec: `instructions.txt` revision 3, **overridden by the user's later decision**: the town is the approved picture, literally, and does not need to be bigger than it. Nothing is merged to `main` or pushed.

## How the town works now (build 20261203.1)
* **The picture is the town.** `assets/town/elderheart.webp` (1672 x 941, the user's picture with real corners) is the backdrop; the real game HUD draws over it as everywhere else.
* **The painter** (F2 in town): walkable floor, obstacles and railings the hero walks behind, brush size down to 1 px, zoom up to 40x. Saved to `assets/town/town_layout.json` (the user's own painting; the tests do not depend on it except that it loads).
* **Painted interiors:** Blacksmith, General Goods, Apothecary, Pub and Magic Shop use the user's pictures (`assets/town/interiors/`), drawn at half size; F2 inside paints that room (saved to `<shop>_layout.json`). Their starting floor outlines are rough and meant to be repainted.
* **Living town** (`town_life.js`): live campfire, flowing waterfalls, puffing chimney smoke, hopping frogs, blinking eyes in the trees, more fireflies.
* **Built interiors** (`town_interiors.js`, Inn, Restaurant, Casino): F at a door walks in; the doorway at the bottom of the room walks out to the same door. Eight hand-built rooms in the picture's style, animated light and fire, furniture the hero walks around and behind, the keeper behind the counter.
* **What the hero can stand on** is traced over the picture in `town.js` (`DECKS`, `FLIGHTS`, `BLOCKS`, picture pixels = world pixels) and rasterised into a 4 px walk mask. Hero collision tests the body circle against the mask, so a rope bridge about 22 px wide is walkable and a railing is a wall.
* **Routes** (verified by `tests/town-layout.test.mjs`, both directions, with a real hero circle): Pub (door on the plaza, no stair on its left) | Apothecary (stair + ramp down the pub's right side) | Magic Shop (exactly one stair, from the middle of its deck) | Casino (right-hand stair to the Magic Shop deck; rope bridge to the Elderheart) | General Goods (stair to the plaza) | Blacksmith (shares General Goods' deck) | Inn (stair down to that deck; rope bridge to the Elderheart) | Restaurant (deck, bridge over the water, landing, plaza) | Elderheart (stairs round the trunk, a branch path, the lookout; no door, no house).
* **Floors:** 0 plaza, 1 lower decks, 2 upper canopy, 3 summit (`town-ground/lower/upper/summit`, plus reserved `root-cellar`). Saves keep floor id + position; old Hollowpine saves land on the plaza.
* **Kept canon:** Sister Alder + Egg Quest (nest now at `Town.nestPos`), the Gate Guard and the drawbridge (the south lane is shut until the guard lowers it, then walking off the bottom starts the Giant Forest), the waypoint rune stone (`map.waypoint`), the shop services (smith, apothecary potions, general goods mystery item, inn rest).
* **Living picture:** breathing lamp glows (additive) and fireflies. `CC.Town.debug = true` tints the walkable mask (blue plaza, green lower, amber upper, pink summit).

## What was dropped on purpose
The first greybox (tile-drawn placeholder art, the two residential trees, the four-level deck engine) was replaced because the user wants the town to look exactly like the approved image at its size.

## Not done (honest list)
* Interiors have no stock yet for the Magic Shop, the Casino arcade or the Pub (they talk); the Inn's staircase is decoration (no upstairs rooms).
* Sprites are still placeholder humans (no atlases, no pets). No residents' routines, minor townsfolk, Ilya, Sable.
* Railings in front of the hero come from the user's painting in the painter; anything not painted is still drawn under the hero.
* The path from the Elderheart's upper walkway to the lookout and to the rope bridges is a short invisible branch path (the picture does not show that link).
* No quests A/B/C, hidden root cellar interior, arcade, summit panorama animation, ambient audio, multiplayer floor sync, performance baseline.

## Where the old work is
The earlier "Living Tree Village" WIP is untouched on branch `wip/living-tree-village-old` (commit 0557b5a).
