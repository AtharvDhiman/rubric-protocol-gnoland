# Rubric Protocol 2.0 implementation status

The baseline on 14 December 2026 is `d54e780`. The workspace contains uncommitted files from the superseded submission task. These files remain in the workspace. V2 commits stage only the changes for this request.

| Priority | Area | Status |
| --- | --- | --- |
| 0 | Production baseline and historical settlement | Verified on public Onyx and Vercel. Original package is callable and GPAS passed. |
| 0 | Mandatory mainnet and hackathon eligibility | Externally blocked by 0 GNOT, owner authorization and approvals. |
| 1 | Verification pipeline | Tested locally with deterministic fixtures, Gemini suite and a local signed settlement. |
| 1 | Circuit Builder and Race Engineer | Workbench and Gemini generation verified in production. Worker draft checks and manual draft approval flow tested locally. |
| 1 | Gno SDK and blockchain evidence | Candidate tested locally. Trusted package and event checks implemented. |
| 1 | Certificates, Race Passport and Race Replay | Legacy payout proof and Race Passport verified in production. Replay tested with genuine receipt fixtures. |
| 2 | Evidence adapters and GitHub integration | Partial. Literal, JSON, PR, pinned commit, exact file and Gno event support. Public issue import works as a draft. |
| 2 | Agent marketplace and fraud detection | Partial. Bounded reference runner with explicit signing boundary and advisory risk trace. |
| 2 | Reputation and telemetry | Partial. Scoped wallet passport and existing live telemetry, with per-decision trace timing. |
| 2 | Evidence recovery | Existing commitment-matched recovery and portable archive verified locally. |
| 3 | Milestones and reviewer consensus | Tested locally in the versioned contract candidate. Public candidate requires signed deployment. |
| 3 | Applications, assignment, revisions and teams | Not started. Preserve current open workflow pending contract and authorization design. |
| 4 | Recommendations and notifications | Partial. Browser-ranked recommendations and local read markers for indexed activity. |
| 4 | UI integration, tests, docs and deployment | Tested locally. See the versioned release report and the complete feature matrix. |

Use the existing active Onyx realm and deployment configuration for compatible improvements. Isolate incompatible contract work and require signed authorization for any new on-chain release.

[Completion report](RUBRIC_V2_FINAL_REPORT.md) · [All twenty features and Race Replay](docs/HACKATHON_FEATURE_MATRIX.md)
