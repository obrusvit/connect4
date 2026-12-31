# Connect four in 3D

Connect Four on a 4×4×4 board with gravity (also sold as Score Four or Sogo).
Open `index.html` in a browser. There is nothing to install or build.

![Yellow wins with a diagonal of four on level 2](docs/connect4.jpg)

- `engine.js`: rules and the computer player (alpha-beta search), no dependencies
- `game.js`: 3D view, input and turns
- `vendor/`: Three.js r128 and its orbit controls (MIT)

```sh
node --test test/                # rules, tactics, and a check against exhaustive search (~40 s)
node tools/selfplay.js 200 400   # 200 games per opening, 400 ms per move
```

## Is the game solved?

Without gravity (Qubic) the first player wins. With gravity we found no proof;
[a 2020 TU Munich project](https://tum-csc.github.io/c43d) describes it as unsolved.

Self-play, 200 games per opening at 400 ms per move:

| Opening | First player wins | Second player wins | Draws |
|---------|------------------:|-------------------:|------:|
| Corner  | 106 | 92  | 2 |
| Edge    | 92  | 108 | 0 |
| Centre  | 78  | 122 | 0 |

More thinking time did not help the first player (wins, all openings pooled):

| Time per move | Games | First | Second | Draws | First player's share |
|---------------|------:|------:|-------:|------:|---------------------:|
| 0.1 s         | 600   | 300   | 295    | 5     | 50% ± 4 |
| 0.4 s         | 600   | 276   | 322    | 2     | 46% ± 4 |
| 2 s           | 420   | 193   | 225    | 2     | 46% ± 5 |

Game logs for the 0.1 s and 2 s runs are in `data/`.

This is evidence about this engine at these speeds, not a proof.
