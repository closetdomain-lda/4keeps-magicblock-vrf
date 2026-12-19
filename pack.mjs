// Read any S0 receipt from the pinned Devnet program. No wallet or local secrets.
import {draw,hashCards} from './verify.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const program='4VjNQeAYmsm8b3GpAuGP9AquhGc9sBCDuamoukvXsS1w';
const endpoint='https://api.devnet.solana.com';
const config=readFileSync(new URL('./contract.json',import.meta.url));
const [receipt,expected,...extra]=process.argv.slice(2);
async function rpc(method,params=[]){
  const res=await fetch(endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('Devnet HTTP '+res.status);
  const x=await res.json();
  if(x.id!==1||x.error)throw Error('Devnet RPC unavailable');
  return x.result;
}
try{
  if(!receipt||!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(receipt)||extra.length||
    (expected!==undefined&&!/^[a-f0-9]{64}$/.test(expected)))throw Error('Usage: node pack.mjs RECEIPT_PDA [EXPECTED_SHA256]');
  if(createHash('sha256').update(config).digest('hex')!=='b2c1d392de4a0c47c54bf2f1d919cf201c41101719940e97b3c20bfa1a71223e')throw Error('S0 contract data changed');
  if(await rpc('getGenesisHash')!=='EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG')throw Error('Unexpected network');
  const account=await rpc('getAccountInfo',[receipt,{commitment:'finalized',encoding:'base64'}]);
  const a=account.value;
  if(!a||a.executable||a.owner!==program||a.data?.[1]!=='base64')throw Error('No matching finalized S0 receipt');
  const cards=draw(a.data[0],receipt);
  const hash=hashCards(cards);
  console.log('Finalized Devnet read at slot',account.context.slot);
  console.table(cards);
  console.log('SHA-256',hash);
  if(expected!==undefined){
    if(hash!==expected)throw Error('Result does not match');
    console.log('All five results match the provided digest.');
  }
}catch(e){console.error(e.message);process.exitCode=1}
