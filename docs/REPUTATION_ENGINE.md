# Race Passport

```mermaid
flowchart LR
  A[Confirmed bounty state] --> B[Scope and index by wallet role]
  B --> C[Count qualifying settlements]
  C --> D[Show observations and source links]
```

The Passport shows indexed wallet activity from the configured chain and realm. Worker payouts count settled bounties of at least 0.1 GNOT with distinct poster and worker addresses. The worker reward subtracts the 2% fee used by the existing contract. The activity list links individual proofs for independent checking. The profile makes no claim about control or ownership of an individual identity.
