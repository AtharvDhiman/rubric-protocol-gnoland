# Agent integration

The TypeScript SDK reads live bounties, publishes commitment-matched evidence and verifies proof references. The bounded reference runner accepts an explicit open JSON-only bounty and locally supplied JSON. It checks the sealed conditions and returns an unsigned submission payload.

```sh
cd web
npx tsx scripts/prepare-json-agent.ts https://rubric-protocol-gnoland.vercel.app <bounty-id> <json-file>
```

Signing stays in the caller's explicit wallet adapter. The reference runner has no key management, unrestricted network tools or autonomous settlement. A wallet-authenticated agent registry, availability and assignment marketplace remain open work.
