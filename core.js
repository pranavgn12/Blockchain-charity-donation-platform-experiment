// Blockchain core: hashing, signatures, Merkle tree, charity rules, validation.
const crypto = require('crypto');

const DIFFICULTY = 4, REWARD = 50, INITIAL_BALANCE = 500, DEMO_USERS = Object.freeze(['alice', 'bob', 'carol', 'dave']), VOTE_BLOCKS = 5, PROOF_BLOCKS = 20;
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

// DEMO ONLY: keys are derived from the wallet name so every node knows them. Not secure.
const cache = new Map();
function wallet(name) {
  if (!cache.has(name)) {
    const ecdh = crypto.createECDH('secp256k1');
    ecdh.setPrivateKey(sha('demo-wallet:' + name), 'hex');
    const pub = ecdh.getPublicKey();
    const jwk = { kty: 'EC', crv: 'secp256k1', d: ecdh.getPrivateKey().toString('base64url'),
      x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') };
    const key = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
    const publicKey = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('hex');
    cache.set(name, { name, key, publicKey, address: sha(publicKey).slice(0, 16) });
  }
  return cache.get(name);
}

const body = t => JSON.stringify([t.type, t.from, t.to, t.amount, t.nonce, t.data, t.publicKey]);
const txHash = t => sha(body(t) + (t.signature || ''));
function sign(name, type, { to = '', amount = 0, data = {} }, nonce) {
  const w = wallet(name);
  const t = { type, from: w.address, to, amount, nonce, data, publicKey: w.publicKey };
  t.signature = crypto.sign('sha256', Buffer.from(body(t)), w.key).toString('hex');
  return t;
}
function signatureOk(t) {
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(t.publicKey, 'hex'), format: 'der', type: 'spki' });
    return sha(t.publicKey).slice(0, 16) === t.from &&
      crypto.verify('sha256', Buffer.from(body(t)), key, Buffer.from(t.signature, 'hex'));
  } catch { return false; }
}

// Returns every level of the tree, leaves first. Odd levels duplicate the last hash.
function merkleLevels(hashes) {
  const levels = [hashes.length ? hashes : [sha('')]];
  while (levels.at(-1).length > 1) {
    const cur = levels.at(-1), next = [];
    for (let i = 0; i < cur.length; i += 2) next.push(sha(cur[i] + (cur[i + 1] ?? cur[i])));
    levels.push(next);
  }
  return levels;
}
const merkleRoot = txs => merkleLevels(txs.map(txHash)).at(-1)[0];
const blockHash = b => sha(JSON.stringify([b.index, b.timestamp, b.prevHash, b.merkleRoot, b.difficulty, b.nonce]));

function mine(b) {
  const target = '0'.repeat(DIFFICULTY);
  b.nonce = 0;
  while (!(b.hash = blockHash(b)).startsWith(target)) b.nonce++;
  return b;
}
// The demo wallets receive their starting funds in the genesis block itself.
// This makes the initial balances deterministic and committed by the genesis Merkle root.
const genesisAllocations = () => DEMO_USERS.map((name, nonce) => ({
  type: 'GENESIS_ALLOCATION', from: 'network', to: wallet(name).address,
  amount: INITIAL_BALANCE, nonce, data: { name }
}));
const isGenesisAllocation = (t, i) => {
  const expected = genesisAllocations()[i];
  return !!expected && JSON.stringify(t) === JSON.stringify(expected);
};
const genesis = () => {
  const txs = genesisAllocations();
  return mine({ index: 0, timestamp: 0, prevHash: '0'.repeat(64), merkleRoot: merkleRoot(txs), difficulty: DIFFICULTY, txs });
};
const GENESIS = genesis();

function newBlock(chain, txs, miner) {
  const index = chain.length;
  const all = [{ type: 'REWARD', from: 'network', to: miner, amount: REWARD, nonce: index, data: {} }, ...txs];
  return mine({ index, timestamp: Date.now(), prevHash: chain.at(-1).hash, merkleRoot: merkleRoot(all), difficulty: DIFFICULTY, txs: all });
}

const emptyState = () => ({ balances: new Map(), nonces: new Map(), campaigns: new Map() });
const bal = (s, a) => s.balances.get(a) || 0;
const add = (s, a, n) => s.balances.set(a, bal(s, a) + n);
const must = (cond, msg) => { if (!cond) throw new Error(msg); };

