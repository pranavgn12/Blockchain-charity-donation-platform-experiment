# CharityChain audit notes

Audit date: 2026-12-03

## Fixes applied

- A partially-approved vote now expires when its voting window closes unless every donor has voted YES. This removes a deadlock where an old majority threshold could keep an incomplete vote open forever even though release required unanimity.
- Vote choices must be explicit booleans (`true` or `false`).
- The donor approval panel now shows unmined approvals as pending, prevents repeat approval clicks while a vote is pending, and disables a second release while a release transaction is pending.
- Equal-height valid forks now use a deterministic block-hash tie-break, allowing peers to converge rather than remaining permanently forked at the same height.
- Manual resync now chooses the best valid peer chain instead of blindly copying the first available peer, avoiding unnecessary rollback to a shorter chain.
- Empty or structurally malformed chain files no longer crash the state/head APIs. The node starts in an invalid state with a resync warning instead.
- Chain persistence now writes to a temporary file and renames it into place to reduce the risk of a partially-written chain file.

## Validation performed

- Initial audit baseline: `npm test` passed 8 tests; the follow-up suite now passes 10 tests (see the follow-up section).
- `node --check`: core, node server, test suite, and the browser's inline JavaScript passed syntax checks.
- Three-node end-to-end flow passed: wallet mining, campaign creation, donations, proof, unanimous donor votes, permissionless release, and chain replication.
- Concurrent equal-height mining fork test passed: all three nodes converged to the same valid chain.
- Tampered-node resync test passed: the node restored the longer valid chain.
- Empty chain-file test passed: APIs returned an invalid-state warning rather than crashing.

## Remaining demo limitations

- Wallet private keys are deterministic from usernames, and the node signs on behalf of the selected wallet. Anyone with access to the local demo can act as any demo wallet. This is not production wallet security.
- Proof files are hashed in the browser; the actual files are not stored or independently verified by the chain.
- The three nodes are intended to run on one computer and communicate over localhost. This is an educational simulation, not a production decentralized network.
- A visual browser screenshot check could not be completed in this environment because the installed Chromium policy blocked navigation to local HTTP pages. Browser JavaScript syntax and server/API behaviour were checked separately.


## Follow-up changes: starting balances and repeat donations

- Added fixed allocations of 500 demo BTC for alice, bob, carol and dave directly to the genesis block. The allocations are committed by the genesis Merkle root and replayed from the chain, so every node starts from the same balances without an off-chain faucet.
- Kept the existing donation aggregation: multiple DONATE transactions from the same wallet add to that wallet's campaign contribution. Its aggregate contribution is the weight of its single donor vote.
- Updated the campaign interface to show each wallet's confirmed and pending contribution and label subsequent donations as “Donate again”.
- Added regression tests for the initial 500 BTC balances and repeated donations with aggregated donor weight, including the weight applied to the donor's single YES vote.
- Validation after these changes: `npm test` passes 10/10 tests; core, node server, tests and browser inline JavaScript pass syntax checks. A fresh three-node smoke test confirmed all four starting balances, repeated donation aggregation, and peer convergence. This version uses a new genesis block, so old `data/` directories must be removed before startup.


## Follow-up release workflow update

- Release controls are shown to the campaign creator while funds are locked; during the funding window the control explains when it becomes available.
- The creator opens the release panel, which submits a demo proof named `proof.pdf` without requiring a file upload.
- The panel lists every donor on the left and a one-click demo approval action/status on the right. Votes are submitted as the corresponding demo donor wallet; wallet switching is not needed.
- The consensus rules now enforce that only the campaign creator can submit `RELEASE`, and only after every donor has a confirmed YES vote.
- Regression tests cover creator release, non-creator rejection, and release rejection without unanimous approval.


## Follow-up: cross-tab synchronization, funding countdown, and completion cleanup

