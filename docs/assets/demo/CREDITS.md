# Demo credits

## Lens Study

Frame Lens's [current demo](../demo.mp4) is an original silent 3D animation of a fictional cinema lens.
The [renderer and shaders](../../../scripts/film/) build the barrel, scales, iris and reflections.
The engraved letters use local copies of Bahnschrift and Arial Bold. No font files are bundled.
The smaller MP4, WebM, GIF, poster and [timeline thumbnails](../frames/) derive from the same film.

Frame Lens 2.4.0 measured the 1600 × 900 MP4 at 24 fps. The player reads the cut positions, frame times
and colour swatches from [reading.json](../reading.json).
[Reproduce the measurements](../../../scripts/film/README.md#check-the-edit-against-the-rendered-mp4).

## Site examples

The repository's MIT licence excludes the third-party media listed below. No endorsement is implied.
Paths here are relative to `docs/assets/examples/`. Each video preview includes a resized still as its poster.

- [Blender 4.2 LTS - Showcase Reel](https://video.blender.org/w/uYK7X52m2Y7RyahL4wjKaM) by Blender and
  [the credited artists](https://commons.wikimedia.org/wiki/File:Blender_4.2_LTS_-_Showcase_Reel.webm#Summary),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). `blender.mp4` uses frames 313–413 at 24 fps,
  cropped and resized without sound. The sound graph uses the amplitude of the original soundtrack.
  `drive-*.webp` are stills. `promo.mp4` combines these stills with original typography and motion.
  `animation.mp4` is a cropped, silent excerpt from 70 to 74 seconds.
- [Wikipedia 25 Anthem, 15-second cut](https://commons.wikimedia.org/wiki/File:Kin_Wikipedia_25_Anthem_15%22_16x9.webm)
  by the Wikimedia Foundation ([full credits](https://commons.wikimedia.org/wiki/File:Kin_Wikipedia_25_Anthem_15%22_16x9.webm#Attributions)).
  `wiki-*.webp` are resized stills, `contact-sheet.webp` combines selected frames and `ads.mp4` is a silent
  crop from 3.25 to 11.25 seconds. These adaptations and the ad poster are licensed under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- [Rebel Horeca in de Sleutelstad-studio voor nieuwjaarswens](https://commons.wikimedia.org/wiki/File:Rebel_Horeca_in_de_Sleutelstad-studio_voor_nieuwjaarswens.webm)
  by Sleutelstad, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). `podcasts.mp4` crops and resizes
  the studio conversation from 101.5 to 109.5 seconds, with short audio fades.
- [Solar eruption, 7 June 2011](https://svs.gsfc.nasa.gov/14126/), NASA’s Goddard Space Flight Center,
  Solar Dynamics Observatory. `youtube.mp4` is a cropped and resized silent excerpt from 4 to 11.5 seconds.
- `motion.mp4`, `guide.mp4` and `sound.mp4` are original animations for Frame Lens. The guide demonstrates
  a curve editor. The instrument and visual pulses in the sound example were synthesised together.

## Client icons

The compatibility list uses [Lobe Icons 1.107.0](https://github.com/lobehub/lobe-icons) under the
[MIT licence](../clients.LICENSE.txt), the white [VS Code icon](https://code.visualstudio.com/brand)
and the [Zed mark](https://zed.dev/brand) from [Simple Icons](https://github.com/simple-icons/simple-icons/tree/16.41.0)
under CC0. Each name and trademark belongs to its owner. The list identifies clients that can start a local
MCP server over stdio. It does not imply a partnership or a certification of every client version.

## Earlier HyperFrames demo

The [archived film](https://github.com/Makkov-design/framelens/blob/v2.4.0/docs/assets/demo.mp4) and its
[production files](../../../scripts/demo/) use the following picture and sound sources.

### Picture

- Frames of the **Big Buck Bunny** trailer, (c) copyright Blender Foundation, www.bigbuckbunny.org,
  licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The cut times and colours come from
  [the trailer reading](https://github.com/Makkov-design/framelens/blob/v2.4.0/docs/assets/bbb/reading.js).
  The easing and code examples come from [tracking the animated square](../../../scripts/demo/CHECK.md).
- Fonts: Panchang and General Sans by the Indian Type Foundry (Fontshare, ITF Free Font License);
  JetBrains Mono (SIL Open Font License 1.1).

### Sound recordings from Openverse

- Music: "Plathe (Beatless Ambient Mix)" by POA, licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
  Source: https://www.jamendo.com/track/596719
- "Pen Click" by andersmmg, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Source: https://freesound.org/people/andersmmg/sounds/518969
- "Woodblock.wav" by kwahmah_02, licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
  Source: https://freesound.org/people/kwahmah_02/sounds/268822
- "Clock ticking" by olver, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
  Source: https://freesound.org/people/olver/sounds/130388
- "MECH-KEYBOARD-01.wav" by newagesoup, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
  Source: https://freesound.org/people/newagesoup/sounds/348239

Single ticks, clicks and key taps were cut from these recordings and their levels adjusted
(`scripts/demo/assets/sfx/tick-*.mp3`, `click-*.mp3`, `key-*.mp3`).
