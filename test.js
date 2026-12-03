const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./core');
const a = n => core.wallet(n).address;

function setup() {
  const chain = [core.GENESIS], nonces = {};
  const tx = (who, type, f = {}) => core.sign(who, type, f, (nonces[who] = (nonces[who] ?? -1) + 1));
  const block = (txs = [], miner = 'miner') => chain.push(core.newBlock(chain, txs, a(miner)));
  // Any wallet can create a charity directly; its creator is the beneficiary.
  block([], 'alice');
  block([], 'bob');
  block([tx('carol', 'CAMPAIGN', { data: { title: 'Helpers', goal: 60, deadline: 5, milestones: [40, 60] } })]);
  block([tx('alice', 'DONATE', { amount: 50, data: { id: 1 } }), tx('bob', 'DONATE', { amount: 20, data: { id: 1 } })]);
  block();
  block(); // block 6 is after the funding deadline, so the campaign becomes active
  return { chain, tx, block };
}
const proof = 'a'.repeat(64);

test('genesis gives every demo wallet 500 BTC before the first mined block', () => {
  const state = core.replay([core.GENESIS]);
  for (const name of core.DEMO_USERS) {
    assert.equal(state.balances.get(a(name)), 500, `${name} should start with 500 BTC`);
  }
  assert.equal(core.GENESIS.txs.length, core.DEMO_USERS.length);
});

test('the same wallet can donate multiple times and its voting weight is aggregated', () => {
  const chain = [core.GENESIS], nonces = {};
  const tx = (who, type, f = {}) => core.sign(who, type, f, (nonces[who] = (nonces[who] ?? -1) + 1));
  const block = (txs = [], miner = 'miner') => chain.push(core.newBlock(chain, txs, a(miner)));
  block([tx('carol', 'CAMPAIGN', { data: { title: 'Repeated donations', goal: 70, deadline: 8, milestones: [100] } })]);
  block([tx('alice', 'DONATE', { amount: 40, data: { id: 1 } })]);
  block([tx('alice', 'DONATE', { amount: 35, data: { id: 1 } })]);
  let campaign = core.replay(chain).campaigns.get(1);
  assert.equal(campaign.raised, 75);
  assert.equal(campaign.donors.size, 1);
  assert.equal(campaign.donors.get(a('alice')), 75);
  while (chain.length <= 9) block(); // Pass the funding deadline.
  block([tx('carol', 'PROOF', { data: { id: 1, proof: 'b'.repeat(64) } })]);
  block([tx('alice', 'VOTE', { data: { id: 1, yes: true } })]);
  campaign = core.replay(chain).campaigns.get(1);
  assert.equal(campaign.vote.yes, 75, 'the single YES vote should use the combined contribution as its weight');
});

test('any wallet can create a charity without beneficiary registration', () => {
  const chain = [core.GENESIS];
  const creatorTx = core.sign('dave', 'CAMPAIGN', {
    data: { title: 'Community meals', goal: 25, deadline: 5, milestones: [100] }
  }, 0);
  chain.push(core.newBlock(chain, [creatorTx], a('alice')));
  const state = core.replay(chain);
  const campaign = state.campaigns.get(1);
  assert.equal(campaign.owner, a('dave'));
  assert.equal(campaign.title, 'Community meals');
  assert.equal('beneficiaries' in state, false);
});

test('legacy admin registration is no longer a supported transaction', () => {
  const chain = [core.GENESIS];
  const registration = core.sign('dave', 'REGISTER', { data: { address: a('carol'), name: 'Helpers' } }, 0);
  chain.push(core.newBlock(chain, [registration], a('alice')));
  assert.throws(() => core.replay(chain), /unknown transaction type/);
});

test('only the campaign creator can release the entire balance after unanimous donor approval', () => {
  const { chain, tx, block } = setup();
  block([tx('carol', 'PROOF', { data: { id: 1, proof } })]);
  block([tx('alice', 'VOTE', { data: { id: 1, yes: true } }), tx('bob', 'VOTE', { data: { id: 1, yes: true } })]);
  // Dave is neither the campaign owner nor a donor; Carol created the campaign.
  block([tx('carol', 'RELEASE', { data: { id: 1 } })], 'carol');
  const s = core.replay(chain), c = s.campaigns.get(1);
  assert.equal(s.balances.get(a('carol')), core.INITIAL_BALANCE + 70 + core.REWARD); // release-block mining reward
  assert.equal(c.released, 70);
  assert.equal(c.status, 'completed');
});

test('a non-creator cannot release even after all donors approve', () => {
  const { chain, tx, block } = setup();
  block([tx('carol', 'PROOF', { data: { id: 1, proof } })]);
  block([tx('alice', 'VOTE', { data: { id: 1, yes: true } }), tx('bob', 'VOTE', { data: { id: 1, yes: true } })]);
  block([tx('dave', 'RELEASE', { data: { id: 1 } })], 'dave');
  assert.throws(() => core.replay(chain), /only the campaign creator can release funds/);
});

test('release without a passing unanimous vote is rejected', () => {
  const { chain, tx, block } = setup();
  block([tx('carol', 'PROOF', { data: { id: 1, proof } })]);
  block([tx('alice', 'VOTE', { data: { id: 1, yes: true } })]);
  block([tx('carol', 'RELEASE', { data: { id: 1 } })], 'carol');
  assert.throws(() => core.replay(chain), /all donors must approve/);
});