const unanimousApproval = c => c.vote && c.donors.size > 0 &&
  c.vote.no === 0 && c.vote.yes === c.raised &&
  [...c.donors.keys()].every(a => c.vote.voters.has(a));
function fail(c) { c.status = 'failed'; c.vote = null; c.pool = c.raised - c.released; }

// Advance a campaign to what it should be at block height h.
function settle(c, h) {
  if (c.status === 'funding' && h > c.deadline) {
    if (c.raised >= c.goal) { c.status = 'active'; c.proofBy = c.deadline + PROOF_BLOCKS; }
    else fail(c);
  }
  if (c.status !== 'active') return;
  // A vote only succeeds under the protocol's unanimous-release rule.
  // Do not use the old majority threshold here: it could leave a partial vote open forever.
  if (c.vote && h > c.vote.end && !unanimousApproval(c)) {
    c.proofBy = c.vote.end + PROOF_BLOCKS;
    c.vote = null;
    if (++c.rejections >= 2) return fail(c);
  }
  if (!c.vote && h > c.proofBy) fail(c);
}

// Apply one signed transaction at height h. Throws before changing balances if invalid.
function applyTx(s, t, h) {
  must(signatureOk(t), 'bad signature');
  must(t.nonce === (s.nonces.get(t.from) || 0), 'wrong account nonce');
  must(Number.isSafeInteger(t.amount) && t.amount >= 0, 'amount must be a whole number');
  const d = t.data || {};
  const c = s.campaigns.get(d.id);
  if (c) settle(c, h);
  const needCampaign = () => must(c, 'no such campaign');
  const pay = () => { must(t.amount > 0, 'amount must be above 0'); must(bal(s, t.from) >= t.amount, 'insufficient balance'); };

  switch (t.type) {
    case 'TRANSFER':
      pay(); must(typeof t.to === 'string' && t.to, 'no receiver');
      add(s, t.from, -t.amount); add(s, t.to, t.amount); break;
    case 'CAMPAIGN': {
      must(d.title, 'title needed');
      must(Number.isSafeInteger(d.goal) && d.goal > 0, 'goal must be above 0');
      must(Number.isSafeInteger(d.deadline) && d.deadline >= h, 'deadline block is in the past');
      const m = d.milestones;
      must(Array.isArray(m) && m.every(p => Number.isInteger(p) && p > 0) && m.reduce((a, b) => a + b, 0) === 100, 'milestones must total 100');
      const id = s.campaigns.size + 1;
      s.campaigns.set(id, { id, title: String(d.title), owner: t.from, goal: d.goal, deadline: d.deadline, milestones: [...m],
        raised: 0, released: 0, paid: 0, status: 'funding', donors: new Map(), vote: null, rejections: 0, refunded: new Set(), refundedTotal: 0, proofBy: 0 });
      break;
    }
    case 'DONATE':
      needCampaign(); must(c.status === 'funding', 'funding is closed'); pay();
      add(s, t.from, -t.amount); c.raised += t.amount;
      c.donors.set(t.from, (c.donors.get(t.from) || 0) + t.amount); break;
    case 'PROOF':
      needCampaign(); must(t.from === c.owner, 'only the beneficiary');
      must(c.status === 'active' && !c.vote, 'not ready for proof');
      must(/^[0-9a-f]{64}$/.test(d.proof), 'proof must be a SHA-256 hash');
      c.vote = { proof: d.proof, end: h + VOTE_BLOCKS, yes: 0, no: 0, voters: new Set() }; break;
    case 'VOTE': {
      needCampaign(); must(c.status === 'active' && c.vote && h <= c.vote.end, 'no open vote');
      const weight = c.donors.get(t.from);
      must(weight, 'only donors can vote'); must(!c.vote.voters.has(t.from), 'already voted');
      must(typeof d.yes === 'boolean', 'vote must be yes or no');
      c.vote.voters.add(t.from); c.vote[d.yes ? 'yes' : 'no'] += weight; break;
    }
    case 'RELEASE': {
      needCampaign(); must(c.status === 'active' && c.vote, 'nothing to release');
      // Only the campaign creator/beneficiary can trigger release, and only after unanimous donor approval.
      must(t.from === c.owner, 'only the campaign creator can release funds');
      must(unanimousApproval(c), 'all donors must approve before release');
      const amount = c.raised - c.released;
      must(amount > 0, 'no locked funds remain');
      add(s, c.owner, amount); c.released += amount; c.paid = c.milestones.length;
      c.vote = null; c.rejections = 0; c.proofBy = h + PROOF_BLOCKS;
      c.status = 'completed';
      break;
    }
    case 'REFUND': {
      needCampaign(); must(c.status === 'failed', 'campaign has not failed');
      const gave = c.donors.get(t.from);
      must(gave && !c.refunded.has(t.from), 'nothing to refund');
      const amount = Math.floor(gave * c.pool / c.raised);
      c.refunded.add(t.from); c.refundedTotal += amount; add(s, t.from, amount); break;
    }
    default: must(false, 'unknown transaction type');
  }
  s.nonces.set(t.from, t.nonce + 1);
}

