"""Render the Frame Lens cine prime with OpenGL and pipe RGB frames to ffmpeg."""

import argparse
import math
import subprocess
from itertools import pairwise
from math import pi
from pathlib import Path

import moderngl as gl
import numpy as np
from PIL import Image, ImageDraw, ImageFont

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path, help="New output MP4 (existing files are preserved)")
parser.add_argument("--regular", default="bahnschrift.ttf")
parser.add_argument("--bold", default="arialbd.ttf")
args = parser.parse_args()
root = Path(__file__).resolve().parent
if args.output.exists():
    parser.error(f"{args.output} already exists")

ctx = gl.create_standalone_context(require=330)
print(ctx.info["GL_RENDERER"], flush=True)
prog = ctx.program(
    vertex_shader=(root / "vs.glsl").read_text(encoding="utf-8"),
    fragment_shader=(root / "fs.glsl").read_text(encoding="utf-8"),
)
# Five engraved bands, each unwrapped over one revolution.
W = 6144
H = 360
img = Image.new("L", (W, H * 5))
d = ImageDraw.Draw(img)


def label(layer, deg, y, txt, size, bold=False, rot=False):
    font = ImageFont.truetype(args.bold if bold else args.regular, size)
    pos = (int(W * (0.5 + (-deg if layer == 0 else deg) / 360)), int(layer * H + H * y))
    if rot:
        a = Image.new("L", (int(5 * size), int(1.5 * size)))
        ImageDraw.Draw(a).text((a.width // 2, a.height // 2), txt, font=font, fill=255, anchor="mm")
        a = a.transpose(Image.Transpose.ROTATE_270)
        img.paste(a, (pos[0] - a.width // 2, pos[1] - a.height // 2), a)
    elif layer == 0:
        a = Image.new("L", (1600, 88))
        ImageDraw.Draw(a).text((800, 44), txt, font=font, fill=255, anchor="mm")
        a = a.resize((1600, 282)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        img.paste(a, (pos[0] - 800, pos[1] - 141), a)
    else:
        d.text(pos, txt, font=font, fill=255, anchor="mm")


def tick(layer, deg, y, length, w=3):
    x = round(W * (0.5 + deg / 360))
    d.line((x, (layer + y) * H, x, (layer + y + length) * H), 255, width=w)


for a, txt in [
    (90, "F R A M E   L E N S"),
    (46, "C I N E   P R I M E"),
    (2, "5 0   m m"),
    (-35, "T 1 . 4"),
    (-90, "Ø  9 5   m m"),
    (-144, "N °   0 0 2 4 0 0"),
    (142, "F U L L   F R A M E"),
]:
    label(0, a, 0.5, txt, 55)
for i in range(-88, 89):
    tick(1, 2 * i, 0.07, 0.29 if i % 5 == 0 else 0.19 if i % 2 == 0 else 0.095, 5 if i % 5 == 0 else 3)
for i, t in enumerate(
    [
        "0.45",
        "0.5",
        "0.55",
        "0.6",
        "0.65",
        "0.7",
        "0.8",
        "0.9",
        "1",
        "1.2",
        "1.5",
        "2",
        "3",
        "5",
        "10",
        "20",
        "∞",
    ]
):
    label(1, 10 * (i - 7), 0.55, t, 61)
for i in range(-30, 31):
    tick(3, 5 * i, 0.69, 0.26 if i % 3 == 0 else 0.14, 5)
for i, t in enumerate(["1.4", "2", "2.8", "4", "5.6", "8", "11", "16", "22"]):
    label(3, (i - 3) * 15, 0.41, t, 85, True)
for i in (-115, 0, 115):
    tick(2, i, 0.02, 0.37, 11)
    label(2, i, 0.63, "50", 157, True, True)
    tick(2, i, 0.87, 0.115, 7)
label(4, 0, 0.49, "F R A M E   L E N S    /    5 0   m m    T 1 . 4", 58)
for j in (1, 2, 3, 4):
    img.paste(img.crop((0, j * H, W, (j + 1) * H)).transpose(Image.Transpose.FLIP_LEFT_RIGHT), (0, j * H))
tex = ctx.texture(img.size, 1, img.tobytes())
tex.build_mipmaps()
tex.anisotropy = 8
tex.use(0)
# Lathe the housing from its section. +z faces the subject.
rings = []


# Material IDs: graphite 0, polished steel 1, grip 2, enamel 3, optics 4, baffle 5.
def ring(r, z, m=0, k=0, row=-1, v=0):
    rings.append((r, z, m, k, row, v))


ring(0.001, 0.81)
ring(0.738, 0.81, 4)
for i in range(8):
    r = 0.738 + i * 0.012
    if i:
        ring(r, 0.81 + i * 0.019, 5)
    ring(r + 0.009, 0.81 + i * 0.019, 5)
    ring(r + 0.009, 0.821 + i * 0.019, 2)
ring(0.838, 0.97, 2)
ring(0.85, 0.984, 0)
ring(0.953, 0.984, 0, 0, 0, 1)
ring(0.958, 0.982, 5)
ring(0.959, 0.99, 5)
ring(0.965, 1, 1)
ring(0.996, 1, 0)
ring(1.008, 0.991, 1)
ring(1.01, 0.977)
ring(1.01, 0.907)
ring(1.004, 0.901, 1)
ring(1.004, 0.88, 2)
ring(1.01, 0.875, 1)
ring(1.01, 0.79, 3)
ring(1.004, 0.784, 3)
ring(1.004, 0.768, 2)
ring(1.012, 0.76, 1)
ring(1.012, 0.715)
ring(1.004, 0.708, 1)
ring(0.979, 0.708, 0)
ring(0.979, 0.675, 5)
ring(1.018, 0.67, 0)
ring(1.031, 0.654, 1, 1)
ring(1.031, 0.345, 2, 1)
ring(1.014, 0.328, 1, 1)
ring(0.981, 0.328, 0)
ring(0.981, 0.296, 5)
ring(0.989, 0.29, 1)
ring(0.989, 0.014, 0, 0, 1, 1)
ring(0.978, 0.005, 1)
ring(0.966, 0.005, 0)
ring(0.966, -0.017, 5)
ring(0.982, -0.026, 1)
ring(0.982, -0.407, 0, 0, 2, 1)
ring(0.976, -0.418, 1)
ring(0.963, -0.418)
ring(0.963, -0.442, 5)
ring(0.974, -0.45, 1)
ring(0.974, -0.696, 0, 0, 3, 1)
ring(0.981, -0.699, 1)
ring(1.009, -0.7, 2)
ring(1.021, -0.712, 1, 2)
ring(1.021, -0.885, 2, 2)
ring(1.01, -0.9, 1, 2)
ring(0.949, -0.9, 0)
ring(0.949, -0.93, 5)
ring(0.97, -0.938, 1)
ring(0.97, -1.11, 0, 0, 4, 1)
ring(0.954, -1.13, 1)
ring(0.859, -1.13)
ring(0.859, -1.15, 5)
ring(0.86, -1.195, 1)
ring(0.836, -1.202, 0)
ring(0.83, -1.217, 1)
ring(0.805, -1.217, 1)
ring(0.805, -1.258, 2)
ring(0.775, -1.277, 1)
ring(0.71, -1.277, 0)
n = 1440
q = np.linspace(0, 2 * pi, n + 1)
parts = []
indices = []
ix = np.arange(n, dtype="i4") * 2
qt = np.cos(q)
st = np.sin(q)
f = np.ones_like(q)
for i, ((r0, z0, *_), (r1, z1, m, k, row, v)) in enumerate(pairwise(rings)):
    # Tangential cut knurling with flat lands and deep slots.
    fq = [0, 180, 120][k]
    depth = [0, 0.018, 0.028][k]
    x = q * fq
    h = depth * np.clip(np.cos(x) * 0.9 - 0.5, -1, 0)
    dh = -depth * fq * np.sin(x) * np.where(np.abs(np.cos(x)) < 0.56, 0.84, 0.025)
    dz = z1 - z0
    dr = r1 - r0
    radial = -dz / math.hypot(dr, dz)
    nz = dr / math.hypot(dr, dz)
    sides = []
    for r, z, uv in ((r0, z0, 0), (r1, z1, v)):
        # Grip teeth taper to a smooth shoulder on each edge.
        rr = r + h if (0.344 <= z <= 0.655 or -0.886 <= z <= -0.711) else r
        sides.append(
            np.stack(
                (
                    rr * qt,
                    rr * st,
                    z * f,
                    radial * (qt + dh * st),
                    radial * (st - dh * qt),
                    nz * f,
                    m * f,
                    row * f,
                    uv * f,
                    k * f,
                ),
                axis=-1,
            )
        )

    parts.append(np.stack(sides, axis=1).reshape(-1, 10))
    indices.append((ix[:, None] + np.array([0, 2, 1, 1, 2, 3], dtype="i4") + i * 2 * (n + 1)).reshape(-1))
vbo = ctx.buffer(np.concatenate(parts).astype("f4").tobytes())
ibo = ctx.buffer(np.concatenate(indices).astype("i4").tobytes())
vao = ctx.vertex_array(prog, [(vbo, "3f 3f 4f", "P", "N", "data")], ibo)
ctx.enable(gl.DEPTH_TEST)


def frame(i):
    shot = i // 48
    u = (i % 48) / 48
    t = u * u * (3 - 2 * u)
    # The last pose at u=1 is the opening pose of the next loop.
    yaw, roll, zoom, cx, cy, light, iris, focus, ap = (
        (
            37 + 16 * t,
            -17 + 5 * t,
            3.54 + 0.15 * t,
            0,
            -0.065,
            0.0 + 0.55 * t,
            0.27 + 0.16 * t,
            10 - 28 * t,
            0,
        ),
        (7 + 13 * t, 8, 6.56 - 0.55 * t, 0.14, 0.01, 1.3 - 0.85 * t, 0.092 + 0.50 * t, 0, -12 * t),
        (70 - 4 * t, -20, 6.94, -0.21, 0.06, -0.4 + 0.68 * t, 0.22, 14 - 46 * t, -20 + 52 * t),
        (
            32 + 5 * t,
            -12 - 5 * t,
            4.27 - 0.73 * t,
            0,
            -0.065,
            -0.52 + 0.52 * t,
            0.43 - 0.16 * t,
            18 - 8 * t,
            10 - 10 * t,
        ),
    )[shot]
    prog["cam"].value = (yaw * pi / 180, roll * pi / 180, zoom, 7.8)
    prog["move"].value = (cx, cy, light, iris)
    prog["detail"].value = (focus * pi / 180, ap * pi / 180)
    ctx.clear(0, 0, 0, 1)
    vao.render()
    return fbo.read(components=3)


w, h = 3200, 1800
fbo = ctx.simple_framebuffer((w, h), components=3)
fbo.use()
# Four 48-frame shots. Downsample 2x in each axis, keeping the GOP within half a second.
command = [
    "ffmpeg",
    "-v",
    "error",
    "-n",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
    "-s",
    f"{w}x{h}",
    "-framerate",
    "24",
    "-i",
    "pipe:0",
    "-an",
    "-filter_threads",
    "1",
    "-vf",
    "vflip,scale=1600:900:flags=lanczos:out_color_matrix=bt709,format=yuv420p",
    "-c:v",
    "libx264",
    "-threads",
    "2",
    "-preset",
    "medium",
    "-crf",
    "16",
    "-g",
    "12",
    "-keyint_min",
    "12",
    "-sc_threshold",
    "0",
    "-color_primaries",
    "bt709",
    "-colorspace",
    "bt709",
    "-color_trc",
    "bt709",
    "-movflags",
    "+faststart",
    str(args.output),
]
with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
    for i in range(192):
        if i % 48 == 0:
            print(f"Shot {1 + i // 48}/4", flush=True)
        encoder.stdin.write(frame(i))
if encoder.returncode:
    raise SystemExit(encoder.returncode)
