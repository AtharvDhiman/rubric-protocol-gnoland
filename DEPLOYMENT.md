# Deployment and recovery

The production Vercel project tracks `main` with project root `web`, the Next.js preset and Node 26.x. Local development requires Node 22.19 or later. The Vercel build uses a hash-pinned Linux gnokey artifact. The Windows workspace runs Gno tooling under WSL. The application and worker use the existing Neon Free database.

## Configuration

Use [web/.env.example](web/.env.example) as the reference. Set `RUBRIC_CHAIN_ID` to `onyx-1`. The app accepts its official RPC and the configured Cumulo mirror. Set `RUBRIC_REALM` and `RUBRIC_FIRST_BLOCK` to the existing package and its source upload block. Set `RUBRIC_ORIGIN` to the production host for Adena signing. Link Neon Production to supply `DATABASE_URL` and configure the Gemini, dedicated Onyx verifier, operator and cron secrets in Vercel. The admin key stays out of Vercel.

Vercel Hobby allows a daily cron. The immediate submission trigger uses the durable queue, and authenticated hourly GitHub recovery provides additional processing within GitHub Actions quota. A GitHub schedule is best effort and may be delayed. Each invocation has a bounded runtime, and workers skip inactive realms. `npm run monitor -- --watch` can run on a trusted operator machine if faster recovery is needed. Use an authenticated invocation to retry dead-letter items only after resolving the cause.

The hourly recovery can make a second index call when more than 120 blocks remain after a pass. Each Onyx pass has a default ceiling of 1,800 blocks and a 42-second scan budget. Actual progress depends on RPC latency and the density of transactions. Check the observed lag in Telemetry after activation.

## Onyx approval

The package was uploaded in block 1,801,428 via the [deployment receipt](https://gno.rpc.testnet.cumulo.me/tx?hash=0x8746ED4139B7348681F0C3D37069A46CEEE0A50168E78CFECE5A88BB2BFF41D1). An authorized network package approver must enable it. When the exact realm first renders, read its current admin, verifier and fee recipient. The local workspace approval automation authorizes the funded verifier only while the initial admin remains the verifier and preserves the fee recipient. Verify the new authority on-chain before approving real Adena testnet transactions.

## Backups and rollback

Export a proof bundle before clearing local state. Use an encrypted, non-public `pg_dump --format=custom` backup from the direct Neon endpoint for operational recovery. Test restoration into a separate database before switching the production connection. Restore evidence may also be republished through the app after matching live commitments. The app never points at temporary storage on Vercel.

The local backup drill used a scratch PostgreSQL database and verified that all three test review records survived a custom-format dump and restore. Exported review messages contain wallet signatures for independent checking. The evidence recovery endpoint restores commitment-matched rubric, submission, hold and verdict evidence. Review history is restored by restoring the database.

If a web release breaks a flow, promote the last verified production deployment in Vercel. Existing additive tables can remain in place. Check the live health and package state after rollback. Never restore or redeploy a stateful realm as part of a web rollback.