// Per-block integrity report, used by validation and by the visualizer.
function inspect(chain) {
  return chain.map((b, i) => {
    const errors = [];
    if (i === 0) { if (JSON.stringify(b) !== JSON.stringify(GENESIS)) errors.push('wrong genesis block'); }
    else {
      if (b.index !== i) errors.push('wrong index');
      if (b.prevHash !== chain[i - 1].hash) errors.push('previous-hash link broken');
    }
    if (b.merkleRoot !== merkleRoot(b.txs)) errors.push('Merkle root mismatch');
    if (b.hash !== blockHash(b)) errors.push('block hash mismatch');
    if (b.difficulty !== DIFFICULTY || !b.hash.startsWith('0'.repeat(DIFFICULTY))) errors.push('proof of work invalid');
    const badTx = b.txs.map((t, j) => {
      if (i === 0) return !isGenesisAllocation(t, j);
      return t.type === 'REWARD'
        ? !(j === 0 && t.from === 'network' && t.amount === REWARD && t.nonce === i && typeof t.to === 'string')
        : !signatureOk(t);
    });
    if (badTx.some(Boolean)) errors.push('invalid signature, genesis allocation, or reward');
    if (i > 0 && b.txs[0]?.type !== 'REWARD') errors.push('missing reward');
    return { errors, badTx, levels: merkleLevels(b.txs.map(txHash)) };
  });
}

// Replays the whole chain. Throws if anything is invalid.
function replay(chain) {
  must(Array.isArray(chain) && chain.length, 'empty chain');
  const bad = inspect(chain).findIndex(r => r.errors.length);
  must(bad < 0, 'block ' + bad + ' failed integrity checks');
  const s = emptyState();
  // Apply the fixed, auditable premine committed in the genesis block.
  for (const [i, t] of chain[0].txs.entries()) {
    must(isGenesisAllocation(t, i), 'invalid genesis allocation');
    add(s, t.to, t.amount);
  }
  for (const b of chain.slice(1)) {
    add(s, b.txs[0].to, REWARD);
    for (const t of b.txs.slice(1)) applyTx(s, t, b.index);
  }
  return s;
}

// Demo tampering on a copy.
function tamper(chain, index, txIndex, amount, rehash) {
  const copy = structuredClone(chain);
  const t = copy[index]?.txs[txIndex];
  must(t, 'no such transaction');
  t.amount = amount;
  // rehash: the attacker recomputes this block's hashes but has not re-mined it.
  if (rehash) { const b = copy[index]; b.merkleRoot = merkleRoot(b.txs); b.hash = blockHash(b); }
  return copy;
}
function remine(chain) {
  const copy = structuredClone(chain);
  const first = inspect(copy).findIndex(r => r.errors.length);
  for (let i = Math.max(first, 1); first >= 0 && i < copy.length; i++) {
    copy[i].prevHash = copy[i - 1].hash;
    copy[i].merkleRoot = merkleRoot(copy[i].txs);
    mine(copy[i]);
  }
  return copy;
}

// Recovery policy for a connected demo network. The local node counts as one
// participant; offline peers are excluded. Recovery is blocked only when more
// than half of the connected nodes report an invalid chain.
function networkHealth(localValid, peers) {
  const online = peers.filter(p => p.online);
  const connected = 1 + online.length;
  const corrupted = (localValid ? 0 : 1) + online.filter(p => !p.valid).length;
  const healthy = connected - corrupted;
  const majorityCorrupt = corrupted > connected / 2;
  return { connected, corrupted, healthy, majorityCorrupt, canRecover: !localValid && !majorityCorrupt && healthy > 0 };
}

module.exports = { wallet, sign, txHash, merkleLevels, GENESIS, newBlock, replay, applyTx, settle, inspect, tamper, remine, networkHealth, REWARD, INITIAL_BALANCE, DEMO_USERS, VOTE_BLOCKS, PROOF_BLOCKS };
