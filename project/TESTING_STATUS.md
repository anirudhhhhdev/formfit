# Testing status

Newest results: `TESTING_REPORT.md` (2026-12-30: backend 147, frontend 156, e2e 15).

| Suite | Baseline 2026-12-19 | Now (2026-12-27) |
|---|---|---|
| Backend pytest | 55 | 121 pass |
| Frontend vitest | 65 | 106 pass |
| Playwright e2e | 2 | 11 pass, including axe-core accessibility rules |
| oxlint warnings | 6 | 0 |
| npm audit | 7 issues, 1 critical | 0 |

Not tested: anything on the live site (API down), a real low-end phone, form scoring on real people.
