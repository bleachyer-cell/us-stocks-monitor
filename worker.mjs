// Standalone OKX observer. Cloudflare OAuth Provider, private owner approval, read-only API.
import { OAuthProvider } from '@cloudflare/workers-oauth-provider';
const enc=new TextEncoder(),dec=new TextDecoder();
const paths=Object.freeze({
 get_balance:'/api/v5/account/balance',
 get_positions:'/api/v5/account/positions',
 get_funding_balance:'/api/v5/asset/balances',
 get_position_history:'/api/v5/account/positions-history?limit=30',
 get_risk:'/api/v5/account/account-position-risk',
 get_recent_fills:'/api/v5/trade/fills-history?instType=SWAP&limit=30'
});
const descriptions={get_balance:'Trading account equity, available balances and margin',get_positions:'Open positions, leverage, mark/entry prices, liquidation price and unrealized P&L',get_funding_balance:'Funding account balances',get_position_history:'Up to 30 recent closed position records',get_risk:'Account and position risk',get_recent_fills:'Up to 30 recent perpetual swap fills in the past 3 months'};
const allowedFields=new Set('uTime cTime ts instType instId mgnMode posSide pos posCcy availPos avgPx markPx last liqPx lever upl uplRatio realizedPnl pnl pnlRatio fee fundingFee liqPenalty margin imr mmr mgnRatio notionalUsd deltaUsd totalEq adjEq isoEq availEq ordFroz eq eqUsd cashBal availBal frozenBal ccy bal disEqUsd stgyEq uplLiab liab borrowFroz interest twap spotInUseAmt spotIsoBal maxSpotInUseAmt spotCopyTradingEq spotBal spotUpl spotUplRatio spotAvgPx details balData posData closeAvgPx openAvgPx openMaxPos closeTotalPos closePnl closePnlRatio tradeId fillPx fillSz fillPnl fillFee fillFeeCcy side execType billId feeCcy fillTime'.split(' '));
function selectData(x){if(Array.isArray(x))return x.map(selectData);if(x&&typeof x==='object')return Object.fromEntries(Object.entries(x).filter(([k])=>allowedFields.has(k)).map(([k,v])=>[k,selectData(v)]));return x;}
const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store, private','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers});
async function readOkx(env,path){
 if(!Object.values(paths).includes(path))throw Error('Request denied');
 if(!['OKX_API_KEY','OKX_SECRET_KEY','OKX_PASSPHRASE'].every(k=>typeof env[k]==='string'&&env[k]))throw Error('OKX secrets not configured');
 const host=env.OKX_API_HOST||'https://openapi.okx.com';
 if(!['https://openapi.okx.com','https://www.okx.com','https://us.okx.com','https://eea.okx.com','https://tr.okx.com'].includes(host))throw Error('Unsupported OKX regional host');
 const timestamp=new Date().toISOString(),key=await crypto.subtle.importKey('raw',enc.encode(env.OKX_SECRET_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']),sig=new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(timestamp+'GET'+path)));
 let r;try{r=await fetch(host+path,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(12000),cache:'no-store',headers:{'OK-ACCESS-KEY':env.OKX_API_KEY,'OK-ACCESS-SIGN':btoa(String.fromCharCode(...sig)),'OK-ACCESS-TIMESTAMP':timestamp,'OK-ACCESS-PASSPHRASE':env.OKX_PASSPHRASE,Accept:'application/json'}});}catch(e){const m=String(e?.message||'');const reason=/redirect/i.test(m)?'redirect-mode':/cache/i.test(m)?'cache-mode':/timeout|aborted/i.test(m)?'timeout':/dns|resolve/i.test(m)?'dns':/tls|certificate/i.test(m)?'tls':'transport';throw Error('OKX network request failed '+reason);}
 if(r.status>=300&&r.status<400)throw Error('OKX redirect refused');
 if(!r.ok)throw Error('OKX HTTP '+r.status);const d=await r.json();if(String(d.code)!=='0')throw Error('OKX API error '+String(d.code).replace(/[^0-9]/g,'').slice(0,10));if(!Array.isArray(d.data))throw Error('Unexpected OKX response');
 return {source:'OKX read-only account API',retrievedAt:new Date().toISOString(),data:selectData(d.data)};
}
const rpcError=(id,code,message)=>json({jsonrpc:'2.0',id:id??null,error:{code,message}});
const apiHandler = {async fetch(req,env,ctx){
 const u=new URL(req.url);if(u.pathname!=='/mcp')return json({error:'Not found'},404);
 if(!configured(env) || !ctx?.auth?.scope?.includes(SCOPE) || !ctx?.props?.ownerProof || !equal(ctx.props.ownerProof,await ownerProof(env)))return unauthorized();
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
 try{result={content:[{type:'text',text:JSON.stringify(await readOkx(env,paths[name]))}]};}catch(e){const message=String(e?.message||'');result={isError:true,content:[{type:'text',text:/^(OKX (secrets not configured|network request failed (?:redirect-mode|cache-mode|timeout|dns|tls|transport)|redirect refused|HTTP \d{3}|API error \d{0,10})|Unsupported OKX regional host|Unexpected OKX response)$/.test(message)?message:'Read request failed'}]};}break;}
 default:return rpcError(id,-32601,'Method not found');
 }
 return json({jsonrpc:'2.0',id,result});
}};


