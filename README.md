# 4 Keeps × MagicBlock VRF

**Tear a pack. Replay the draw.** [Open the live demo](https://4keeps-magicblock.vercel.app/) · [Watch the pitch and demo](https://4keeps-magicblock.vercel.app/pitch) · [Replay a known pack](https://4keeps-magicblock.vercel.app/?player=Azz8Wzg4xmo8AwBpG9pxNYhYreY5fqbRFiiomVcMXUzU)

In 4 Keeps the pieces you collect are the pieces you play with. How can a friend check what came out of a pack? For Solana Blitz v11, we built a separate five-disc demo around MagicBlock VRF. The broader game, art and distribution rules predate Blitz. This repository contains the new on-chain program, client instruction builder, frozen S0 rules and an independent Node.js replay. The hosted demo uses the game's original draw implementation.

## Try it in a minute

1. Drag across the orange seal or select **Open my pack**. No wallet or purchase is required. Each guest pack uses a distinct sponsored signer on Solana Devnet. A browser keeps its ticket locally.
2. Watch for the oracle response. Reveal the five designs. Wait for **Finalized**, then choose **Replay draw**. A refresh checks the same receipt. A shared receipt link is read-only.
3. Choose **Check the draw** and **Find transactions**. Inspect the request and callback in Explorer. Copy the receipt PDA and the output SHA-256 to compare with the independent verifier below.

## Verify without signing anything

Use Node.js 22 or later. No package installation is needed for these commands.

```sh
node --test verify.test.mjs
node verify.mjs
node verify.mjs --live
```

The first replay uses the saved public bytes. The live replay checks the Devnet genesis, owner and finalized receipt against the pinned example. For a different opening, supply its receipt PDA and optionally the digest printed by the demo. This is the receipt address, distinct from the player address.

```sh
node pack.mjs 8VEboosnhZn35cpcYmeon3xSEMBvbJPpRjcNyPLrVQ9N 5a35ba0fab785655fc9839a643a56279ffadd5ec325c61ea242b64f7a7de09aa
```

The pinned example yields **#35, #75, #34, #32, #11**. The digest includes rarity, wear and pattern as well as order. [Request](https://explorer.solana.com/tx/3jaAx3d8mtrU93GJpwGEDQCvHJb83ddmNKN4eKrHo8AFk41jPPk8SyYF464WnBmmVCBqxZumwaV92rNgnPHmhRtT?cluster=devnet) · [Callback](https://explorer.solana.com/tx/phnztNrZsM2yq5kxva8DgUGyzAB7Jx64h4xAK7potXvvS9M9VoKJ3nQjrSAqAYfRj8hVDJYq1yZ97bX3npX2ddj?cluster=devnet) · [Receipt](https://explorer.solana.com/address/8VEboosnhZn35cpcYmeon3xSEMBvbJPpRjcNyPLrVQ9N?cluster=devnet).

## Verify the opening filmed for the pitch

The fifth disc in the recorded pack is **#92 Luma**, Epic, wear 0.4030, pattern 311. [Replay this pack](https://4keeps-magicblock.vercel.app/?player=CMvVfnPB51Gaio5meLrdBfL8LwSQrJkHJwkbvzQ6HuyB) · [Sponsored request](https://explorer.solana.com/tx/3kFK4bsHaYzacpGVJ9mPsSX1r6qGqDU2LMkGC7PkWAdVEboVrEWhoBUAq3p6KQ4aoLb3k528ABtW9b8TwQd1nZ6W?cluster=devnet) · [MagicBlock callback](https://explorer.solana.com/tx/3N177ZUnzk8HyaNiPRJZf66Wqawp1DAw9riMoB8WQfewcNXDyKssP7MS1DK3sNh6A6F7upoDmSHzuxw29hFLKTxo?cluster=devnet).

```sh
node pack.mjs xDPkds2Cr5MuiXPEBeuienF8bwD8HbzMBwLbJLrgmtr fb43434c57f9519c2a08ce98187869d404b1968c77f0d5c38edaa16475d191ab
```

## How it works

- [request.ts](request.ts) shows the direct signer instructions using `@solana/kit` 8.4.0. The sponsored web flow prepends a fixed Devnet fee and rent funding transfer for the temporary signer in the same transaction. The relay accepts a guest ticket and constructs its own instructions. It accepts no destination or transaction from the visitor.
- [program/src/lib.rs](program/src/lib.rs) uses Anchor 1.2.2 and ephemeral-rollups-sdk 0.18.2. The program initializes one receipt per signer, derived from `s0-starter-v1` and the signer public key. The receipt address is the caller seed. A CPI requests randomness through MagicBlock's default queue. The SDK callback authenticates the scoped oracle identity, and a second fulfillment is rejected.
- The 73 bytes of account data contain an 8-byte discriminator, 32-byte signer address, one fulfillment byte and 32 bytes of randomness. The program records randomness. The five designs are derived off-chain.
- [contract.json](contract.json) fixes the S0 ordering, weights and wear windows. [verify.mjs](verify.mjs) uses the 32 random bytes as the HMAC-SHA256 key with messages `mint|mint-0|<receipt PDA>|<counter>`, starting at zero. Each block gives eight big-endian unsigned words. Rejection sampling produces bounded integers. Each slot draws rarity, design, compatible wear tier, wear and pattern. Slots are independent and repeats are possible.
- [evidence.json](evidence.json) is a snapshot of the original direct request. The last HTML digest describes that early standalone replay, not later revisions of the website. Run `cargo test --locked --manifest-path program/Cargo.toml` for the program's host tests.

## Scope and trust

[Devnet program](https://explorer.solana.com/address/4VjNQeAYmsm8b3GpAuGP9AquhGc9sBCDuamoukvXsS1w?cluster=devnet) · `4VjNQeAYmsm8b3GpAuGP9AquhGc9sBCDuamoukvXsS1w`

The program is temporarily hosted by 0tx, which controls upgrade authority. The sponsored demo is capped by its test balance and scheduled to stop before the lease ends on 9 January 2027. Solana Devnet history and RPC availability can vary. The offline example remains reproducible.

This verifies a deterministic draw from a receipt under published rules. It relies on the oracle, the Devnet RPC and the deployed program. The replay does not independently check the oracle's cryptographic proof. The demo has no minting, transfer of ownership, monetary rewards or write access to game accounts. A guest ticket is a convenience for resuming a draw, not proof of identity. The private game, artwork, hosting credentials and signing service are outside this source release.
