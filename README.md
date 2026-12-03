# CharityChain

CharityChain is an educational blockchain and charity donation platform that demonstrates how donations, campaign milestones, proof submissions, donor voting, fund release, refunds, mining, chain validation, and peer recovery can work in a distributed system.

The project runs as three local Node.js nodes (ports `3001`, `3002`, and `3003`) with a browser interface served from each node. It is built with plain JavaScript and the Node.js standard library, without framework or external package dependencies.

## Features

- Proof-of-work mining with SHA-256 block hashes
- Merkle trees for block transaction integrity
- Secp256k1-style demo signatures and signed wallet transactions
- Genesis allocation of 500 demo BTC to four users: Alice, Bob, Carol, and Dave
- Campaign creation, donations, funding deadlines, and campaign milestones
- Proof submission followed by donor voting
- Unanimous donor approval for creator-controlled fund release
- Refund handling for unsuccessful campaigns
- Three-node peer synchronization and deterministic fork resolution
- Block and transaction visualizer with integrity reports
- Local chain tampering and re-mining demonstration
- Majority-aware network recovery and resynchronization
- Persistent chain storage with atomic file writes

## Architecture

```text
Browser UI (public/index.html)
        |
        | HTTP / JSON API
        v
Node server (node.js)
        |
        +--> Blockchain and campaign rules (core.js)
        +--> Persistent chain (data/node3001|3002|3003/chain.json)
        +--> Peer synchronization with localhost nodes
```

### Key files

- `core.js` - Cryptographic helpers, proof of work, Merkle trees, transaction validation, campaign state, and chain replay.
- `node.js` - HTTP server, REST API, mempool, peer synchronization, persistence, and recovery endpoints.
- `public/index.html` - Browser interface for wallets, campaigns, mining, donations, voting, fund flow, and visualization.
- `test.js` - Node.js test suite covering blockchain and campaign behavior.
- `run.sh` - Starts all three demo nodes and attempts to open their web interfaces.
- `AUDIT_REPORT.md` - Implementation audit notes and validation history.

## Requirements

- Node.js 18 or newer
- Bash if using `run.sh`
- A browser with JavaScript enabled

No third-party Node.js packages are required.

## Quick start

Clone the repository:

```bash
git clone https://github.com/pranavgn12/Blockchain-charity-donation-platform-experiment.git
cd Blockchain-charity-donation-platform-experiment
```

Start and open the three nodes:

```bash
chmod +x run.sh
./run.sh
```

Alternatively, start each node in a separate terminal:

```bash
npm run node1
npm run node2
npm run node3
```

Open:

- http://localhost:3001
- http://localhost:3002
- http://localhost:3003

## Manual demo flow

1. Select a demo wallet such as Alice or Bob.
2. Create a campaign with a title, funding goal, deadline, and milestone percentages.
3. Switch wallets or use another browser tab and donate demo BTC.
4. Mine the pending transactions to add a block.
5. When the campaign reaches its goal and becomes active, have the campaign creator submit the demo proof.
6. Have every donor approve the proof.
7. Let the campaign creator release the funds after unanimous approval.
8. Mine the proof, vote, and release transactions into a block.

## API overview

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/state` | Current balances, campaigns, chain status, peers, and mempool |
| `GET` | `/api/head` | Chain height, tip hash, and validity |
| `GET` | `/api/chain` | Full chain and pending transactions |
| `POST` | `/api/send` | Submit a signed transaction |
| `POST` | `/api/mine` | Mine pending transactions into a block |
| `POST` | `/api/resync` | Recover from a valid peer chain |
| `POST` | `/api/remine` | Re-mine a locally tampered chain |

Transaction types include `TRANSFER`, `CAMPAIGN`, `DONATE`, `PROOF`, `VOTE`, `REFUND`, and `RELEASE`.

## Testing

Run the test suite:

```bash
npm test
```

You can also check JavaScript syntax directly:

```bash
node --check core.js
node --check node.js
node --check test.js
```

## Security and educational limitations

This project is a learning prototype, not a production blockchain or payment system.

- Wallet private keys are deterministically derived from demo usernames.
- Nodes run on local loopback addresses and share trust in a local demonstration environment.
- Anyone with access to the demo can act as a demo wallet.
- Proof files are represented by their SHA-256 hashes; actual proof files are not stored or independently verified.
- Wallet balances use a demo `BTC` unit and have no real-world monetary value.
- Mining difficulty and network behavior are simplified for interactive use.
- The browser interface and implementation have not been hardened for public deployment.

Do not use this project to hold real funds or authenticate real users.

## Validation

The audit report documents the tested workflows, fixes, and known limitations. It includes checks for chain integrity, campaign rules, equal-height forks, tampering, resynchronization, majority-corruption recovery, and three-node integration.

See [AUDIT_REPORT.md](AUDIT_REPORT.md) for details.

## License

No license is currently included. Add a license before reuse or redistribution if intended for public use.
