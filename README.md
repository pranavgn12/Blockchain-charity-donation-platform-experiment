# CharityChain

Charity donations on a small Bitcoin-like blockchain. "Demo BTC" is simulated and has no value.

## Run
Needs Node.js 18 or newer. No `npm install`.

Open three terminals in this folder:

    npm run node1
    npm run node2
    npm run node3

Then open http://localhost:3001, :3002 and :3003. Run tests with `npm test`.
To start over, stop the nodes and delete the `data` folder.

## Demo
1. Choose any wallet: **alice**, **bob**, **carol**, or **dave**. Every demo wallet starts with **500 BTC** allocated in the genesis block. Mining a block earns another 50 demo BTC. There is no administrator account or beneficiary-registration step.
2. Open **Create & manage**, enter a charity title, goal, donation period and milestone split, then click **Create charity campaign**. The wallet creating it automatically becomes the beneficiary. Mine a block to publish it.
3. Donate from any wallet, including the same wallet more than once. Each contribution is recorded as a separate transaction and added to that wallet's total campaign contribution (and therefore its voting weight). Mine a block to confirm donations, then mine past the funding deadline to activate the campaign.
4. After the funding period closes and the goal is met, the campaign creator clicks **Release funds**. The demo automatically submits the fixed `proof.pdf` proof; no file upload is needed.
5. The creator sees every donor in the voting panel, with each donor on the left and a **Vote to approve** action on the right. Click each action without switching wallets. Votes and blocks synchronize automatically across open tabs and the three nodes.
6. Once every donor has approved, only the campaign creator can click **Release all remaining funds**. After the release transaction is confirmed, the campaign disappears from the open Campaigns list; its completed record remains in **Dashboard → Fund flow**.
7. Visualizer: all connected node chains remain visible side by side. Click a non-genesis block on the node opened in this tab, choose a transaction in its Merkle tree, then tamper that local block and re-mine the local chain. Peer-node blocks are read-only; there is no port selector, sandbox copy, or remote tamper control.
8. Recovery is offered only when no more than 50% of connected nodes are corrupted and a healthy peer is available. When more than 50% are corrupted, network recovery is blocked and the local re-mine control remains available. Offline peers are excluded from the connected-node count.
9. Stop node 3, mine elsewhere, restart it and watch it catch up.

Tx #0 in each non-genesis block is the mining reward. The genesis block contains the four initial wallet allocations; its transactions are not mining rewards.

## Rules
- Any wallet can create a charity campaign. Its creator is automatically recorded as the beneficiary; no registration or administrator approval is required.
- The campaign creator is the only wallet that can submit milestone proof.
- Repeated donations: a wallet may donate multiple times while funding is open. Its donations are aggregated into one donor total, and the donor casts one vote weighted by that total.
- Release: every donor must submit a YES vote. Only the campaign creator can trigger release of the entire remaining locked balance to the beneficiary. A NO vote blocks release.
- Two rejected votes, a missed proof deadline (20 blocks) or a missed goal make funds refundable.

## Limitations
- **Wallet keys are derived from wallet names and all signing happens on the node.** This is a local demo only; anyone who can access the demo can act as any demo wallet.
- Three nodes on one computer simulate decentralization.
- Release rules are built into the protocol; there is no smart-contract engine.
- Only the proof file's hash is recorded. The file is not uploaded or stored.
- Fixed difficulty; longest valid chain wins. Whole demo BTC only.
- All donors must approve unanimously in this demo. The chain cannot prove real-world spending.
- The whole chain is revalidated and resent often, so it will slow down as it grows.

## Existing demo data
This version commits 500 BTC starting allocations for alice, bob, carol and dave into a new genesis block, and removes the old beneficiary-registration transaction and administrator account. If you have data from an earlier version, stop all nodes and delete the `data` directory before starting this version; otherwise the old genesis block will fail validation.


## Fund release and demo voting

Only the wallet that created a campaign can open its **Release funds** panel and submit the final release transaction. While fundraising is open, the campaign card displays a small inline countdown of blocks remaining until the close block. The page polls automatically, so blocks mined in another tab or peer node update the countdown and campaign status without a manual refresh. A pending-transaction prompt disappears automatically once the transaction is included in a block mined from another tab or node. Once the campaign becomes active, the creator can open the panel; the demo automatically submits a fixed `proof.pdf` proof hash (no file upload is required). All donors are listed with their contribution on the left and a **Vote to approve** action/status on the right. Demo votes are submitted on behalf of each donor without switching the selected wallet. After unanimous approval and a confirmed release transaction, the campaign is removed from the open Campaigns list while its completed record remains in Dashboard → Fund flow. The protocol rejects release transactions from any non-creator wallet even if every donor has approved.


## Visualizer tampering and recovery

The Visualizer controls are scoped to the node serving the current browser tab. You can select only non-genesis blocks on that node; all other nodes are shown as read-only comparisons. The sandbox tamper and reset actions, node selector, and remote tamper endpoint have been removed. **Tamper selected block** alters the selected transaction on the local node. **Re-mine local chain** recalculates the affected block hashes and downstream links; it does not make the altered transaction signature authentic, so the chain remains invalid until it is recovered from a healthy network.

Recovery counts the local node plus online connected peers. If more than 50% of that connected set has invalid chains, resync/recovery is denied. At exactly 50% corruption, recovery remains eligible, but only if a healthy peer provides a valid chain. When the corruption majority threshold is exceeded, the Visualizer hides the recovery action and displays the reason; local re-mining remains available.
