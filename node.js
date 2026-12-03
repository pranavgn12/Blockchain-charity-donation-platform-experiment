// One blockchain node: REST API, peer sync and the web interface on a single port.
const http = require('http'), fs = require('fs'), path = require('path');
const core = require('./core');

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const PORT = Number(arg('port', 3001)) || 3001;
const DIR = arg('data', path.join(__dirname, 'data', 'node' + PORT));
const PEERS = String(arg('peers', '3001,3002,3003') || '').split(',').map(Number).filter(p => p && p !== PORT);
const FILE = path.join(DIR, 'chain.json');

fs.mkdirSync(DIR, { recursive: true });
let chain = [core.GENESIS], pool = [], tampered = false, loadWarning = '';
try {
  const loaded = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const safeShape = Array.isArray(loaded) && loaded.length > 0 && loaded.every(b =>
    b && typeof b === 'object' && Array.isArray(b.txs) && b.txs.every(t => t && typeof t === 'object') &&
    typeof b.hash === 'string' && typeof b.prevHash === 'string' && typeof b.merkleRoot === 'string');
  if (safeShape) chain = loaded;
  else loadWarning = 'stored chain has an invalid structure; resync required';
} catch (e) {
  if (e.code !== 'ENOENT') loadWarning = 'stored chain could not be read; resync required';
}
const save = () => {
  const temp = FILE + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(chain));
  fs.renameSync(temp, FILE);
};
const isValid = c => { try { core.replay(c); return true; } catch { return false; } };
let valid = !loadWarning && isValid(chain);
tampered = !valid;
if (!valid && !loadWarning) loadWarning = 'stored chain failed validation; resync required';

// State after the chain plus the pending transactions that still apply.
function pending(extra) {
  let s = core.replay(chain);
  const ok = [];
  for (const t of [...pool, ...(extra ? [extra] : [])]) {
    const trial = structuredClone(s);
    try { core.applyTx(trial, t, chain.length); s = trial; ok.push(t); }
    catch (e) { if (t === extra) throw e; }
  }
  return { state: s, ok };
}

const call = (port, url, data) => fetch(`http://127.0.0.1:${port}${url}`, {
  method: data ? 'POST' : 'GET', headers: { 'content-type': 'application/json' },
  body: data && JSON.stringify(data), signal: AbortSignal.timeout(1500) }).then(r => r.json());

function addTx(t) {
  if (!valid) throw new Error('this node is tampered; resync first');
  if (pool.some(p => p.signature === t.signature)) return false;
  pool = pending(t).ok;
  return true;
}
// Take a longer valid chain, or any valid chain if ours is broken.
function consider(other) {
  if (!Array.isArray(other) || !other.length || !isValid(other)) return false;
  if (valid) {
    if (other.length < chain.length) return false;
    // Equal-work forks use a deterministic tip-hash tie-break so peers converge.
    if (other.length === chain.length && other.at(-1).hash >= chain.at(-1).hash) return false;
  }
  chain = other; valid = true; tampered = false; save();
  pool = pending().ok;
  return true;
}

let peers = [], peerChains = {};
async function sync() {
  peers = await Promise.all(PEERS.map(async port => {
    try {
      const p = await call(port, '/api/head');
      peerChains[port] = (await call(port, '/api/chain')).chain;
      if (!tampered && p.valid && p.height >= chain.length - 1) consider((await call(port, '/api/chain')).chain);
      if (!tampered && valid) {
        const { pool: theirs } = await call(port, '/api/chain');
        for (const t of theirs) try { addTx(t); } catch {}
      }
      return { port, online: true, ...p };
    } catch { return { port, online: false }; }
  }));
}

function status() {
  if (!valid) return 'Invalid';
  const online = peers.filter(p => p.online && p.valid);
  if (!online.length) return 'No peers';
  if (online.some(p => p.height > chain.length - 1)) return 'Behind';
  if (online.some(p => p.height === chain.length - 1 && p.hash !== chain.at(-1).hash)) return 'Forked';
  return 'In sync';
}

function view() {
  let s = null;
  if (valid) s = pending().state;
  const confirmed = valid ? core.replay(chain) : null;
  const names = {};
  for (const n of ['alice', 'bob', 'carol', 'dave']) names[core.wallet(n).address] = n;
  const campaigns = confirmed ? [...confirmed.campaigns.values()].map(c => {
    core.settle(c, chain.length);
    return { ...c, donors: [...c.donors], refunded: [...c.refunded], vote: c.vote && { ...c.vote, voters: [...c.vote.voters] } };
  }) : [];
  return {
    port: PORT, status: status(), tampered, warning: loadWarning, height: chain.length - 1, chain, report: core.inspect(chain), pool, peers,
    network: core.networkHealth(valid, peers),
    others: peers.filter(p => p.online && peerChains[p.port]).map(p => ({ port: p.port, chain: peerChains[p.port], report: core.inspect(peerChains[p.port]) })), names, campaigns,
    pendingCampaigns: s ? [...s.campaigns.values()].filter(c => c.id > confirmed.campaigns.size).map(c => ({ title: c.title, owner: c.owner, goal: c.goal })) : [],
    balances: Object.entries(names).map(([a, n]) => [n, confirmed ? confirmed.balances.get(a) || 0 : 0])
  };
}

