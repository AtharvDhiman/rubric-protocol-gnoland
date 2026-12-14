# V2 release verification

The baseline production Onyx proof is a recorded real settlement. Gno project and panel tests use local validator or VM fixtures. The tests never reuse them as public production activity.

The latest default suite reported **153 passed**, **7 skipped** and **0 failed**. The separate provider suite reported **26 passed** on rerun. Eight Gno tests, both Python tests, Chrome and Firefox smoke checks, and the local signed transfer integration also passed.

| Check | Command |
| --- | --- |
| JavaScript and TypeScript | `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` and `npm audit` in `web` |
| Browser and accessibility | `npm run test:browser` against a production build |
| Provider | `RUN_JUDGE_TESTS=1 npm run test:live` with the existing Gemini environment |
| On-chain state transitions | `gno lint` and `gno test` with Gno v1.8.1 |
| Python offline sample | `python -B -m unittest -v` in `sdk/python` |
| Offline archives | `npm run verify:proof -- ../docs/local-challenge-proof.json` |
| Index | `npm run bench:index` on synthetic local SQLite rows |

[Completion report](../RUBRIC_V2_FINAL_REPORT.md)
