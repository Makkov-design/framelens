# Frame Lens cine prime

This eight-second reference film uses an original 3D model of a fictional 50 mm lens.
The renderer revolves a barrel profile around its optical axis, cuts two sets of grip teeth,
and rotates each scale with its ring. The fragment shader draws the nine-blade iris and
reflections from six curved surfaces. The optics and engraved scales are illustrative.

## Render a local copy

Use a Python virtual environment with OpenGL 3.3 support and FFmpeg with libx264 on PATH.
Run these commands from this directory. The reference render used Python 3.14 and FFmpeg 9.

```sh
python -m pip install moderngl==5.13.0 glcontext==3.2.0 numpy==2.5.5 Pillow==12.2.0
python lens.py prime.mp4
```

The engravings use locally installed Bahnschrift and Arial Bold.
If Pillow cannot locate those fonts, supply TrueType files with
`--regular path/to/regular.ttf --bold path/to/bold.ttf`. No font files are bundled.
The renderer leaves existing output files intact. Different fonts, GPU drivers and encoders
can change individual pixels or the encoded bytes.

## Timing

| Start | First frame | Shot |
| --- | ---: | --- |
| 0 s | 0 | Three-quarter view with a 37° to 53° camera orbit |
| 2 s | 48 | Front close-up as the iris opens |
| 4 s | 96 | The focus ring turns −46° and the aperture ring turns +52° |
| 6 s | 144 | Pull back into the opening pose |

Each shot contains 48 frames at 24 fps. For local frame index `i` from 0 through 47,
`u = i / 48` and `t = u²(3 − 2u)`. The pose at the end of the last shot coincides
with frame 0, so the loop omits that duplicate endpoint.

The renderer downsamples 3200 × 1800 to 1600 × 900. The silent H.264 file has 192 frames
and a keyframe every 12 frames. Only the three shot boundaries are edits.

## Check the edit against the rendered MP4

From the repository root, use Node 24, FFmpeg and ffprobe on PATH and the committed server bundle.
If the repository dependencies are missing, install them with `npm ci --ignore-scripts`.

```sh
node scripts/film/measure.mjs docs/assets/demo.mp4
```

To analyse your own render, pass its MP4 path in place of `docs/assets/demo.mp4`.
The script runs the local `style` tool over MCP with automatic downloads disabled.
It saves the working files and a fresh `reading.json` in `.framelens/lens-study/`.
The site keeps its [published reading](../../docs/assets/reading.json) separately.

The edit list above gives the expected cuts independently of the analysis.
Frame Lens 2.4.0 found all three at frames 48, 96 and 144 in the reference MP4.
The shot boundaries and shot palettes come from `motion-spec.json`. For the player,
FFmpeg also reads each frame's timestamp and downsamples the picture to 64 × 36.
The script groups those pixels in OKLab and keeps four swatches per frame.


## Reproduce the site examples

Lens Study powers the hero only. The scroll sequence and contact sheet have separate sources and clocks.
See [media credits and licences](../../docs/assets/demo/CREDITS.md#site-examples).

- **Blender.** The site excerpt starts at source frame 313 and ends just before 414. It runs at 24 fps.
  For this rapid, low-contrast edit the default `style` pass returned one shot. Run `boundaries` on
  `docs/assets/examples/blender.mp4` at `rate: 24` and `threshold: 0.18`. Its three change candidates
  fall at 0.917, 1.708 and 3.000 seconds. Check the adjacent frames at each candidate before calling
  them cuts. These checked boundaries at frames 22, 41 and 72 give lengths of 22, 19, 31 and 29 frames.
  `shots.csv` uses exclusive ends rounded to milliseconds. Scroll past the cut between frames 40 and 41,
  then inspect the four colours of frame 40 and a still from each shot. For the last step, extract the
  same interval from the source audio as 12 kHz mono PCM. The waveform shows 104 equal windows,
  scaled by the square root of each window’s RMS relative to the peak RMS. The three markers are cuts. The colours come from `framePalettes[40]`
  in the output of `node scripts/film/measure.mjs docs/assets/examples/blender.mp4`.
- **Wikipedia 25.** The 15-second film has 360 frames at 24 fps. The sheet samples frames
  12, 51, 86, 106, 131, 164, 170, 192, 217, 235, 269 and 341. On the original WebM, `style` locates
  the first hard cut at frame 170 (7.083 seconds). The `audio` pass returns the spectrogram and an
  onset at 7.100 seconds. Both times are relative to the original film.

Frame numbers start at zero. All three media passes used Frame Lens 2.4.1.
