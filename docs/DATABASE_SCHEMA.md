# Storage model

```mermaid
erDiagram
  TASK_INDEX ||--o{ EVIDENCE : "scope and task"
  TASK_INDEX ||--o{ RECEIPTS : "scope and task"
  TASK_INDEX ||--o{ NOTES : "scope and task"
  TASK_INDEX ||--o{ DISPUTES : "scope and task"
  TASK_INDEX ||--o| VERIFICATION_JOBS : "scope and task"
```

The diagram shows application relationships. The repository uses SQLite locally and Postgres on Vercel. This release adds no database migration. Verification traces are part of newly committed verdict evidence. Draft consent and evidence copies are separate. Worker-side draft text stays in page memory. Explicit creator draft transfer uses same-tab storage. Activity read markers are browser-local and partitioned by network, realm and watched wallet.
