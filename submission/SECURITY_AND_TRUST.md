# Security and trust

The realm checks wallet authority, commitment shapes, terminal states, deadlines and balance changes. Onyx V25 uses a separate verifier wallet and a reviewer allowlist. V25 excludes the original automated decision maker from a contested settlement.

The backend validates provider output and exact attributed excerpts and uses bounded, allowlisted GitHub fetches. Provider outages preserve escrow and queue recovery. Receipt verification relies on trusted synchronized chain RPCs. It checks that evidence matches the committed bytes and settlement history. The decision maker still exercises judgment. Public evidence must be appropriate to publish. [Security design](../SECURITY.md)
