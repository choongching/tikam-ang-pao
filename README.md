# Tikam Ang Pao

![The RM1 goes into a packet, the three packets shuffle, a pick, and the RM1 rises out](docs/hero.gif)

A small Chinese New Year game that runs in the browser. Three red packets sit on a sunlit table. Watch the RM1 go into one of them, follow the shuffle, then pick the packet you think has it. You get one try.

Find it and the RM1 floats up to you and drops onto the packet. Pick wrong and out comes a scrap of notepad paper with a cheeky line in black marker, which scrunches itself up and gets tossed off the table. Then the right packet shows you where the RM1 really was.

Everything on screen is drawn in the browser: the packets, the gold goat print, the paper, the note and the light. There is no game engine and no image files for the packets, just three.js and canvas.

**[Play it here](https://choongching.github.io/tikam-ang-pao/)** (works on phones too)

**Contents:** [How to play](#how-to-play) · [The idea](#the-idea) · [A round, step by step](#a-round-step-by-step) · [The motion](#the-motion) · [The scribbles](#the-scribbles) · [The crumple](#the-crumple) · [The look](#the-look) · [The shadows](#the-shadows) · [Decisions along the way](#decisions-along-the-way) · [Performance](#performance) · [Run it yourself](#run-it-yourself)

## How to play

| | |
| --- | --- |
| ![The welcome screen with the title Tikam Ang Pao and a Start button](docs/welcome.png) | ![Three red packets waiting for your pick](docs/guess.png) |
| ![The RM1 lying on the packet it came from](docs/win.png) | ![The RM1 peeking out of the packet that had it](docs/reveal.png) |

1. Press **Start**. Three packets drop onto the table.
2. Watch the RM1 slide into one of them.
3. Follow the shuffle. It starts slow and gets faster.
4. Click or tap the packet with the RM1, or press **1**, **2** or **3**.
5. Press **Next round** or **Try again** (or **Enter**) to play again.

The number in the top right counts the RM1s you've found. Each win in a row makes the next shuffle a little longer and quicker.

## The idea

At Chinese New Year in Malaysia, ang pao (red packets) get handed around all day. *Tikam* is the Malay word for a stab, and for the lucky dip games where you pick one and hope. Put the two together with the oldest street game there is, the shell game, and you get this: one RM1, three packets, one guess.

A few rules shaped everything else:

- **One RM1, one try.** No bigger notes, no second chances. A miss should sting a little and make you laugh.
- **Real paper, not cartoon props.** The packets, the note and the scrap should look and move like things you could pick up off a table.
- **Nothing extra.** No sound, no confetti, no stamps, no menus. The packets and the note do all the talking.
- **A local voice.** The misses speak Manglish, the way an aunty or a cousin would tease you at a reunion dinner.

## A round, step by step

```mermaid
flowchart LR
  A[Start] --> B[Packets drop in]
  B --> C[RM1 goes into one packet]
  C --> D[Shuffle: slow, then faster]
  D --> E[Camera moves in]
  E --> F{Your pick}
  F -- right --> G[RM1 rises to you and drops onto the packet]
  F -- wrong --> H[Marker scrap comes out, crumples, gets tossed]
  H --> I[The right packet shows the RM1]
  G --> J[RM1 flies off screen]
  I --> J
  J --> C
```

The game is a short list of steps in [`src/game/game.js`](src/game/game.js): `intro`, `loadNote`, `shuffle`, `guess`, `choose`, then `again`. Each step is an `async` function built from small tweens, so a whole round reads top to bottom like a script.

## The motion

### Packets drop in

![Three packets dropping onto the table one after another](docs/drop-in.gif)

- The packets fall from above, one after another, 0.12 s apart.
- Each lands with a small bounce and settles a little crooked. No two rounds lay them out the same way, so they look placed by hand.

### The RM1 goes in

![A packet lifts, turns over, opens its flap, the RM1 slides in and the packet closes](docs/note-in.gif)

- The packet lifts, turns face down and opens its flap, the way you'd hold a real one to fill it.
- The RM1 comes down in line with the packet's mouth, then slides in flat over the flap.
- The flap tucks shut, the packet turns back over and sets down. You always see which packet has it.

### The shuffle

![The three packets trading places, slowly at first and then fast with motion blur](docs/shuffle.gif)

Each swap is two packets trading places, the way fingers move paper packets on a table:

- **One slides, one lifts over.** The packet going under slides along the table with its leading edge raised a hair. The other is lifted and tipped toward where it's going, then set down past it.
- **A little turn.** Both twist slightly as they move and land at a fresh, slightly crooked angle.
- **The side lift.** Now and then, between swaps, one packet lifts a long edge as if someone is peeking, then drops it. This only happens in the first 70% of the shuffle, never in the fast part at the end.
- **Faster and faster.** Every swap is quicker than the one before. A win streak adds more swaps and a faster finish.

![A chart of time per swap: the first round goes from 0.44 s to 0.15 s over 28 swaps, a long streak from 0.30 s to 0.125 s over 42 swaps](docs/shuffle-speed.svg)

- **Motion blur like a camera shutter.** Once a swap takes less than 0.16 s, each frame is drawn 7 times at moments spread across the frame and blended together (4 times on phones). Fast packets smear smoothly instead of jumping.
- **The camera.** It pulls back to show the whole table while the shuffle runs. It only moves back in after every packet has settled and a short pause has passed, so it never hides the last swap.

### A win

![The packet opens, the RM1 rises to the camera on a soft arc, floats, then drops onto the packet](docs/win.gif)

1. The packet lifts, turns over and opens.
2. The RM1 slides out and rises toward you on a low arc, turning to face you a beat after it starts to move. A warm flash fills the room.
3. It floats for a moment, drifting on the air.
4. It tips flat and drops onto the packet, falling fairly straight with one small drift to the side, then lands with a short skid.

### The RM1 bends like a banknote

The note isn't a rigid card. [`src/game/paper.js`](src/game/paper.js) watches how the note is being moved and bends it to match, using four small springs, one for each way a sheet can bend:

| Spring | What you see |
| --- | --- |
| bend | both ends lag behind, droop as it lifts, flick as it stops |
| s-bend | one end up and one end down as it turns |
| twist | the corners twisting against each other |
| cup | the long edges curling in as air presses on the face |

The springs are tuned stiff and quick, like polymer, not tissue. Air drag pushes on the face as it falls, and a faint ripple runs across it at speed. When it lands, the ends can lift but can't sink through the packet, and it settles fast.

### The RM1 flies off

![After a round, the RM1 lifts off the packet and sails up off the top of the screen](docs/fly-off.gif)

- When you press **Next round** or **Try again**, the RM1 lifts off and sails up off the top of the screen, turning a little as it goes.
- It never slides back into a packet. Seeing it go back in made the next round confusing, so every round starts clean: the note goes, the packets close and flip back, then a fresh round begins.

## The scribbles

![Twelve torn notepad scraps, each with a line in black marker](docs/scribbles.png)

A miss gives you a scrap torn off a notepad, with a line in black marker. There are 27 lines, mostly Manglish, and you get one you haven't seen yet while any are left. They're in [`src/game/contents.js`](src/game/contents.js).

Each scrap is painted fresh on a canvas:

- **Paper:** off-white with fine grain and faint blue rules.
- **Torn edge:** cut straight on three sides like a pad, ragged on top with a couple of bigger bites. The shape changes every time.
- **Marker:** [Permanent Marker](https://fonts.google.com/specimen/Permanent+Marker), dense black with a touch of bleed. The text shrinks to fit in at most 3 rows, sits slightly crooked, and each row is nudged a little sideways like real handwriting.
- **Back:** plain paper with the marker faintly showing through.

## The crumple

![A wrong pick: the scrap comes out, is held up to read, scrunches into a ball and is flicked away, then the right packet shows the RM1](docs/miss.gif)

![The scrap in five stages, from flat sheet to paper ball](docs/crumple-steps.png)

Real crumpling is mostly folding, so that's how the scrap does it:

1. **Two big folds** across the middle, each turning part of the sheet over the rest. The faces stay flat and the creases stay sharp.
2. **Two smaller folds** aimed at whatever sticks out furthest, so the wad gets rounder fold by fold.
3. **A squeeze** at the end pushes it into a lumpy ball, using a few random lumps so no two balls look alike.
4. **Crinkles** come up as it goes, from a texture of short, sharp creases at random angles.
5. **The toss:** a short pause, then it's flicked off the side of the screen on a little arc, spinning.

Then the right packet gives a cheeky bounce, opens, and the RM1 peeks out.

## The look

- **Packets:** a long packet, about 8.5 by 17.7 cm, with a bell-shaped flap. The faces bulge a little in the middle and the corners lift, like real folded paper. They sit slightly uneven, at rest and while shuffling.
- **Print:** the goat paper-cut design is stored as vector outlines and painted to canvas, so it stays sharp up close. The gold has its own shine, separate from the red paper's soft gloss.
- **Shadows:** see [The shadows](#the-shadows) below.
- **Light:** sun through a window, with soft window-frame shadows across the table.
- **Hover:** while you choose, the room dims a touch and a soft light falls on the packet under your pointer. After a couple of seconds with no pick, the three take turns giving a small hop, all alike, so it gives nothing away.
- **Type:** [DM Serif Display](https://fonts.google.com/specimen/DM+Serif+Display) for the title, the counter and the gold buttons.

## The shadows

![Before and after: three packets lifted, tipped and turning over. On the left the old shadows, on the right the new ones](docs/shadows-moving.jpg)

*Old shadows on the left, new on the right: packets lifted, tipped on one edge and turning over.*

Shadows are what make a paper packet look like it's sitting on a table instead of floating above it. The first version drew them as blurred rectangles stuck under each packet, with a thin dark line round the edge. It looked fine at rest, but a lifted packet threw almost no shadow, and the shapes never matched what the packet was doing. So the whole light setup was rebuilt around one rule: every shadow comes from the light.

- **One sun:** a single light through the window throws every shadow: the packets, the RM1 and the marker scraps. Because they all come from the same place, they always agree.
- **Sharp to soft:** a real window light isn't a single point, so a shadow is crisp where something touches the table and blurs the higher it goes. For every point, the shader finds what blocks the light, measures how far above the point it is, and blurs by that much (this is called contact-hardening, or PCSS).
- **Only in the sun:** the window casts bright shafts with shade in between. A sun shadow only shows inside a shaft, because in the shade there's no sun to block.
- **Room light:** the table is also lit by the whole room, not just the sun. Each packet blocks a little of that too, so it gets a soft shade underneath and a tight dark seam where the paper meets the table. This part is worked out from the packet's outline every frame, so it follows it as it lifts and tips.
- **Warm shade:** shade multiplies what's underneath, so the red table goes a deeper red instead of grey.
- **Fine detail:** the shadow map is 4096 pixels square on computers (2048 on phones), so even a packet lying flat throws a thin, clean edge.

![Before and after close-up of a packet resting on the table](docs/shadows-resting.jpg)

*At rest: the old hard outline on the left, the new soft shade and crisp edge on the right.*

Two bugs turned up along the way:

- **A packet shading itself:** when the shader looked around a tipped packet for things blocking the light, it counted the packet's own tilted surface. It now compares against the surface's own slope and only counts things clearly above it.
- **A cut-off corner:** when a packet tipped as it started to lift in the shuffle, one corner dipped below the table and looked cut off, sitting in dark shade. A tipped packet now always rides up just enough to keep its low corner above the table.

## Decisions along the way

The game was built in many short rounds of playing it and changing what felt off. Some of what got tried and taken out:

- **Unlimited tries with a joke for each miss.** Fun once, but it took the tension away. Back to one try.
- **Rapid shakes and shivers in the shuffle.** They looked busy, not clever. Only the side lift stayed.
- **A very fast, jumpy finish.** The last swaps were slowed down and the side lifts kept out of them, so the end is quick but still followable.
- **The RM1 sliding back into its packet after a round.** Confusing, since it looked like the next round had already started. It flies off screen now.
- **A light, floaty note.** It moved like tissue paper. The springs were made stiffer and the drop faster and heavier.
- **Confetti, a stamp, a mandarin orange and other props.** All out. The note rising to you is the whole celebration.
- **The camera moving in while the packets were still moving.** It now waits for the shuffle to fully end.
- **Painted shadows.** Blurred shapes under each packet looked flat and didn't follow the packets. Every shadow now comes from the light.
- **Body text on the welcome screen.** Out. The title and a Start button are enough.
- **The name.** It started as "Find the RM1", then "Where's the money?", and ended up as Tikam Ang Pao.

## Performance

- **No stalls:** every shader the game needs is built while the welcome screen is up, through the same render path the game uses, so nothing pauses mid-round to prepare.
- **Ahead of time:** the next miss's scrap and its crumpled ball are made in an idle moment, before they're needed.
- **No leaks:** everything a round creates is freed, so memory stays flat however long you play.
- **Phones and slower computers:** fewer motion blur steps when frames take longer than about 24 ms, and a lighter shadow map with fewer samples on phones.

## Run it yourself

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/choongching/tikam-ang-pao.git
cd tikam-ang-pao
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173).

### Build one file

```bash
npm run build
```

This writes `dist/tikam-ang-pao.html`, the whole game in a single file that you can open directly or host anywhere. `dist/` also holds a normal build (`index.html` and `assets/`) for any static host, such as GitHub Pages.

### Slow motion

Add `?ts=0.25` to the address to play at a quarter speed. It's handy for looking at the motion frame by frame.

## How the code is laid out

```
index.html             the page, welcome screen, buttons and their styles
src/
  engine/
    stage.js           three.js renderer, camera, lights, physics bodies, motion blur
    paint.js           canvas painting helpers, easing, small maths
  packet/
    art.js             paints the packet's front, back, flap and inside
    design.js          the goat design as vector outlines, and the flap shape
    body.js            the packet's 3D faces, rolled edges and paper material
    flap.js            the bending flap
    backdrop.js        the red paper table and the window light
    note-art.js        paints the RM1
    rm1-images.js      the RM1 pictures (embedded)
  game/
    game.js            the game: rounds, shuffle, picking, win and miss, timing
    gpacket.js         a packet for the game (body, flap, shadows)
    contents.js        the RM1 and the marker scraps, the crumple, the lines
    paper.js           the spring model that bends the loose note
    shadows.js         the layered packet shadows
    fx.js              the warm flash on a win
    marker-font.js     the marker font (embedded)
docs/                  the pictures and clips in this README
```

## Built with

- [three.js](https://threejs.org) for 3D rendering
- [Vite](https://vite.dev) for the dev server and build
- [DM Serif Display](https://fonts.google.com/specimen/DM+Serif+Display) for the title and buttons
- [Permanent Marker](https://fonts.google.com/specimen/Permanent+Marker) for the marker lines

## Credits and licenses

- **Code:** MIT, see [LICENSE](LICENSE).
- **DM Serif Display:** SIL Open Font License 1.1, see [licenses/DM-Serif-Display-OFL.txt](licenses/DM-Serif-Display-OFL.txt).
- **Permanent Marker** (by Font Diner): Apache License 2.0, see [licenses/Permanent-Marker-Apache-2.0.txt](licenses/Permanent-Marker-Apache-2.0.txt).
- **The RM1:** pictures of a dummy prop note. It isn't money.
- **The goat packet design (RP0005):** shared by its designer as an open-source design.

Gong xi fa cai, and good luck with the tikam.
