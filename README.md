# Kebun Embun — Best Gardening Game entry

A 2D gardening game (vanilla Canvas 2D, no libraries, no network): plant, water and
harvest across 24 garden beds over 40 days and 4 seasons. Three crops with different
harvest schedules (Wortel 3 days, Labu 5, Tomat 7), soil moisture that carries across
days, a water tank to refill at the well, seed and harvest inventories, and a season
calendar — crops grow twice as fast in their favorite season and slowly in winter.
Reach a score of 300 before the end of Autumn to win.

Play: click a bed to plant (selected seed), water, or harvest; keys 1/2/3 pick seeds,
B buys a seed, N sleeps to the next day, R refills the water can, WASD/arrows move
the gardener. Mouse + keyboard.

`main.ts` (Node 22, stdlib only) copies `game/` and `screenshots/` to `/output` and
writes `/output/dossier.json` via the vendored make.fun library.
