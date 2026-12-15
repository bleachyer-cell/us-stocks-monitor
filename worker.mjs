// Standalone OKX observer. Cloudflare Access Managed OAuth, verified JWT, read-only API.
const enc=new TextEncoder(),dec=new TextDecoder();
const paths=Object.freeze({
 get_balance:'/api/v5/account/balance',
 get_positions:'/api/v5/account/positions',
 get_funding_balance:'/api/v5/asset/balances',
 get_position_history:'/api/v5/account/positions-history?limit=30',
 get_risk:'/api/v5/account/account-position-risk',
 get_recent_fills:'/api/v5/trade/fills-history?limit=30'
});
const descriptions={get_balance:'Trading account equity, available balances and margin',get_positions:'Open positions, leverage, mark/entry prices, liquidation price and unrealized P&L',get_funding_balance:'Funding account balances',get_position_history:'Up to 30 recent closed position records',get_risk:'Account and position risk',get_recent_fills:'Up to 30 recent fills'};
const allowedFields=new Set('uTime cTime ts instType instId mgnMode posSide pos posCcy availPos avgPx markPx last liqPx lever upl uplRatio realizedPnl pnl pnlRatio fee fundingFee liqPenalty margin imr mmr mgnRatio notionalUsd deltaUsd totalEq adjEq isoEq availEq ordFroz eq eqUsd cashBal availBal frozenBal ccy bal disEqUsd stgyEq uplLiab liab borrowFroz interest twap spotInUseAmt spotIsoBal maxSpotInUseAmt spotCopyTradingEq spotBal spotUpl spotUplRatio spotAvgPx details balData posData closeAvgPx openAvgPx openMaxPos closeTotalPos closePnl closePnlRatio tradeId fillPx fillSz fillPnl fillFee fillFeeCcy side execType billId feeCcy fillTime'.split(' '));
function selectData(x){if(Array.isArray(x))return x.map(selectData);if(x&&typeof x==='object')return Object.fromEntries(Object.entries(x).filter(([k])=>allowedFields.has(k)).map(([k,v])=>[k,selectData(v)]));return x;}
const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store, private','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers});
function bytes(s){if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error('Malformed JWT');return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
const parse=s=>JSON.parse(dec.decode(bytes(s)));
let cache={issuer:'',expires:0,keys:[]};
async function authorized(req,env){
 try{
  if(!['ACCESS_TEAM_DOMAIN','ACCESS_AUD','ACCESS_ALLOWED_EMAIL'].every(k=>typeof env[k]==='string'&&env[k].trim()))return false;
  const issuer=env.ACCESS_TEAM_DOMAIN.trim().replace(/\/$/,'');
  if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/i.test(issuer))return false;
  const token=req.headers.get('Cf-Access-Jwt-Assertion');if(!token||token.length>16000)return false;
  const parts=token.split('.');if(parts.length!==3)return false;
  const [h,p,s]=parts,head=parse(h),claims=parse(p),now=Math.floor(Date.now()/1000),aud=Array.isArray(claims.aud)?claims.aud:[claims.aud];
  if(head.alg!=='RS256'||typeof head.kid!=='string'||head.crit||claims.iss!==issuer||!aud.includes(env.ACCESS_AUD.trim())||!Number.isFinite(claims.exp)||claims.exp<=now||(claims.nbf!==undefined&&(!Number.isFinite(claims.nbf)||claims.nbf>now+10))||(claims.iat!==undefined&&(!Number.isFinite(claims.iat)||claims.iat>now+10)))return false;
  if(typeof claims.email!=='string'||claims.email.toLowerCase()!==env.ACCESS_ALLOWED_EMAIL.trim().toLowerCase())return false;
  if(cache.issuer!==issuer||cache.expires<Date.now()||!cache.keys.some(k=>k.kid===head.kid)){
   const r=await fetch(issuer+'/cdn-cgi/access/certs',{redirect:'error',signal:AbortSignal.timeout(8000),cache:'no-store'});
   if(!r.ok)return false;const d=await r.json();if(!Array.isArray(d.keys))return false;cache={issuer,expires:Date.now()+300000,keys:d.keys};
  }
  const jwk=cache.keys.find(k=>k.kid===head.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256'));if(!jwk)return false;
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,bytes(s),enc.encode(h+'.'+p));
 }catch{return false;}
}
async function readOkx(env,path){
 if(!Object.values(paths).includes(path))throw Error('Request denied');
 if(!['OKX_API_KEY','OKX_SECRET_KEY','OKX_PASSPHRASE'].every(k=>typeof env[k]==='string'&&env[k]))throw Error('OKX secrets not configured');
 const host=env.OKX_API_HOST||'https://www.okx.com';
 if(!['https://www.okx.com','https://app.okx.com','https://us.okx.com','https://eea.okx.com','https://my.okx.com'].includes(host))throw Error('Unsupported OKX regional host');
 const timestamp=new Date().toISOString(),key=await crypto.subtle.importKey('raw',enc.encode(env.OKX_SECRET_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']),sig=new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(timestamp+'GET'+path)));
 let r;try{r=await fetch(host+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(12000),cache:'no-store',headers:{'OK-ACCESS-KEY':env.OKX_API_KEY,'OK-ACCESS-SIGN':btoa(String.fromCharCode(...sig)),'OK-ACCESS-TIMESTAMP':timestamp,'OK-ACCESS-PASSPHRASE':env.OKX_PASSPHRASE,Accept:'application/json'}});}catch{throw Error('OKX network request failed');}
 if(!r.ok)throw Error('OKX HTTP '+r.status);const d=await r.json();if(String(d.code)!=='0')throw Error('OKX API error '+String(d.code).replace(/[^0-9]/g,'').slice(0,10));if(!Array.isArray(d.data))throw Error('Unexpected OKX response');
 return {source:'OKX read-only account API',retrievedAt:new Date().toISOString(),data:selectData(d.data)};
}
const rpcError=(id,code,message)=>json({jsonrpc:'2.0',id:id??null,error:{code,message}});
export default {async fetch(req,env){
 const u=new URL(req.url);if(u.pathname!=='/mcp')return json({error:'Not found'},404);
 if(!await authorized(req,env))return json({error:'Unauthorized'},401);
 if(req.method!=='POST')return new Response(null,{status:405,headers:{...headers,allow:'POST'}});
 const origin=req.headers.get('Origin');if(origin&&origin!==u.origin&&origin!=='https://chatgpt.com'&&origin!=='https://chat.openai.com')return json({error:'Forbidden origin'},403);
 let msg;try{const body=await req.text();if(body.length>65536)return json({error:'Request too large'},413);msg=JSON.parse(body);}catch{return rpcError(null,-32700,'Parse error');}
 if(!msg||Array.isArray(msg)||msg.jsonrpc!=='2.0'||typeof msg.method!=='string')return rpcError(null,-32600,'Invalid request');
 if(!Object.hasOwn(msg,'id'))return new Response(null,{status:202,headers});
 const id=msg.id;let result;
 switch(msg.method){
 case 'initialize':result={protocolVersion:['2025-03-26','2025-06-18','2025-11-25'].includes(msg.params?.protocolVersion)?msg.params.protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'okx-observer',version:'1.0.0'}};break;
 case 'ping':result={};break;
 case 'tools/list':result={tools:Object.entries(descriptions).map(([name,description])=>({name,description,inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true}}))};break;
 case 'tools/call':{
 const name=msg.params?.name,args=msg.params?.arguments??{};if(!Object.hasOwn(paths,name)||!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length)return rpcError(id,-32602,'Unknown read-only tool or invalid arguments');
 try{result={content:[{type:'text',text:JSON.stringify(await readOkx(env,paths[name]))}]};}catch(e){const message=String(e?.message||'');result={isError:true,content:[{type:'text',text:/^(OKX (secrets not configured|network request failed|HTTP \d{3}|API error \d{0,10})|Unsupported OKX regional host|Unexpected OKX response)$/.test(message)?message:'Read request failed'}]};}break;}
 default:return rpcError(id,-32601,'Method not found');
 }
 return json({jsonrpc:'2.0',id,result});
}};
