# Evaluation runs

## Two looks behind every flag (29 Nov 2026)

40 live checks against the deployed service with Gemini 3.8 Flash: 5 sweeps of the four QR spots P1–P4 in the virtual demo, once on the clean simulated site and once with clutter mode on. Each line of the two files is one check: the spot, the server's answer (`findings`, `judged`, `usage`), what it found against the planted defects in view (`found`, `in_view`, `false_alarms`) and the wall time.

| | Before (same morning) | Two looks + column close-ups |
|---|---|---|
| Clean site: planted defects found per view | 69 of 70 | 67 of 70 |
| Clean site: false alarms | 5 | 2 |
| Cluttered site: found per view | 66 of 70 | 70 of 70 |
| Cluttered site: false alarms | 12 | 9 |
| **Both: found** | 135 of 140 | **137 of 140** |
| **Both: false alarms in 990 element comparisons** | 17 | **11** |
| "Can't judge" (clean, cluttered) | 22, 52 | 27, 42 |
| Time per check (mean, server) | 18 to 20 s | 17 to 19 s |
| Gemini cost per check | about 5 cents | about 7 cents |
| Close-ups per check | about 12 | about 17 |

- The three clean-site misses were thin roof members at P4 (a purlin twice, the roof brace once).
- This run gave close-ups to up to six columns of any size; three of its 11 false alarms were far columns (1 to 2% of the picture) half behind their neighbours. The deployed setting only gives a close-up to columns from 2.5% of the picture up (`COLUMN_MIN_BOX` in `server/app/verify.py`). That was spot-checked on 7 more checks, not re-measured over 40.
- Since 30 Nov, on guardrails and columns a first-look flag is cleared only when two close-ups agree (`VERIFY_CRITICAL_GUARD`).

**What these numbers are not:** they are measured on the simulated site's photos with planted defects, from each spot's opening view. They are not the product's accuracy on a real site, which is still to be measured.

Files: `two-looks-clean-2026-11-29.jsonl`, `two-looks-clutter-2026-11-29.jsonl`.