const routes = {
  'GET /api/state': () => view(),
  'GET /api/head': () => ({ height: chain.length - 1, hash: chain.at(-1).hash, valid, warning: loadWarning }),
  'GET /api/chain': () => ({ chain, pool }),
  'POST /api/send': async b => {
    if (!valid) throw new Error('this node is tampered; resync first');
    const from = core.wallet(String(b.wallet)).address;
    const nonce = pending().state.nonces.get(from) || 0;
    const t = core.sign(String(b.wallet), b.type, b, nonce);
    addTx(t);
    await Promise.all(PEERS.map(p => call(p, '/api/tx', t).catch(() => {})));
    return { ok: true, signature: t.signature };
  },
  'POST /api/tx': t => ({ ok: addTx(t) }),
  'POST /api/mine': b => {
    if (!valid) throw new Error('this node is tampered; resync first');
    const start = Date.now();
    const ok = pending().ok, dropped = pool.length - ok.length;
    const block = core.newBlock(chain, ok, core.wallet(String(b.wallet)).address);
    chain.push(block); pool = []; save();
    for (const p of PEERS) call(p, '/api/blocks', { chain }).catch(() => {});
    return { index: block.index, dropped, attempts: block.nonce + 1, ms: Date.now() - start };
  },
  'POST /api/blocks': b => ({ ok: !tampered && consider(b.chain) }),
  'POST /api/tamper': b => {
    const index = Number(b.index), tx = Number(b.tx), amount = Number(b.amount);
    if (!Number.isInteger(index) || index < 1 || index >= chain.length) throw new Error('select a non-genesis block on this node');
    if (!Number.isInteger(tx) || tx < 0 || tx >= (chain[index]?.txs?.length ?? 0)) throw new Error('select a transaction in the selected block');
    if (!Number.isFinite(amount) || amount < 0) throw new Error('tampered amount must be zero or greater');
    chain = core.tamper(chain, index, tx, amount);
    valid = isValid(chain); tampered = !valid; pool = []; loadWarning = valid ? '' : 'local chain was deliberately tampered'; save();
    return { ok: true, port: PORT, valid, index };
  },
  'POST /api/remine': () => {
    chain = core.remine(chain);
    valid = isValid(chain); tampered = !valid;
    loadWarning = valid ? '' : 'hashes re-mined; altered transaction data still fails validation';
    pool = valid ? pending().ok : []; save();
    return { ok: true, valid, height: chain.length - 1, report: core.inspect(chain) };
  },
  'POST /api/resync': async () => {
    await sync();
    const health = core.networkHealth(valid, peers);
    if (health.majorityCorrupt) {
      throw new Error(`network recovery disabled: ${health.corrupted} of ${health.connected} connected nodes are corrupted (more than 50%). Re-mine this node's chain instead.`);
    }
    if (valid) return { unchanged: true, height: chain.length - 1 };
    let best = null;
    for (const p of PEERS) {
      try {
        const other = (await call(p, '/api/chain')).chain;
        if (isValid(other) && (!best || other.length > best.chain.length ||
            (other.length === best.chain.length && other.at(-1).hash < best.chain.at(-1).hash)))
          best = { port: p, chain: other };
      } catch {}
    }
    if (!best) throw new Error('no peer with a valid chain is online');
    const isBetter = !valid || best.chain.length > chain.length ||
      (best.chain.length === chain.length && best.chain.at(-1).hash < chain.at(-1).hash);
    if (!isBetter) return { from: best.port, unchanged: true, height: chain.length - 1 };
    chain = best.chain; valid = true; tampered = false; loadWarning = ''; pool = []; save();
    return { from: best.port, unchanged: false, height: chain.length - 1 };
  }
};

http.createServer((req, res) => {
  const send = (code, data, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
  // Reject other hosts and non-JSON posts so outside web pages cannot drive the node.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return send(403, { error: 'forbidden host' });
  if (req.method === 'GET' && req.url === '/') return send(200, fs.readFileSync(path.join(__dirname, 'public', 'index.html')), 'text/html; charset=utf-8');
  const route = routes[`${req.method} ${req.url}`];
  if (!route) return send(404, { error: 'not found' });
  if (req.method === 'POST' && req.headers['content-type'] !== 'application/json') return send(415, { error: 'JSON only' });
  let raw = '';
  req.on('data', d => { raw += d; if (raw.length > 5e6) req.destroy(); });
  req.on('end', async () => {
    try { send(200, await route(raw ? JSON.parse(raw) : {})); }
    catch (e) { send(400, { error: e.message }); }
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Node running at http://localhost:${PORT}`);
  // Keep peer heads synchronized quickly so mining in another tab/node is reflected without manual refresh.
  const loop = () => sync().finally(() => setTimeout(loop, 1000));
  loop();
});