test('a non-unanimous vote expires even when a partial majority has voted yes', () => {
  const { chain, tx, block } = setup();
  block([tx('carol', 'PROOF', { data: { id: 1, proof } })]);
  // Alice's 50/70 contribution satisfies the old majority test, but Bob has not voted.
  block([tx('alice', 'VOTE', { data: { id: 1, yes: true } })]);
  const state = core.replay(chain);
  const campaign = state.campaigns.get(1);
  const end = campaign.vote.end;
  core.settle(campaign, end + 1);
  assert.equal(campaign.vote, null);
  assert.equal(campaign.rejections, 1);
  assert.equal(campaign.proofBy, end + core.PROOF_BLOCKS);
  assert.equal(campaign.status, 'active');
});

test('vote choice must be an explicit boolean', () => {
  const { chain, tx, block } = setup();
  block([tx('carol', 'PROOF', { data: { id: 1, proof } })]);
  block([tx('alice', 'VOTE', { data: { id: 1, yes: 'true' } })]);
  assert.throws(() => core.replay(chain), /vote must be yes or no/);
});

test('two rejected votes allow proportional refunds, once', () => {
  const { chain, tx, block } = setup();
  for (let n = 0; n < 2; n++) {
    block([tx('carol', 'PROOF', { data: { id: 1, proof } })]);
    block([tx('alice', 'VOTE', { data: { id: 1, yes: false } })]);
    for (let i = 0; i < core.VOTE_BLOCKS; i++) block();
  }
  block([tx('alice', 'REFUND', { data: { id: 1 } })]);
  assert.equal(core.replay(chain).balances.get(a('alice')), core.INITIAL_BALANCE + core.REWARD);
  block([tx('alice', 'REFUND', { data: { id: 1 } })]);
  assert.throws(() => core.replay(chain), /nothing to refund/);
});

test('tampering is detected, even after re-mining', () => {
  const { chain } = setup();
  const bad = core.tamper(chain, 4, 1, 999);
  assert.ok(core.inspect(bad)[4].errors.includes('Merkle root mismatch'));
  const linked = core.inspect(core.tamper(chain, 4, 1, 999, true));
  assert.ok(linked[5].errors.includes('previous-hash link broken'));
  const again = core.remine(bad);
  assert.deepEqual(core.inspect(again)[4].errors, ['invalid signature, genesis allocation, or reward']);
  assert.throws(() => core.replay(again));
  assert.doesNotThrow(() => core.replay(chain));
});


test('completed campaigns reset the fund-flow meter to a compact settled state', () => {
  const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
  assert.match(html, /const completedFlow = S\.campaigns\.filter\(c => c\.status === 'completed'\)/);
  assert.match(html, /No active locked funds\./);
  assert.match(html, /0 BTC locked/);
  assert.match(html, /flow-completed/);
  assert.match(html, /\.badge\.pending\{background:#eef1f6;color:#596579\}/);
});

test('mining notices clear when the polled chain confirms, drops, or completes their campaign', () => {
  const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
  assert.match(html, /confirmed\.has\(signature\) \|\| !pending\.has\(signature\)/);
  assert.match(html, /completed\.has\(meta\.campaignId\)/);
  assert.match(html, /if \(\$\('msg'\)\.dataset\.kind === 'mine' && !stillPendingHere\) say\(''\)/);
});


test('network recovery is allowed only while no more than half of connected nodes are corrupted', () => {
  const minority = core.networkHealth(false, [
    { online: true, valid: true }, { online: true, valid: true }
  ]);
  assert.equal(minority.connected, 3);
  assert.equal(minority.corrupted, 1);
  assert.equal(minority.majorityCorrupt, false);
  assert.equal(minority.canRecover, true);

  const exactlyHalf = core.networkHealth(false, [{ online: true, valid: true }]);
  assert.equal(exactlyHalf.connected, 2);
  assert.equal(exactlyHalf.corrupted, 1);
  assert.equal(exactlyHalf.majorityCorrupt, false);
  assert.equal(exactlyHalf.canRecover, true);

  const majority = core.networkHealth(false, [
    { online: true, valid: false }, { online: true, valid: true }
  ]);
  assert.equal(majority.corrupted, 2);
  assert.equal(majority.majorityCorrupt, true);
  assert.equal(majority.canRecover, false);
});

test('offline peers are excluded from the connected-node corruption majority', () => {
  const health = core.networkHealth(false, [
    { online: true, valid: true }, { online: false, valid: false }, { online: false, valid: false }
  ]);
  assert.equal(health.connected, 2);
  assert.equal(health.corrupted, 1);
  assert.equal(health.majorityCorrupt, false);
  assert.equal(health.canRecover, true);
});

test('Visualizer recovery actions use POST requests instead of GET', () => {
  const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
  assert.match(html, /api\('\/api\/remine', \{\}\)/);
  assert.match(html, /api\('\/api\/resync', \{\}\)/);
});

test('visualizer has no sandbox or remote-node tampering controls', () => {
  const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
  const node = fs.readFileSync(path.join(__dirname, 'node.js'), 'utf8');
  assert.doesNotMatch(html, /Tamper \(sandbox copy\)|Reset sandbox|id="sandbox"|id="reset"|id="xn"/i);
  assert.doesNotMatch(html, /api\('\/api\/remote'/);
  assert.match(html, /const selectable = isLocal && i > 0/);
  assert.match(html, /Peer blocks are display-only/);
  assert.match(html, /api\('\/api\/tamper'/);
  assert.match(html, /api\('\/api\/remine'/);
  assert.match(html, /More than 50% of connected nodes are corrupted/);
  assert.match(html, /nodeTamper'\)\.classList\.toggle\('hide', network\.majorityCorrupt\)/);
  assert.doesNotMatch(node, /'POST \/api\/sandbox'|'POST \/api\/remote'/);
  assert.match(node, /network recovery disabled/);
  assert.match(node, /'POST \/api\/remine'/);
});
