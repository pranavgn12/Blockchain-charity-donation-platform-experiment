# Visualizer recovery fix

## Root cause
The Visualizer called `/api/remine` and `/api/resync` without a request body. The browser API helper treats calls without a body as GET requests, but both server routes are registered as POST routes. The server therefore returned `404 Not Found` even though the routes existed.

## Fix
Both button handlers now pass an empty JSON object, which makes the shared API helper send POST with `{}`. The protocol behavior is unchanged: re-mining repairs block hashes and links but does not make altered signed transaction data authentic; the node can then recover its chain from a valid connected peer while the network recovery threshold permits it.

## Verification
- `npm test`: 17/17 passing.
- Three-node integration: passed.
  - Mine a block and verify healthy peers receive it.
  - Tamper the local node.
  - Re-mine and verify the modified transaction remains invalid.
  - Recover from a healthy peer and verify the local node becomes valid again.

## Upgrade
Replace the project files and restart all three Node.js processes so each process loads the updated `public/index.html`. Existing blockchain data can be kept; no genesis reset is needed for this fix.
