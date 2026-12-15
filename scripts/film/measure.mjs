// Node 24, project dependencies and FFmpeg on PATH. See README.md in this directory.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { palette } from '../../src/style/palette.ts';

if (process.argv.length !== 3 || !/\.mp4$/i.test(process.argv[2])) throw Error('Pass one local .mp4 path.');
const source = realpathSync(process.argv[2]);
const bundle = fileURLToPath(new URL('../../dist/framelens.mjs', import.meta.url));
const workspace = fileURLToPath(new URL('../../.framelens/lens-study/', import.meta.url));
mkdirSync(workspace, { recursive: true });

const client = new Client({ name: 'film-measure', version: '1' });
let spec;
try {
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [bundle], cwd: workspace,
    env: { FRAMELENS_WORKSPACE: workspace, FRAMELENS_AUTO_INSTALL: '0', TEMP: workspace, TMP: workspace }
  }));
  const r = await client.callTool({ name: 'style', arguments: { source } }, undefined, { timeout: 360_000 });
  if (r.isError) throw Error(r.content[0].text);
  if (r.structuredContent.notes.length) throw Error(r.structuredContent.notes.join('\n'));
  spec = JSON.parse(readFileSync(r.structuredContent.files.spec, 'utf8'));
} finally {
  await client.close();
}

// style gives per-shot palettes. Read individual SDR frames with the same thumbnail dimensions and OKLab code.
const { generatedBy, timebase, anchors: { cuts }, shots, transitions, palette: overall } = spec;
const { stdout, stderr, status, error } = spawnSync('ffmpeg', [
  '-hide_banner', '-nostdin', '-nostats', '-threads', '2', '-filter_threads', '1', '-i', source,
  '-map', '0:v:0', '-an', '-vf', 'scale=160:-2,format=yuv444p,scale=64:36:flags=area,format=rgb24,showinfo=checksum=0',
  '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'
], { cwd: workspace, windowsHide: true, maxBuffer: 128 * 1024 * 1024, timeout: 180_000 });
if (error) throw error;
if (status !== 0) throw Error(stderr.toString().slice(-800));
const frameTimes = Array.from(stderr.toString().matchAll(/\bpts_time:\s*([-\d.e+]+)/gi), m => Number(m[1]));
const size = 64 * 36 * 3;
if (!frameTimes.length || frameTimes.length * size !== stdout.length) throw Error('Frame count and timestamps differ.');
const framePalettes = frameTimes.map((_, i) =>
  palette(stdout.subarray(i * size, (i + 1) * size), 5).slice(0, 4).map(s => s.hex)
);
const film = { generatedBy, timebase, cuts, shots, transitions, palette: overall, frameTimes, framePalettes, evidence: 'measured' };
const file = join(workspace, 'reading.json');
writeFileSync(file, JSON.stringify(film) + '\n');
console.log(file, { timebase, frames: frameTimes.length, cuts: cuts.length, shots: shots.length });
