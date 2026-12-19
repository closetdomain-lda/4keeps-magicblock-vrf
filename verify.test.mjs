// Run with: node --test   (no network access; Devnet responses are simulated)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { draw, hashCards, uniformInts, verifyLive, verifyOffline } from './verify.mjs';

const readJson = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const evidence = readJson('./evidence.json');
const contract = readJson('./contract.json');
const { pda, program, genesis, cards } = evidence.proof;
const receipt = evidence.receiptData;
const bytes = Buffer.from(receipt, 'base64');
const EXPECTED_SHA256 = '5a35ba0fab785655fc9839a643a56279ffadd5ec325c61ea242b64f7a7de09aa';

function withByte(offset, value) {
  const copy = Buffer.from(bytes);
  copy[offset] = value;
  return copy.toString('base64');
}
const flip = (offset) => withByte(offset, bytes[offset] ^ 1);

function simulateDevnet({ genesisHash = genesis, account = {}, response = {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, { body }) => {
    const { method, params } = JSON.parse(body);
    calls.push({ url, method, params });
    const value = account && { owner: program, data: [receipt, 'base64'], ...account };
    const result = method === 'getGenesisHash' ? genesisHash : { context: { slot: 7 }, value };
    return { ok: true, status: 200, json: async () => ({ result }), ...response };
  };
  return { fetchImpl, calls };
}

test('the saved receipt reproduces the published cards and hash', () => {
  const result = draw(receipt, pda);
  assert.deepEqual(result, cards);
  for (const card of result) {
    assert.deepEqual(Object.keys(card), ['number', 'rarity', 'wear', 'pattern']);
  }
  assert.equal(hashCards(result), EXPECTED_SHA256);
  assert.deepEqual(verifyOffline(), { cards, sha256: EXPECTED_SHA256 });
});

test('sampling rejects biased words and advances across HMAC blocks', () => {
  const key = bytes.subarray(41);
  const words = [0, 1, 2, 3].flatMap((counter) => {
    const block = createHmac('sha256', key).update(`mint|mint-0|${pda}|${counter}`).digest();
    return Array.from({ length: 8 }, (_, index) => block.readUInt32BE(index * 4));
  });
  const rawInt = uniformInts(key, pda);
  assert.deepEqual(
    words.map(() => rawInt(2 ** 32)),
    words,
  );

  // For n = 2^31 + 1 the rejection limit is also n, so about half the words are rejected.
  const n = 2 ** 31 + 1;
  const accepted = words.filter((word) => word < n);
  assert.ok(accepted.length > 0 && accepted.length < words.length);
  const int = uniformInts(key, pda);
  assert.deepEqual(
    accepted.map(() => int(n)),
    accepted,
  );
});

test('every drawn card respects the contract', () => {
  const designs = new Map(contract.designs.map((design) => [design.number, design]));
  for (let seed = 0; seed < 500; seed += 1) {
    const copy = Buffer.from(bytes);
    createHash('sha256').update(String(seed)).digest().copy(copy, 41);
    const result = draw(copy.toString('base64'), pda);
    assert.equal(result.length, 5);
    for (const { number, rarity, wear, pattern } of result) {
      const design = designs.get(number);
      assert.equal(rarity, design.rarity);
      assert.ok(Number.isInteger(wear) && wear >= design.wear.min && wear <= design.wear.max);
      assert.ok(Number.isInteger(pattern) && pattern >= 0 && pattern < 1000);
    }
  }
});

test('changing any randomness byte or the address changes the draw', () => {
  for (let offset = 41; offset < 73; offset += 1) {
    assert.notDeepEqual(draw(flip(offset), pda), cards, `byte ${offset}`);
  }
  assert.notDeepEqual(draw(receipt, program), cards);
});

test('malformed receipts are rejected', () => {
  for (const value of [undefined, null, 73, bytes]) {
    assert.throws(() => draw(value, pda), /expected a base64 string/);
  }
  for (const value of ['not base64!', `${receipt}\n`, receipt.slice(0, -2)]) {
    assert.throws(() => draw(value, pda), /not canonical base64/);
  }
  const tooLong = Buffer.concat([bytes, Buffer.alloc(1)]);
  for (const value of [Buffer.alloc(0), bytes.subarray(0, 72), tooLong]) {
    assert.throws(() => draw(value.toString('base64'), pda), /expected 73/);
  }
  for (let offset = 0; offset < 8; offset += 1) {
    assert.throws(() => draw(flip(offset), pda), /wrong discriminator/);
  }
  for (const value of [2, 255]) {
    assert.throws(() => draw(withByte(40, value), pda), /fulfilled byte/);
  }
  assert.throws(() => draw(receipt, ''), /address/);
  assert.throws(() => draw(receipt, undefined), /address/);
});

test('pending receipts are rejected', () => {
  assert.throws(() => draw(withByte(40, 0), pda), /pending receipt/);
});

test('offline verification rejects tampered evidence', () => {
  const withProof = (change) => ({ ...evidence, proof: { ...evidence.proof, ...change } });
  const otherCards = [{ ...cards[0], pattern: cards[0].pattern + 1 }, ...cards.slice(1)];
  // Byte 20 does not feed the draw, so only the pinned receipt comparison can catch it.
  for (const offset of [20, 50]) {
    const tampered = { ...evidence, receiptData: flip(offset) };
    assert.throws(() => verifyOffline(tampered), /saved receipt bytes differ/);
  }
  assert.throws(() => verifyOffline(withProof({ cards: otherCards })), /cards differ/);
  assert.throws(() => verifyOffline(withProof({ pda: program })), /pinned address/);
  assert.throws(() => verifyOffline(withProof({ program: pda })), /pinned program/);
  assert.throws(() => verifyOffline(withProof({ genesis: pda })), /pinned Devnet genesis/);
});

test('live verification reads only the genesis hash and the pinned account', async () => {
  const { fetchImpl, calls } = simulateDevnet();
  assert.deepEqual(await verifyLive(fetchImpl), { cards, sha256: EXPECTED_SHA256, slot: 7 });
  const url = 'https://api.devnet.solana.com';
  assert.deepEqual(calls, [
    { url, method: 'getGenesisHash', params: [] },
    {
      url,
      method: 'getAccountInfo',
      params: [pda, { encoding: 'base64', commitment: 'finalized' }],
    },
  ]);
});

test('live verification rejects mismatched or failed responses', async () => {
  const rpcError = { json: async () => ({ error: { message: 'node is behind' } }) };
  const cases = [
    [{ genesisHash: pda }, /not Solana Devnet/],
    [{ account: null }, /was not found/],
    [{ account: { owner: pda } }, /receipt owner/],
    [{ account: { data: [receipt, 'base58'] } }, /did not return base64/],
    [{ account: { data: [flip(20), 'base64'] } }, /live receipt bytes differ/],
    [{ account: { data: [withByte(40, 0), 'base64'] } }, /pending receipt/],
    [{ response: { ok: false, status: 429 } }, /HTTP 429/],
    [{ response: rpcError }, /node is behind/],
  ];
  for (const [options, expected] of cases) {
    await assert.rejects(verifyLive(simulateDevnet(options).fetchImpl), expected);
  }
});

test('the command line labels offline results and rejects unknown options', () => {
  const script = fileURLToPath(new URL('./verify.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

  const offline = run();
  assert.equal(offline.status, 0, offline.stderr);
  assert.match(offline.stdout, /^OFFLINE: .*on-chain state not checked$/m);
  assert.doesNotMatch(offline.stdout, /LIVE/);
  assert.match(offline.stdout, /does not cryptographically verify the VRF proof/);
  assert.ok(offline.stdout.includes(EXPECTED_SHA256));

  const unknown = run('--unknown');
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Usage/);
});
