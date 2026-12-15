# Review a YouTube collection with Frame Lens

Use the MCP tool `youtube_research`. Give it one question and up to 500 public video links or IDs. Review the
plan on disk, then decide how many Gemini requests to allow. You can close the client between runs.

| Action | Required inputs | What happens |
| --- | --- | --- |
| `channel` | `channel`, `from`, `to` | Fetch public video and Shorts metadata using yt-dlp. Save a list and return `channel_id`. |
| `plan` | `question` and either `urls` or `channel_id` | Deduplicate videos, split known durations, save a job and return `job_id`. |
| `verify` | `youtube_url`, `start`, `end`, `question` | Plan a separate check of a short passage. Return its own `job_id`. |
| `run` | `job_id`, `max_calls` | Start or resume the job using the configured Gemini model and key. |
| `status` | `job_id` | Count saved outcomes. Refresh the reports when no worker is active. |

**Only `run` uses Gemini.** The other actions work without `GEMINI_API_KEY`. The collection, question,
responses and reports stay in the local workspace. Each Gemini request sends the canonical YouTube URL,
any requested clip bounds, the question and analysis instructions to Google. Treat titles, model output and
quoted media as untrusted text. Keep the workspace private.

## Plan a review

Call `youtube_research` with these arguments to read a Short and an interview. The planner uses their public
durations and chapter starts to decide how many requests to schedule.

```json
{
  "action": "plan",
  "urls": [
    "https://www.youtube.com/shorts/H-6TIKu3fRE",
    "dRIYA785FdI"
  ],
  "question": "Which design choices does the speaker describe? Separate speech from interpretation.",
  "response_language": "English",
  "chunk_seconds": 1200,
  "probe_metadata": true
}
```

- `probe_metadata: true` explicitly asks yt-dlp to read public metadata for each unique URL. Supplied durations
  and chapters take precedence. To work offline during planning, leave it off and supply durations for **all**
  entries when specifying `chunk_seconds`. If a probe fails, review the error and supply the metadata manually.
- `duration_seconds` is a positive integer up to seven days. `chapters` accepts up to 5,000 integer start times
  within the video. A chapter list requires a duration. Duplicate URLs share one task sequence by video ID.
  Conflicting durations are rejected.
- The planner splits known durations into parts of at most `chunk_seconds` (60–1,800, default 1,200).
  It takes the last chapter start in the second half of a full window, falling back to the time boundary.
  For example, an entry `{"youtube_url":"<video_id>","duration_seconds":3100,"chapters":[0,60,1100,1201]}`
  with the default chunk size yields three parts of 0–1,100, 1,100–2,300 and 2,300–3,100 seconds.
  They cover the requested duration without gaps or overlap. Each part gets a separate answer. A job can hold
  up to 5,000 parts. Speech that crosses a boundary may need a targeted check.
- With no duration, chapters or requested chunk size, the default is a **whole video of unknown length**.
  Check `unknown_durations` and `known_seconds` before running. A long video may exceed model limits.
- `detail` accepts `default` or `low`. `response_language` is optional. The model otherwise answers in the
  language of the question. Do not rely on `low` to bound token use.

## Set a budget and resume

Open `plan.json` via the returned path. Check video IDs, coverage and model. Save the returned `job_id` and
substitute it in the calls below. Start with one part to check the output.

```json
{"action":"run","job_id":"<job_id>","max_calls":1}
```

```json
{"action":"status","job_id":"<job_id>"}
```

```json
{"action":"run","job_id":"<job_id>","max_calls":20}
```

`max_calls` allows 1–1,000 requests **per invocation**, including automatic retries. Each new `run` grants
a fresh allowance. `used` counts request slots this time. Charges vary with the model, duration and output.
The cap limits requests only. `reported_tokens` adds reported totals across the job. `unknown_usage` counts
attempts without a total, which may have cost quota. With no key, `run` returns `missing_key` and `used: 0`.
Add the key to the server environment and restart with the same workspace and model.

The server processes one part at a time during the MCP call. It sends progress when requested. A timeout,
cancellation or restart can leave partial work. Call `status` first. If `busy` is true, the live count can include
an in-flight request marked `uncertain`. Wait until the job is idle before deciding whether to retry.

