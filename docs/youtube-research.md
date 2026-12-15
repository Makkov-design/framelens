# Reviewing 176 YouTube videos with Frame Lens

On 15 December 2026 we reviewed 176 videos from [a game developer’s channel](https://www.youtube.com/@Grishakof). **A short follow-up can change what you take away from a video.** In one Short the initial answer covered only a promotion. In an interview the headline and the speaker gave different sales totals.

The run used the local Frame Lens 2.3.1 bundle, `ask_about_youtube_video` and `gemini-3.1-flash-lite`. An external client supplied the list of public URLs, saved each response, paced retries and resumed unfinished work. A separate editorial pass chose a timestamp and a practical takeaway for each video. Frame Lens supplied the descriptions. It did not select the videos or operate the queue.

## Two prompts to try

These are shortened versions of the questions. Use them with `ask_about_youtube_video`. Each call sends the public URL and question to Gemini using your key. Output and usage can vary. Treat times in the answer as approximate.

### When a promotion takes over the answer

The first description of [a Short on freedom in open worlds](https://www.youtube.com/watch?v=H-6TIKu3fRE) picked out a promotion at 1:47 and 1:50. Asking only about the opening recovered the comparison of world design around 0:11.

```json
{
  "youtube_url": "https://www.youtube.com/watch?v=H-6TIKu3fRE",
  "start": 0,
  "end": 53,
  "question": "What does the speaker mean by freedom in an open world? Give the time and one example from the introduction. Exclude promotions. If the excerpt does not answer the question, say so.",
  "response_language": "English"
}
```

**Check** that the example explains something a player can do. A sales chart for another game would fail that test even if its timestamp were correct.

### A headline and a spoken total disagree

The [interview title](https://www.youtube.com/watch?v=dRIYA785FdI) mentions 378,000 Steam sales. A first pass over the opening 20 minutes covered launch sales. A separate audio transcript helped locate the later discussion. Ask for the units and periods without supplying the expected numbers.

```json
{
  "youtube_url": "https://www.youtube.com/watch?v=dRIYA785FdI",
  "start": "31:20",
  "end": "33:30",
  "question": "For each sales figure the guest says, give the time from the beginning of the video, unit, period and any stated platform. Separate monthly figures from cumulative totals. Flag anything not stated. Do not infer platform coverage from the title.",
  "response_language": "English"
}
```

**Check** the distinction between [36,000 in October, 165,684 in January](https://www.youtube.com/watch?v=dRIYA785FdI&t=1912s) and [389,400 to date](https://www.youtube.com/watch?v=dRIYA785FdI&t=1965s). The independent transcription of the [same interview](https://podcasters.spotify.com/pod/show/grishakof/episodes/378-000---STEAM-e3gbcav) agrees on the spoken numbers. The clip does not establish whether the total and the headline cover the same platforms and cutoff. Neither transcription verifies actual sales.

## What the saved responses show

This was the remaining queue from a larger review. It contained 145 items without a recording-based note and 31 with a note based only on a related post. Six of the 36 longer videos used an explicit time range for the main answer. Sending a whole URL does not establish that the answer covers every minute.

| Saved successful responses | Shorts | Longer videos | Total |
| --- | ---: | ---: | ---: |
| Main answers, one per video ID | 140 | 36 | 176 |
| Follow-up answers | 13 | 1 | 14 |
| Reported tokens for main answers | 1,162,809 | 4,885,582 | 6,048,391 |
| Reported tokens for follow-ups | 79,023 | 12,370 | 91,393 |

- **Observed.** The 190 response headers reported 6,139,784 tokens in total. The first and last successful files were written about 28 minutes apart. This interval excludes preparation and final review.
- **Derived.** Follow-ups accounted for 1.49% of those tokens. Longer videos accounted for 79.77%, including the follow-up. For 13 of the 14 rechecked videos, the timestamp selected for the final note appeared only in the follow-up answer body. Compare normalized timestamps within each video ID, excluding the source header.
- **Limitations.** The 14 videos were selected because their answers needed scrutiny. Timestamp matches measure use of the answer, not factual accuracy. Five episodes had a separate audio check. Eleven video IDs had a saved error followed by a usable answer. Error files could be overwritten. These files cannot establish a first-attempt success rate, total API charges, time saved or an accuracy score.

## Running another review

Since 2.4.0, [`youtube_research`](batch.md) handles planning, checkpoints and reports inside Frame Lens.
The run measured here used the earlier external queue.

1. Try captions first. Keep the URL, video ID, question, requested interval and source track together. Keep the recording and model output private.
2. Save each result before starting the next item. A timeout may leave you unsure whether the provider billed the request. Check the saved state before choosing to retry. Respect quota guidance and stop on a daily limit. Record each attempt separately if measuring reliability.
3. Recheck promotions, changes of speaker, quoted opinions and figures with missing units. For a disputed number, use the audio or captions to locate the passage, then ask a neutral question over that interval.
4. Keep a claim open when the recording cannot settle it. A video and a podcast of the same conversation count as one source.
