import { fetchHistory } from './chart.mjs';
const stocks=[
  ['TSM','台积电','NYSE','芯片制造'],['AMD','AMD','NASDAQ','AI / CPU'],
  ['NVDA','英伟达','NASDAQ','AI GPU'],['QQQ','QQQ','NASDAQ','纳斯达克100 ETF'],
  ['MU','美光科技','NASDAQ','存储 / HBM'],['KO','可口可乐','NYSE','消费品'],
  ['JNJ','强生','NYSE','医疗保健'],['LLY','礼来','NYSE','医药']
];
const asiaStocks=[
  ['000660','SK海力士','KRX','存储 / HBM','韩国','KRW'],
  ['005930','三星电子','KRX','存储 / HBM','韩国','KRW'],
  ['042700','韩美半导体','KRX','HBM 封装设备','韩国','KRW'],
  ['285A','铠侠','TYO','NAND 存储','日本','JPY'],
  ['8035','东京电子','TYO','半导体设备','日本','JPY'],
  ['6857','Advantest','TYO','AI 芯片测试','日本','JPY'],
  ['2330','台积电','TPE','先进晶圆代工','台湾','TWD'],
  ['3711','日月光投控','TPE','先进封装','台湾','TWD'],
  ['2317','鸿海','TPE','AI 服务器','台湾','TWD'],
  ['002371','北方华创','SHE','半导体设备','中国','CNY'],
  ['0981','中芯国际H','HKG','晶圆代工','中国','HKD'],
  ['301308','江波龙','SHE','存储模组','中国','CNY']
];
const store=new Map(),CACHE_MS=45000;
const num=s=>Number(String(s??'').replace(/[^0-9.+-]/g,''));
const plain=s=>String(s||'').replace(/<[^>]*>/g,'').replace(/&nbsp;|&#160;/gi,' ').trim();
const quoteUrl=([symbol,,exchange])=>`https://www.google.com/finance/quote/${symbol}:${exchange}?hl=en`;
const yahooSuffix={NYSE:'',NASDAQ:'',KRX:'.KS',TYO:'.T',TPE:'.TW',SHE:'.SZ',HKG:'.HK'};
const zones={NYSE:'America/New_York',NASDAQ:'America/New_York',KRX:'Asia/Seoul',TYO:'Asia/Tokyo',TPE:'Asia/Taipei',SHE:'Asia/Shanghai',HKG:'Asia/Hong_Kong'};
const dayKey=(ts,zone)=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ts*1000));
const quoteStamp=(ts,zone,currency)=>new Intl.DateTimeFormat('en-US',{timeZone:zone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'}).format(new Date(ts*1000))+' · '+currency;
function googleClass(name){return new RegExp('class\\s*=\\s*(?:"[^"]*\\b'+name+'\\b[^"]*"|\\x27[^\\x27]*\\b'+name+'\\b[^\\x27]*\\x27|'+name+'(?=[\\s>]))','i');}
function parseQuote(html,stock){
  const [symbol,name,exchange,sector,region,currency]=stock;
  const at=html.search(googleClass('N6SYTe'));
  if(at<0)throw Error('Google Finance 未返回可解析的报价');
  const block=html.slice(at,at+5000);
  const priceMatch=block.match(/^[^>]*>([\s\S]*?)<\/div>/i);
  const price=priceMatch?num(plain(priceMatch[1])):NaN;
  const timeAt=block.search(googleClass('jZZ2de'));
  const main=block.slice(0,timeAt>=0?timeAt:1400);
  const percent=plain(main).replace(/\u2212/g,'-').match(/([-+]?\d+(?:\.\d+)?)\s*%/);
  const closePct=percent?Number(percent[1]):NaN;
  const tm=timeAt>=0?block.slice(timeAt).match(/^[^>]*>([\s\S]*?)<\/div>/i):null;
  const quoteTime=tm?plain(tm[1]):'';
  const opening=html.match(/>\s*Open\s*<\/div>\s*<div[^>]*>([\s\S]*?)<\/div>/i);
  const open=opening?num(plain(opening[1])):NaN;
  if(!Number.isFinite(price)||price<=0||!Number.isFinite(closePct)||Math.abs(closePct)>100||!Number.isFinite(open)||open<=0||!quoteTime||!quoteTime.includes(currency||'USD'))throw Error('Google Finance 行情字段验证失败');
  return {symbol,name,exchange,sector,region:region||'美国',currency:currency||'USD',price,open,vsClose:Number(closePct.toFixed(2)),vsOpen:Number(((price/open-1)*100).toFixed(2)),quoteTime,source:quoteUrl(stock),provider:'Google Finance'};
}
function parseYahoo(payload,stock){
  const [symbol,name,exchange,sector,region,currency='USD']=stock;
  const ticker=symbol+yahooSuffix[exchange],zone=zones[exchange];
  const a=payload?.chart?.result?.[0],m=a?.meta,q=a?.indicators?.quote?.[0],times=a?.timestamp;
  if(!m||!q||!Array.isArray(times)||m.symbol!==ticker||m.currency!==currency||!zone||!Number.isFinite(m.regularMarketTime)||m.regularMarketTime<=0||m.regularMarketTime*1000>Date.now()+300000)throw Error('Yahoo Finance 标的、币种或时间验证失败');
  const price=m.regularMarketPrice;
  if(!Number.isFinite(price)||price<=0)throw Error('Yahoo Finance 缺少常规时段价格');
  const day=dayKey(m.regularMarketTime,zone);
  let i=times.length-1;
  while(i>=0&&(!Number.isFinite(times[i])||dayKey(times[i],zone)!==day))i--;
  const rawOpen=q.open?.[i];
  let j=i-1;
  while(j>=0&&(!(Number.isFinite(q.close?.[j])&&q.close[j]>0)||!Number.isFinite(times[j])||dayKey(times[j],zone)===day))j--;
  const prev=q.close?.[j];
  if(i<0||!Number.isFinite(rawOpen)||rawOpen<=0||!Number.isFinite(prev)||prev<=0)throw Error('Yahoo Finance 缺少同一交易日开盘价或前收价');
  const decimals=Number.isInteger(m.priceHint)?Math.min(6,Math.max(2,m.priceHint)):2;
  const open=Number(rawOpen.toFixed(decimals));
  const computed=(price/prev-1)*100,reported=m.regularMarketChangePercent;
  if(!Number.isFinite(computed)||Math.abs(computed)>100||(Number.isFinite(reported)&&Math.abs(computed-reported)>0.25))throw Error('Yahoo Finance 涨跌幅交叉验证失败');
  return {symbol,name,exchange,sector,region:region||'美国',currency,price,open,vsClose:Number(computed.toFixed(2)),vsOpen:Number(((price/open-1)*100).toFixed(2)),quoteTime:quoteStamp(m.regularMarketTime,zone,currency),source:'https://finance.yahoo.com/quote/'+encodeURIComponent(ticker)+'/',provider:'Yahoo Finance（备用）'};
}
let googleRetryAfter=0;
const quoteHeaders={'User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36','Accept-Language':'en-US,en;q=0.9','Accept':'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8'};
async function fetchYahoo(stock){
  const ticker=stock[0]+yahooSuffix[stock[2]];
  let error;
  for(const host of ['query1.finance.yahoo.com','query2.finance.yahoo.com']){
    try{
      const res=await fetch('https://'+host+'/v8/finance/chart/'+encodeURIComponent(ticker)+'?range=5d&interval=1d&includePrePost=false',{headers:{...quoteHeaders,Accept:'application/json'},signal:AbortSignal.timeout(4500)});
      if(!res.ok)throw Error('Yahoo Finance HTTP '+res.status);
      return parseYahoo(await res.json(),stock);
    }catch(e){error=e;}
  }
  throw error;
}
async function loadQuote(stock){
  let firstError='Google Finance 暂时冷却';
  if(Date.now()>=googleRetryAfter){
    try{
      const res=await fetch(quoteUrl(stock),{signal:AbortSignal.timeout(4500),headers:{...quoteHeaders,'Cookie':'CONSENT=YES+'}});
      if(!res.ok)throw Error('Google Finance HTTP '+res.status);
      return parseQuote(await res.text(),stock);
    }catch(e){firstError=String(e.message||e);googleRetryAfter=Date.now()+45000;}
  }
  try{return await fetchYahoo(stock);}catch(e){throw Error(firstError+'；'+String(e.message||e));}
}
async function getOne(stock){
  const [symbol,name,exchange,sector]=stock;
  const last=store.get(symbol),now=Date.now();
  if(last&&now-last.fetched< CACHE_MS)return {...last.value,status:'ok',fetchedAt:new Date(last.fetched).toISOString()};
  try{
    const value=await loadQuote(stock);
    store.set(symbol,{value,fetched:Date.now()});
    return {...value,status:'ok',fetchedAt:new Date().toISOString()};
  }catch(e){
    if(last&&now-last.fetched<10*60*1000)return {...last.value,status:'stale',warning:'抓取失败，使用10分钟内缓存',fetchedAt:new Date(last.fetched).toISOString()};
    return {symbol,name,exchange,sector,region:stock[4]||'美国',currency:stock[5]||'USD',status:'error',error:String(e.message||e),source:quoteUrl(stock)};
  }
}
let work,asiaWork;
async function getAll(){
  if(work)return work;
  work=(async()=>{
    let next=0,values=new Array(stocks.length);
    await Promise.all(Array.from({length:3},async()=>{while(next<stocks.length){const i=next++;values[i]=await getOne(stocks[i]);}}));
    return {provider:'Google Finance 优先 / Yahoo Finance 备用（非官方，可能延迟）',fetchedAt:new Date().toISOString(),quotes:values};
  })().finally(()=>work=null);
  return work;
}
async function getAsia(){
  if(asiaWork)return asiaWork;
  asiaWork=(async()=>{
    let next=0;const values=new Array(asiaStocks.length);
    await Promise.all(Array.from({length:4},async()=>{while(next<asiaStocks.length){const i=next++;values[i]=await getOne(asiaStocks[i]);}}));
    return {provider:'Google Finance 优先 / Yahoo Finance 备用',fetchedAt:new Date().toISOString(),quotes:values};
  })().finally(()=>{asiaWork=null;});
  return asiaWork;
}



async function googleRpcFields(stock){
  const [symbol,,exchange]=stock,tuple=[null,[symbol,exchange]];
  const reqs=[['xh8wxf',[[tuple],1]],['HqGpWd',[[tuple]]]];
  const body='f.req='+encodeURIComponent(JSON.stringify([reqs.map(([id,args],i)=>[id,JSON.stringify(args),null,String(i+1)])]));
  const url='https://www.google.com/finance/_/GoogleFinanceUi/data/batchexecute?rpcids=xh8wxf,HqGpWd&source-path=/finance/quote/'+encodeURIComponent(symbol+':'+exchange)+'&hl=en&gl=us&rt=c';
  const res=await fetch(url,{method:'POST',headers:{...quoteHeaders,'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','Cookie':'CONSENT=YES+'},body,signal:AbortSignal.timeout(6000)});
  if(!res.ok||new URL(res.url||url).pathname!=='/finance/_/GoogleFinanceUi/data/batchexecute')throw Error('Google RPC HTTP '+res.status+' 或非数据响应');
  const frames=new Map();
  for(const line of (await res.text()).split('\n')){
    if(!line.trim().startsWith('[['))continue;
    try{for(const frame of JSON.parse(line)){if(frame?.[0]==='wrb.fr'&&typeof frame[2]==='string')frames.set(frame[1],JSON.parse(frame[2]));}}catch{}
  }
  return {q:frames.get('xh8wxf')?.[0]?.[0]?.[0],info:frames.get('HqGpWd')?.[0]?.[0]};
}
async function diagnoseRpc(){
  return Promise.all([stocks.find(s=>s[0]==='NVDA'),stocks.find(s=>s[0]==='QQQ'),asiaStocks.find(s=>s[0]==='000660')].map(async stock=>{
    try{const {q,info}=await googleRpcFields(stock);return {symbol:stock[0],q:Array.isArray(q)?q.slice(0,27):null,info:info?{id:info[0],identity:info[1],open:info[9],high:info[10],low:info[11]}:null};}
    catch(e){return {symbol:stock[0],error:String(e.message||e)};}
  }));
}

export default {async fetch(req,env,ctx){const u=new URL(req.url);const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});if(!u.pathname.startsWith('/api/'))return json(404,{error:'Not found'});if(req.method!=='GET')return json(405,{error:'Method not allowed'});if(u.pathname==='/api/health')return json(200,{ok:true,count:stocks.length+asiaStocks.length,usCount:stocks.length,asiaCount:asiaStocks.length,platform:'cloudflare-workers',quoteVersion:'google-rpc-diagnostic-v4'});try{if(u.pathname==='/api/diagnostic-google-rpc')return json(200,await diagnoseRpc());if(u.pathname==='/api/quotes')return json(200,await getAll());if(u.pathname==='/api/asia')return json(200,await getAsia());if(u.pathname==='/api/chart'){const symbol=u.searchParams.get('symbol'),range=u.searchParams.get('range')||'1D';const stock=[...stocks,...asiaStocks].find(x=>x[0]===symbol);if(!stock||!['1D','1M'].includes(range))return json(400,{error:'Unsupported symbol or range'});return json(200,await fetchHistory(stock[0],stock[2],range));}return json(404,{error:'Not found'});}catch(e){return json(503,{error:String(e.message||e)});}}};
