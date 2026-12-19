// Independent replay of one public 4 Keeps S0 mint.
//   node verify.mjs          offline, saved receipt only
//   node verify.mjs --live   reads the same receipt from Solana Devnet
import { createHash, createHmac } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DEVNET_RPC = 'https://api.devnet.solana.com';
const RPC_TIMEOUT_MS = 15_000;

// Pinned here so that editing evidence.json cannot silently change what is verified.
const PINNED = Object.freeze({
  genesis: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG',
  program: '4VjNQeAYmsm8b3GpAuGP9AquhGc9sBCDuamoukvXsS1w',
  pda: '8VEboosnhZn35cpcYmeon3xSEMBvbJPpRjcNyPLrVQ9N',
  receipt:
    'TmZn79UJ6saUk+KWS4Mo6HjoiCawrI4sQa++ZWwwC0uzUcnreMXDoQEGsqgZ4VW6Yygd9FYOgRjXj347EagQz95G2m6EHCW+hQ==',
  sha256: '5a35ba0fab785655fc9839a643a56279ffadd5ec325c61ea242b64f7a7de09aa',
});

const DISCRIMINATOR = Buffer.from([78, 102, 103, 239, 213, 9, 234, 198]);
const RECEIPT_BYTES = 73;
const FULFILLED_OFFSET = 40;
const RANDOMNESS_OFFSET = 41;
const SLOTS = 5;
const PATTERNS = 1000;
const UINT32_RANGE = 2 ** 32;

const readJson = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const contract = readJson('./contract.json');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

/** Validates a fulfilled receipt and returns its 32 random bytes. */
function readRandomness(receiptBase64) {
  check(typeof receiptBase64 === 'string', 'malformed receipt: expected a base64 string');
  const bytes = Buffer.from(receiptBase64, 'base64');
  check(bytes.toString('base64') === receiptBase64, 'malformed receipt: not canonical base64');
  check(bytes.length === RECEIPT_BYTES, `malformed receipt: ${bytes.length} bytes, expected 73`);
  check(
    bytes.subarray(0, DISCRIMINATOR.length).equals(DISCRIMINATOR),
    'malformed receipt: wrong discriminator',
  );
  const fulfilled = bytes[FULFILLED_OFFSET];
  check(fulfilled !== 0, 'pending receipt: randomness is not fulfilled');
  check(fulfilled === 1, `malformed receipt: fulfilled byte is ${fulfilled}, expected 1`);
  return bytes.subarray(RANDOMNESS_OFFSET);
}

/** Returns int(n): unbiased integers in [0, n) from an HMAC-SHA256 counter stream. */
export function uniformInts(key, pda) {
  let counter = 0;
  let offset = 0;
  let block = Buffer.alloc(0);
  const nextWord = () => {
    if (offset === block.length) {
      block = createHmac('sha256', key).update(`mint|mint-0|${pda}|${counter}`, 'utf8').digest();
      counter += 1;
      offset = 0;
    }
    const word = block.readUInt32BE(offset);
    offset += 4;
    return word;
  };
  return (n) => {
    const limit = UINT32_RANGE - (UINT32_RANGE % n);
    let word = nextWord();
    while (word >= limit) word = nextWord();
    return word % n;
  };
}

function pickWeighted(int, items, weightOf) {
  let roll = int(items.reduce((sum, item) => sum + weightOf(item), 0));
  return items.find((item) => (roll -= weightOf(item)) < 0);
}

/** Derives the five cards, in slot order, from a fulfilled receipt and its address. */
export function draw(receiptBase64, pda) {
  const key = readRandomness(receiptBase64);
  check(typeof pda === 'string' && pda.length > 0, 'receipt address must be a non-empty string');
  const int = uniformInts(key, pda);

  return Array.from({ length: SLOTS }, () => {
    const rarity = pickWeighted(int, contract.rarities, (name) => contract.odds[name]);
    const designs = contract.designs.filter((design) => design.rarity === rarity);
    const { number, wear: range } = designs[int(designs.length)];
    // Each tier ends just before the next begins; keep only those overlapping the design.
    const spans = contract.tiers
      .map(({ from, weight }, index, tiers) => ({
        weight,
        min: Math.max(from, range.min),
        max: Math.min((tiers[index + 1]?.from ?? Infinity) - 1, range.max),
      }))
      .filter(({ min, max }) => min <= max);
    const span = pickWeighted(int, spans, ({ weight }) => weight);
    const wear = span.min + int(span.max - span.min + 1);
    return { number, rarity, wear, pattern: int(PATTERNS) };
  });
}