const BASE='https://okx-observer.bleachyer.workers.dev', RESOURCE=BASE+'/mcp', SCOPE='okx.read';
const DEFAULT_CLIENT='https://chatgpt.com/oauth/client.json', DEFAULT_REDIRECT='https://chatgpt.com/connector_platform_oauth_redirect';
const challenge='Bearer resource_metadata="'+BASE+'/.well-known/oauth-protected-resource/mcp", scope="'+SCOPE+'"';
function unauthorized(){return new Response(JSON.stringify({error:'Unauthorized'}),{status:401,headers:{...headers,'WWW-Authenticate':challenge}});}
function equal(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;}
async function digest(v){const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(v)));return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
async function ownerProof(env){return digest('okx-observer-owner-v1:'+env.OWNER_AUTH_SECRET);}
function configured(env){return typeof env.OWNER_AUTH_SECRET==='string'&&env.OWNER_AUTH_SECRET.length>=32&&env.OWNER_AUTH_SECRET.length<=256&&!!env.OAUTH_KV;}
function trusted(a,env){
 const client=env.CHATGPT_CLIENT_ID||DEFAULT_CLIENT, redirect=env.CHATGPT_REDIRECT_URI||DEFAULT_REDIRECT;
 if(!/^https:\/\/chatgpt\.com\/oauth\/(?:[A-Za-z0-9_-]+\/)?client\.json$/.test(client)||!/^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[A-Za-z0-9_-]+)$/.test(redirect))return false;
 return a.clientId===client&&a.redirectUri===redirect&&a.responseType==='code'&&a.codeChallengeMethod==='S256'&&a.resource===RESOURCE&&a.scope.every(x=>x===SCOPE);
}
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
function page(msg,status=400){return new Response(msg,{status,headers:{...headers,'content-type':'text/plain; charset=utf-8','content-security-policy':"default-src 'none'; frame-ancestors 'none'",'x-frame-options':'DENY'}});}
const defaultHandler={async fetch(req,env){
 const u=new URL(req.url);if(u.pathname==='/mcp')return unauthorized();
 if(u.pathname!=='/authorize')return page('Not found',404);
 if(!configured(env))return page('Authorization is not configured',503);
 const oauth=env.OAUTH_PROVIDER;
 let stage='request';
 try{
  if(req.method==='GET'){
   const allowed=env.CHATGPT_CLIENT_ID||DEFAULT_CLIENT;
   if(u.searchParams.get('client_id')!==allowed)return page('Unapproved OAuth client',403);
   stage='request-validation';
   const a=await oauth.parseAuthRequest(req);
   if(!trusted(a,env))return page('Unapproved authorization request',403);
   stage='consent-start';
   const consent=await oauth.beginConsent(a);
   const hd=new Headers(consent.headers);hd.set('content-type','text/html; charset=utf-8');hd.set('cache-control','no-store');hd.set('referrer-policy','same-origin');hd.set('content-security-policy',"default-src 'none'; frame-ancestors 'none'; form-action 'self' https://chatgpt.com; base-uri 'none'");hd.set('x-frame-options','DENY');
   return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OKX 观测者授权</title><h1>OKX 观测者</h1><p>仅在你刚从 ChatGPT 发起连接时继续。授权 ChatGPT 读取欧易账户数据，不能交易或提现。授权回调域名：chatgpt.com。</p><form method="post" action="/authorize"><input type="hidden" name="handle" value="'+esc(consent.handle)+'"><label>独立观测者授权密码 <input type="password" name="owner_secret" required maxlength="256" autocomplete="off"></label><p>不要输入欧易登录密码或 API 密钥。</p><button name="decision" value="approve">确认只读授权</button><button name="decision" value="deny" formnovalidate>拒绝</button></form></html>',{headers:hd});
  }
  if(req.method==='POST'){
   const origin=req.headers.get('Origin'), site=req.headers.get('Sec-Fetch-Site');
   // Some browsers serialize the origin as null for a same-origin form with restrictive referrer policy.
   // Only accept that fallback with browser-supplied same-origin fetch metadata; consent remains cookie-bound.
   if((origin!==BASE && !((origin===null||origin==='null')&&site==='same-origin')) || (site && site!=='same-origin'))return page('Forbidden origin',403);
   if(!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return page('Unsupported form',415);
   const raw=await req.text();if(raw.length>8192)return page('Request too large',413);
   const f=new URLSearchParams(raw),handle=f.get('handle');
   if(!handle||handle.length>1024)return page('Invalid authorization',400);
   if(f.get('decision')==='deny'){const denied=await oauth.denyConsent(req,handle);return new Response(null,{status:303,headers:denied.headers});}
   const supplied=f.get('owner_secret')||'';
   if(f.get('decision')!=='approve'||supplied.length<32||supplied.length>256||!equal(await digest('okx-observer-owner-v1:'+supplied),await ownerProof(env)))return page('Authorization denied. Restart the connection in ChatGPT.',403);
   stage='consent-validation';
   const approved=await oauth.approveConsent(req,handle,{scope:[SCOPE]});
   if(!trusted(approved.request,env))return page('Unapproved client',403);
   stage='code-issuance';
   const result=await oauth.completeAuthorization({request:approved.request,userId:'owner',metadata:{label:'OKX read only'},scope:[SCOPE],props:{ownerProof:await ownerProof(env)},revokeExistingGrants:true});
   stage='callback';
   const target=new URL(result.redirectTo);
   if(target.origin!=='https://chatgpt.com'||target.pathname!==new URL(approved.request.redirectUri).pathname)return page('Unapproved callback',403);
   const hd=new Headers(approved.headers);hd.set('location',target.toString());hd.set('cache-control','no-store');hd.set('referrer-policy','no-referrer');
   return new Response(null,{status:303,headers:hd});
  }
  return page('Method not allowed',405);
 }catch(e){const description=typeof e?.description==='string'?e.description:'';
 const consentIssue=description.includes('not started in this browser')?'browser-binding':description.includes('expired or was already used')?'expired-or-used':description.includes('different browser session')?'browser-binding':'failed';
 return page('Authorization failed ['+stage+'/'+(stage==='consent-validation'?consentIssue:'failed')+']. Restart the connection in ChatGPT.',400);
 }
}};
const provider=new OAuthProvider({apiRoute:RESOURCE,apiHandler,defaultHandler,authorizeEndpoint:BASE+'/authorize',tokenEndpoint:BASE+'/oauth/token',scopesSupported:[SCOPE],requiredScopes:[SCOPE],resourceMetadata:{resource:RESOURCE,authorization_servers:[BASE],bearer_methods_supported:['header'],resource_name:'OKX Observer'},clientIdMetadataDocumentEnabled:true,accessTokenTTL:900,refreshTokenTTL:2592000,onError:()=>{}});
export default {async fetch(req,env,ctx){
 const u=new URL(req.url);
 if(u.origin!==BASE)return page('Not found',404);
 if(u.pathname==='/' )return page('Not found',404);
 // Metadata is public; account calls and token exchange remain closed until isolated KV and owner secret exist.
 if(u.pathname==='/mcp'&&!configured(env))return unauthorized();
 if(!configured(env)&&!u.pathname.startsWith('/.well-known/'))return page('Authorization is not configured',503);
 try{return await provider.fetch(req,env,ctx);}catch{return page('Service unavailable',503);}
}};
