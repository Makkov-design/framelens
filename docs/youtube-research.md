# Review a YouTube clip

Start with a short interval and a question you can check against the picture or soundtrack. These examples use
[Big Buck Bunny](https://www.youtube.com/watch?v=YE7VzlLtp-4) and [Sintel](https://www.youtube.com/watch?v=eRsGyueVLvQ)
from the Blender Foundation. They illustrate requests, without claiming measured results.

Use `ask_about_youtube_video` with your own Gemini key. Each call sends the public URL and question to Gemini.
Treat the returned times as approximate.

## Find a change in framing

```json
{
  "youtube_url": "https://www.youtube.com/watch?v=YE7VzlLtp-4",
  "start": 0,
  "end": 60,
  "question": "When does the camera first move closer to the subject? Give a timestamp and describe the framing before and after. Say if no such move is visible.",
  "response_language": "English"
}
```

Check the proposed time against the video. A cut to a closer shot and a continuous camera move need different editing techniques.

## Check a sound cue

```json
{
  "youtube_url": "https://www.youtube.com/watch?v=eRsGyueVLvQ",
  "start": 0,
  "end": 60,
  "question": "Which sounds arrive before their source appears on screen? Give the first time you hear each sound and the time you see its source. Mark any source you cannot identify.",
  "response_language": "English"
}
```

For precise timing on a local copy, compare the onsets from `audio` with the adjacent frames.

## Review a collection

[`youtube_research`](batch.md) handles planning, checkpoints and reports inside Frame Lens.

1. Try captions first. Keep the URL, video ID, question, requested interval and source track together. Keep the recording and model output private.
2. Save each result before starting the next item. A timeout may leave you unsure whether the provider billed the request. Check the saved state before choosing to retry. Respect quota guidance and stop on a daily limit. Record each attempt separately if measuring reliability.
3. Recheck promotions, changes of speaker, quoted opinions and figures with missing units. For a disputed number, use the audio or captions to locate the passage, then ask a neutral question over that interval.
4. Keep a claim open when the recording cannot settle it. A video and a podcast of the same conversation count as one source.