/** SHA-256 of the compact JSON card array (keys: number, rarity, wear, pattern). */
export function hashCards(cards) {
  return createHash('sha256').update(JSON.stringify(cards), 'utf8').digest('hex');
}

function replay(receipt, evidence, source) {
  const cards = draw(receipt, PINNED.pda);
  const sha256 = hashCards(cards);
  check(receipt === PINNED.receipt, `${source} receipt bytes differ from the pinned receipt`);
  check(
    JSON.stringify(cards) === JSON.stringify(evidence.proof.cards),
    `replayed cards differ from evidence.json: ${JSON.stringify(cards)}`,
  );
  check(sha256 === PINNED.sha256, `card SHA-256 is ${sha256}, expected ${PINNED.sha256}`);
  return { cards, sha256 };
}

/** Replays the saved receipt. Makes no network request. */
export function verifyOffline(evidence = readJson('./evidence.json')) {
  const { genesis, program, pda } = evidence.proof;
  check(genesis === PINNED.genesis, 'saved genesis hash differs from the pinned Devnet genesis');
  check(program === PINNED.program, 'saved program differs from the pinned program');
  check(pda === PINNED.pda, 'saved receipt address differs from the pinned address');
  return replay(evidence.receiptData, evidence, 'saved');
}

async function rpc(fetchImpl, method, params) {
  const response = await fetchImpl(DEVNET_RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    redirect: 'error',
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  check(response.ok, `${method} failed: HTTP ${response.status}`);
  const { error, result } = await response.json();
  check(!error, `${method} failed: ${error?.message}`);
  return result;
}

/** Checks the saved receipt, then reads the pinned account from Devnet and replays that. */
export async function verifyLive(fetchImpl = fetch, evidence = readJson('./evidence.json')) {
  verifyOffline(evidence);
  const genesis = await rpc(fetchImpl, 'getGenesisHash', []);
  check(genesis === PINNED.genesis, `RPC genesis hash is ${genesis}, not Solana Devnet`);

  const account = await rpc(fetchImpl, 'getAccountInfo', [
    PINNED.pda,
    { encoding: 'base64', commitment: 'finalized' },
  ]);
  check(account?.value, `receipt account ${PINNED.pda} was not found on Devnet`);
  const { owner, data } = account.value;
  check(owner === PINNED.program, `receipt owner is ${owner}, expected ${PINNED.program}`);
  check(Array.isArray(data) && data[1] === 'base64', 'RPC did not return base64 account data');
  return { ...replay(data[0], evidence, 'live'), slot: account.context.slot };
}

function formatReport({ cards, sha256, slot }, live) {
  const source = live
    ? `LIVE: receipt read from Solana Devnet at finalized slot ${slot}; genesis, owner and bytes match`
    : 'OFFLINE: saved receipt from evidence.json; no network, on-chain state not checked';
  return [
    '4 Keeps S0 replay',
    source,
    `Receipt ${PINNED.pda}`,
    ...cards.map(
      ({ number, rarity, wear, pattern }, index) =>
        `  ${index + 1}. design #${number}  ${rarity}  wear ${wear}  pattern ${pattern}`,
    ),
    `SHA-256 ${sha256}`,
    'PASS: the five cards and their hash match the expected result',
    'Scope: card derivation under the rules in contract.json. The receipt randomness is taken as',
    'given; this tool does not cryptographically verify the VRF proof.',
    '',
  ].join('\n');
}

async function main(args) {
  const live = args.length === 1 && args[0] === '--live';
  if (args.length > 0 && !live) {
    process.stderr.write('Usage: node verify.mjs [--live]\n');
    process.exitCode = 2;
    return;
  }
  try {
    const result = live ? await verifyLive() : verifyOffline();
    process.stdout.write(formatReport(result, live));
  } catch (error) {
    const cause = error.cause?.code ? ` (${error.cause.code})` : '';
    process.stderr.write(`FAIL (${live ? 'LIVE' : 'OFFLINE'}): ${error.message}${cause}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await main(process.argv.slice(2));
}
