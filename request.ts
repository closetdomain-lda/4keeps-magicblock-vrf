/** Blitz Devnet only. One immutable S0 starter receipt per wallet. */
import {
  AccountRole, address, appendTransactionMessageInstructions, compileTransaction,
  createTransactionMessage, getAddressEncoder, getProgramDerivedAddress, getTransactionEncoder,
  pipe, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash,
  type Address, type Blockhash,
} from '@solana/kit';

const SYSTEM_PROGRAM='11111111111111111111111111111111';

export const PACK_PROGRAM = address('4VjNQeAYmsm8b3GpAuGP9AquhGc9sBCDuamoukvXsS1w');
const ORACLE = address('Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz');
const QUEUE = address('Cuj97ggrhhidhbu39TijNVqE74xvKJ69gDervRUXAxGh');
const SLOT_HASHES = address('SysvarS1otHashes111111111111111111111111111');
const REQUEST = [233,220,124,186,30,151,190,134];
const RECEIPT = [78,102,103,239,213,9,234,198];

export async function starterAddress(player: Address) {
  const [receipt] = await getProgramDerivedAddress({
    programAddress: PACK_PROGRAM, seeds:['s0-starter-v1',getAddressEncoder().encode(player)],
  });
  return receipt;
}

export async function requestStarterInstruction(player: Address) {
  const [identity] = await getProgramDerivedAddress({programAddress: PACK_PROGRAM,seeds:['identity']});
  return {
    programAddress: PACK_PROGRAM, data: Uint8Array.from(REQUEST),
    accounts: [
      {address: player, role:AccountRole.WRITABLE_SIGNER},
      {address: await starterAddress(player),role:AccountRole.WRITABLE},
      {address:QUEUE,role:AccountRole.WRITABLE},
      {address:identity,role:AccountRole.READONLY},
      {address:ORACLE,role:AccountRole.READONLY},
      {address:SLOT_HASHES,role:AccountRole.READONLY},
      {address:address(SYSTEM_PROGRAM),role:AccountRole.READONLY},
    ],
  } as const;
}

export async function starterTransaction(player:Address, lifetime:{blockhash:Blockhash;lastValidBlockHeight:bigint}){
  const instruction = await requestStarterInstruction(player);
  const message = pipe(
    createTransactionMessage({version:'legacy'}),
    draft=>setTransactionMessageFeePayer(player,draft),
    draft=>setTransactionMessageLifetimeUsingBlockhash(lifetime,draft),
    draft=>appendTransactionMessageInstructions([instruction],draft),
  );
  return new Uint8Array(getTransactionEncoder().encode(compileTransaction(message)));
}