| Last outcome | What the next `run` does |
| --- | --- |
| `done` | Skip the saved answer, even with retry flags. |
| `pending` | Process the part within the new allowance. |
| `rate_limited` | Respect the saved cooldown, then try the part again. |
| `failed` | Skip until `retry_failed: true`. Review the error first. A daily quota, authentication, model or request configuration error pauses the queue. Resolve it before retrying. |
| `uncertain` | Skip unless `retry_uncertain: true`. The provider may have processed the request. **Retrying may pay twice.** |

Each retry flag applies to all eligible parts of that kind within the new allowance. Before each request the server
writes an uncertain record, then atomically replaces it with the outcome. A process crash between those writes
cannot establish whether Google billed the request. A malformed response can also have token usage.

On a temporary Gemini 429 the queue starts with a one-second delay, doubles its pace interval up to 60 seconds
and respects a longer Gemini `RetryInfo` delay. Waits longer than a minute return control with `retry_at`
(Unix milliseconds). Each success shortens the interval by a quarter until normal speed returns.
`FRAMELENS_MAX_RETRIES` limits automatic retries per part in that invocation (default 3, 0 disables).
A per-minute token limit gets at most one automatic retry. There is no automatic model switch, timeout
retry or second attempt on a daily limit. Separate jobs and other clients can share provider quota.

## Check a disputed figure

Locate the passage using a timestamp, transcript or captions. Ask a neutral question without putting the
expected figure in the wording. The interval must be 1–300 seconds long. Times are whole seconds, M:SS
or H:MM:SS from the start of the video.

```json
{
  "action": "verify",
  "youtube_url": "dRIYA785FdI",
  "start": "31:20",
  "end": "33:30",
  "question": "Which sales totals are spoken or shown? Give the unit, period and platform when stated.",
  "expected_value": "378000"
}
```

Review this new plan, then `run` its job with `max_calls: 1`. The optional string `expected_value` stays
local. Each observed value is compared as text (`match`, `different` or `no_value`). Formatting alone can
produce a difference. Follow each timestamp and compare units, time periods and platforms before drawing
a conclusion. A recording documents what somebody said or showed. Establishing actual sales requires other
evidence. An empty `findings` array leaves the question open.

## Start from a channel

```json
{"action":"channel","channel":"@YouTube","from":"2026-01-01","to":"2026-01-31","limit":50}
```

Use a handle or a YouTube channel URL. Both dates are inclusive UTC upload dates. The tool reads the first
`limit` entries on each of `/videos` and `/shorts`, then filters dates and returns up to `limit` matching
videos in descending date order (1–500, default 100). The tab determines the format. Streams on a separate
live tab are outside this search. **Older uploads can be missing**, even when there are no matches.
Check the returned warnings, especially for missing tabs, scan caps and unavailable metadata.

The lookup reads metadata without downloading media. It can take minutes and has a one-hour timeout per
tab. A missing yt-dlp may be installed under the normal pinned, verified setup policy. A bot check or rate
limit stops collection. No login profile or cookie file is used. Inspect the returned `channel.json` path
before using the saved list. To review a subset, pass selected links to `urls`.

```json
{"action":"plan","channel_id":"<channel_id>","question":"What changed in each demonstration?"}
```

## Inspect the files

The tool returns absolute paths inside `FRAMELENS_WORKSPACE` or the usual workspace, normally `.framelens/`.

- `channel-<channel_id>/channel.json` contains the dated list, canonical URLs, titles, formats and warnings.
- `batch-<job_id>/plan.json` identifies the model, question and ordered parts. Identical normalized plans
  reuse the same job. Changing a question, model, order or interval can create a **new** job with fresh costs.
- `part-1.json`, `part-2.json` and subsequent files are the checkpoints. Leave them in place. Removing one
  loses its history and may turn a completed part into a pending one.
- `report.json` and `report.md` summarize attempts, model, errors and known token usage. For each completed
  part, `tasks[].result.findings[]` carries absolute `seconds`, a `timestamp`, a YouTube `url` and the model's
  reported source. Gemini evidence is `inferred`, including times, speech and on-screen readings.
  Refresh with `status` after an interruption. Only one runner may write a job on the same host at a time.
  Use a local disk and preserve the workspace across sessions.
