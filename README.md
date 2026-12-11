# <img src="logo/logo.svg" width="32" height="32" alt="" align="top"> Touch Grass

[![underhood: no magic](https://underhood-badge.netlify.app/badges/code-only.svg)](https://underhood-badge.netlify.app)

<a href="media/demo.mp4"><img src="media/demo.webp" width="49%" alt="Demo: the title view of a green hill under a blue sky; walking backward as a trail forms in the grass, running a hand through it, rolling, and flying up over the trail; the same meadow at golden hour, then at night lying back under the stars; then colorify mode, where the valley is gray under overcast and touch brings the color back"></a> <a href="media/snow.mp4"><img src="media/snow.webp" width="49%" alt="Snow demo: the menu with snow picked; backing downhill through falling snow as footprints form; lying down to sweep a snow angel, then standing up and turning round to look at it; pushing a snowball downhill as it grows; clicking up a snowball and setting it on a stack on a hilltop; throwing snowballs that knock the stack apart; flying up over the hill"></a>

A first-person meadow of rolling green hills under a blue sky. Every step and every touch presses the grass flat, like an angel in snow, and the grass slowly stands back up behind you. Tread the same way often enough and the grass wears down to a real dirt path, which takes far longer to grow back. Fly up and look down to see what you left.

The title screen is the meadow itself, framed from a still camera on a broad green hill under a deep blue sky.

## Two ways to play

- **cosy**: the meadow as it is. Nothing to do but be there.
- **colorify**: the valley has gone gray under a heavy overcast. Touching it from the ground brings the color back: steps, your hand, rolling, and above all grass angels, which bloom a wide circle. Color bleeds a few meters outward from wherever you have been. As the valley comes back the clouds thin and part, and when it is all green the sky is clear. Progress is saved in the browser, and the card says in words how far along you are. Touching from the air does not count.

## Grass or snow

**Ground** on the card switches the meadow between grass and snow. Both keep the same walking, flying, rolling, light and trace settings; what you leave behind, and what you can do with it, differs.

| | grass | snow |
|---|---|---|
| a step | presses the blades flat around you | leaves a footprint, left and right in turn |
| a well-trodden way | wears down to a dirt path | packs into a grey path |
| hold click | runs your hand through the grass where you look | presses the snow where you look |
| lying down (**E**) | leaves the shape of you; lie still and a grass angel sweeps by itself | leaves the shape of you; **F** or a click sweeps a snow angel |
| **F** on foot | — | packs a snowball just ahead of you, or picks up the small ball you look at, or sets down the one you carry |
| building | — | pick up a ball no more than about 90 cm across (a click or **F**) and set it down on the snow, on another ball, or in the gap between two. No grid: a row of big balls with small ones in the gaps makes a wall, and you can't walk through what you build |
| rolling a ball | — | walk into one to push it, or set it on a slope and it rolls off downhill; it grows with every meter it rolls and presses a track behind it |
| throwing | — | **right-click** throws a snowball packed in your hand, and a click throws the ball you carry; hold either to throw harder. A hit chips snow off a ball and knocks a loose one rolling; a hard one knocks a ball out of a stack or a wall, even from the bottom, and what it held up comes down |
| what you leave | the grass stands back up; a dirt path takes far longer | the footprints fill in; built snowballs melt on the same clock as a worn path |
| puffs | pollen, where you touch it by day | powder, where a snowball bursts |
| sky | blue, with clouds | snow falls through the day in long, slow spells, under a soft white sky |
| night | fireflies | clear and still |
| the counter | blades touched | flakes pressed |

## Go touch real grass

The meadow would rather you left. On the card:

- **Remind me** is a dial: drag it round, scroll over it, or use the arrow keys to pick anywhere from off to two hours. When the time is up a soft chime plays, a notification says "time to go touch grass!" (the browser asks once for leave to show it), and the timer starts over. The countdown shows in the tab title and, while you play, in the corner. It keeps time by the clock, so it runs behind the menu, after Esc lets go of the mouse, and in a background tab, though a browser may let a hidden tab's timer run up to a minute late.
- **Nag me** sets how often lines drift up while you are in the meadow: off, gently (every few minutes, never pushy), or relentlessly (more often and more pointed the longer you stay, quoting your own blade count and minutes back at you).

## Install

Needs Node 22 and Yarn 4 (`corepack enable` provides it).

```bash
$ yarn install
```

## Use

```bash
$ yarn start
```

Then open http://localhost:5391 (`PORT=8080 yarn start` for another port). The page is rebuilt when a source file changes; refresh to see it.

`yarn build` writes just the page, `dist/index.html`, which opens in a browser without a server. It loads three.js and its fonts from the web, so it needs an internet connection. `yarn lint` type-checks.

## Controls

| Key | Does |
|---|---|
| WASD, Space | walk, jump |
| double-tap W | sprint |
| Shift | sneak (on foot), sink (flying) |
| double-tap Space | fly, as in Minecraft's creative mode: Space rises, Shift sinks, touching the ground lands, double-tap again to drop |
| hold click | run your hand through the grass where you look, from any height; in snow, a click on a small snowball picks it up |
| F | in snow: on foot, pack a snowball, pick up the small ball you look at, or set down the one you carry; lying down, make a snow angel (a click does it too) |
| right-click | in snow: throw a snowball; hold to throw harder. A click throws the ball you carry, and holding it throws harder too |
| E | lie down; lie still to sweep a grass angel, A/D to roll over and over, W/S to shuffle along; at night, lying back brings out the constellation figures; E again stands you up |
| Esc | let go of the mouse to do something else; the meadow and your reminder keep going, and a click steps you back in |
| Tab | open the menu: cosy or colorify, grass or snow, the light (clear day, golden hour, or night with a moon, stars and fireflies), how long traces last, and reminders |

On a phone or tablet, fingers stand in for the keys and mouse: touch the grass anywhere and drag to run your hand through it. Two sticks wait faintly in the bottom corners: **walk** on the left (push it all the way forward to sprint, or left and right to roll while lying), and **look** on the right, which keeps turning the view for as long as you hold it over. The buttons ring the look stick: **jump** is Space (double-tap to fly, hold to rise), **down** is Shift, and **lie** is E. In snow two more join them: the snow button is F, named for what it will do (**snowball**, **pick up**, **set down**, or **angel** while lying, when a tap on the snow does it too), and **throw** throws harder the longer it is held. **menu** opens the menu.

## System

- `src/world/trail.ts`: the trail map, a texture over the meadow that remembers how flat the grass is, which way it was pushed, and how worn the ground is by feet. It fades every frame and new touches are drawn into it on the gpu. Wear fades fifteen times slower than pressing, and about five passes over a spot wear it to dirt.
- `src/world/grass.ts`: instanced blades in two layers, a dense one near you and a sparse one out to the haze. Each layer is a square that follows the camera and wraps, so blades keep their place in the world.
- `src/world/bloom.ts`: colorify's life map: where the color is back. It never fades, spreads a little, and is saved and measured by reading it back.
- `src/world/terrain.ts`: the ground height as one formula, shared by the page and the shaders.
- `src/world/light.ts`: the two palettes (clear day, golden hour) and the light, fog and trail glsl the materials share.
- `src/world/stars.ts`: the night sky, constellations and the sidereal clock for Sonoma.
- `src/world/ground.ts`: the ground under the grass, and in snow the snow itself, where the trail map's pressing is shaded as depth.
- `src/world/snowballs.ts`: snowballs that roll downhill, grow with the distance they roll, stack where they settle, and melt.
- `src/world/snowfall.ts`: falling snow in a box that follows the camera.
- `src/world/sky.ts`, `pollen.ts`, `fireflies.ts`: the rest of the scene.
- `src/nudge.ts`, `src/dial.ts`: the reminder timer, its chime and dial, and the nag lines.
- `src/player.ts`: walking, Minecraft-style flying, the hand brush, rolling, the angel, and in snow the footprints and packing a snowball.
- `src/thumbs.ts`: the touch screen's walk and look sticks, its buttons, and touching the grass with a finger.
- `src/page/`: the html template and stylesheet the build fills in.

## References

Everything here is written from scratch; nothing from these is copied or bundled.

- **Look:** [*Bliss*](https://en.wikipedia.org/wiki/Bliss_(image)), the Windows XP wallpaper, photographed by Charles O'Rear in Sonoma County, California (Microsoft owns the image). The meadow, light and clouds are rebuilt to evoke it; the photo itself is not used. Its coordinates there, 38°15′N 122°25′W, place the night sky: the stars shown are the ones over that hill right now.
- **Idea:** [Touch Some Grass](https://touchsomegrass-ivory.vercel.app/), a 2D meadow toy where you sweep a hand through golden grass.
- **Grass:** [Fluffy Grass](https://fluffygrass.vercel.app/) by thebenezer ([source](https://github.com/thebenezer/FluffyGrass)), for the look of instanced three.js grass lit with soft, sky-bent normals.
- **Controls:** Minecraft's creative-mode movement: double-tap Space to fly, Space and Shift to rise and sink, double-tap W to sprint, Shift to sneak. See the Minecraft Wiki on [controls](https://minecraft.wiki/w/Controls) and [flying](https://minecraft.wiki/w/Flying).
- **Stars:** the [Yale Bright Star Catalogue](https://en.wikipedia.org/wiki/Bright_Star_Catalogue), 5th edition (Hoffleit & Warren, 1991; CDS catalog V/50), read from [this JSON copy](https://github.com/brettonw/YaleBrightStarCatalog). The 94 named stars, from fifteen or so constellations, use J2000 positions and naked-eye magnitudes checked against it: all within 0.01°. The faint stars between them are random filler, and the constellation figures are the familiar Western stick figures, drawn by hand.
- **Sidereal time:** the U.S. Naval Observatory's formula for [Greenwich mean sidereal time](https://aa.usno.navy.mil/faq/GAST), shifted to Sonoma's longitude, so the sky turns at its real rate from your clock.

## License

[MIT](LICENSE)