- Reduced peer synchronization to a 1-second interval and browser state polling to 900 ms. A block mined from another open tab or peer node is reflected automatically without manual refresh.
- Added a small, neutral inline funding countdown showing the exact number of blocks remaining until the close block; removed the amber callout, heavy border and duplicate countdown.
- Transaction submissions now return their signed transaction signature to the browser. The tab tracks those signatures and automatically clears its “Mine a block to confirm it” prompt when polling sees the transaction confirmed in a block from another tab or peer node. If a pending transaction is dropped, the stale prompt is also removed.
- Completed campaigns are removed from the open Campaigns list after the release block is confirmed. Their completed financial record remains in Dashboard → Fund flow.
- Updated the README to reflect creator-only release and the automatic demo `proof.pdf` flow.
- Validation: 11/11 unit tests pass; Node and browser JavaScript syntax checks pass. Three-node integration test passed: a campaign submitted through node 3001 was mined through node 3002 and appeared on all three nodes; a full donation → deadline → proof → vote → creator release flow completed at block 9, with 50 BTC released and the campaign status `completed`.


## Follow-up: minimal countdown and auto-clearing mining prompt

- Replaced the high-contrast funding countdown with neutral inline text (for example, `Funding closes at block 12 · 4 blocks remaining`).
- Kept the mine prompt as a small, muted status line: `Transaction submitted. Mine a block to confirm it.`
- `/api/send` now returns the signed transaction signature. The browser records pending signatures and checks each polled state; once a watched transaction appears in a block, the prompt clears even when another tab or peer node mined it. Stale prompts also clear if a transaction leaves the mempool without being confirmed.
- Validation: 11/11 unit tests pass; Node server and inline browser JavaScript pass syntax checks. A targeted frontend-state check confirms the prompt stays while the tx is in the mempool and clears after mining. A live two-node test submitted through node 3111, mined on node 3112, and confirmed node 3111 automatically observed the block and removed the transaction from its pending pool.

## Follow-up UI fixes (December 3, 2026)

- Completed campaigns no longer render an active Fund Flow meter or a locked-funds segment. They appear as a compact completed summary with the full released amount and `0 BTC locked`.
- The Fund Flow meter clamps calculated segment values to valid 0–100% bounds for non-completed campaigns.
- Pending badges use a neutral grey treatment rather than the prominent amber highlight.
- Each tab clears stale `Mine a block` notices on its recurring state poll when tracked transactions are confirmed, dropped from the pending pool, or the associated campaign becomes completed. The fallback also clears orphaned notices when no tracked transaction remains pending.
- Verified the release was mined on a different node and all three nodes reported the campaign as completed with zero locked balance.
- Follow-up test suite: 13 tests passing.

## Follow-up: Visualizer local-only tampering and majority-corruption recovery (December 3, 2026)

- Removed the sandbox tamper action and reset-sandbox action, the port selector, and the remote-node mutation endpoint.
- The Visualizer still shows the connected nodes side by side, but only non-genesis blocks belonging to the node serving the current tab are selectable. Peer blocks are read-only.
- Tampering now changes only the local node's stored chain. The re-mine action re-calculates the affected Merkle roots, block hashes and downstream links on that local chain.
- Re-mining does not repair a changed transaction's signature. This is intentional: proof-of-work/hash recomputation cannot make altered signed transaction data authentic. The UI says so clearly after re-mining.
- Added a connected-network corruption count: the local node plus currently online peers. Offline peers are excluded. Recovery is allowed when no more than 50% of connected nodes are corrupted and a valid healthy peer is available; it is blocked once corruption is strictly greater than 50%.
- When corruption exceeds 50%, the recovery action is hidden and further tampering is hidden; local re-mining remains available for a corrupted local node. The server independently enforces the recovery threshold, so calling the API directly cannot bypass it.
- Validation: 16/16 unit tests pass; `node --check` passes for `core.js`, `node.js`, and extracted inline browser JavaScript. Three-node API integration verified minority recovery at 1/3 corrupted, recovery denial at 2/3 corrupted, local re-mining availability, and removal of `/api/sandbox` and `/api/remote` routes.
