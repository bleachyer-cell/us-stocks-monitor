// Google Finance native price-history series. Unofficial internal endpoint; no third-party market data.
const RPC="https://www.google.com/finance/_/GoogleFinanceUi/data/batchexecute";
const HEADERS={
  "User-Agent":"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
  "Accept-Language":"en-US,en;q=0.9",
  "Content-Type":"application/x-www-form-urlencoded;charset=UTF-8",
  "Cookie":"CONSENT=YES+"
};
const cache=new Map(),inflight=new Map();
function parseResponse(raw){
  for(const line of raw.split("\n")){
    const s=line.trim();
    if(!s.startsWith("[["))continue;
    try{
      const frames=JSON.parse(s);
      for(const frame of frames)
        if(frame?.[0]==="wrb.fr"&&frame[1]==="AiCwsd"&&typeof frame[2]==="string")
          return JSON.parse(frame[2]);
    }catch{}
  }
  return null;
}
function utcMillis(date){
  if(!Array.isArray(date)||date.length<3)return NaN;
  const [y,m,d,h=0,minute=0,sec=0,,offset]=date;
  if(!Number.isInteger(y)||!Number.isInteger(m)||!Number.isInteger(d))return NaN;
  const hours=Number.isFinite(h)?h:0,mins=Number.isFinite(minute)?minute:0,seconds=Number.isFinite(sec)?sec:0;
  const utcOffset=Array.isArray(offset)&&Number.isFinite(offset[0])?offset[0]:0;
  return Date.UTC(y,m-1,d,hours,mins,seconds)-utcOffset*1000;
}
function parseSeries(payload,range){
  const root=payload?.[0]?.[0];
  const segments=root?.[3];
  if(!Array.isArray(segments))throw Error("没有从 Google Finance 获取到分时数据");
  const data=[];
  for(const segment of segments){
    if(!Array.isArray(segment?.[1]))continue;
    // For 1D, include only regular-hours segment (type 1); do not blend after-hours.
    if(range==="1D" && segment?.[0]?.[0]!==1)continue;
    for(const item of segment[1]){
      const t=utcMillis(item?.[0]);
      const p=item?.[1]?.[0];
      if(Number.isFinite(t)&&Number.isFinite(p)&&p>0)data.push({t,p:Number(p.toFixed(4))});
    }
  }
  const unique=new Map(data.map(p=>[p.t,p]));
  const points=[...unique.values()].sort((a,b)=>a.t-b.t);
  if(points.length<2)throw Error("该股票当前没有足够的真实曲线数据");
  if(points.length>1500)throw Error("异常的价格数据量");
  return points;
}
async function fetchHistory(symbol,exchange,range="1D"){
  if(!["1D","1M"].includes(range))throw Error("仅支持 1D、1M");
  const key=symbol+":"+exchange+":"+range;
  const ts=Date.now(),ttl=range==="1D"?75000:300000;
  const cached=cache.get(key);
  if(cached && ts-cached.fetched<ttl)return {...cached.value,cachedAt:new Date(cached.fetched).toISOString()};
  if(inflight.has(key))return await inflight.get(key);
  const task=(async()=>{
    try{
      const tuple=[null,[symbol,exchange]],mode=range==="1D"?1:3;
      const body="f.req="+encodeURIComponent(JSON.stringify([[["AiCwsd",JSON.stringify([[tuple],mode]),null,"1"]]]));
      const url=RPC+"?rpcids=AiCwsd&source-path=/finance/quote/"+encodeURIComponent(symbol+":"+exchange)+"&hl=en&gl=us&rt=c";
      const res=await fetch(url,{method:"POST",headers:HEADERS,body,signal:AbortSignal.timeout(18000)});
      if(!res.ok)throw Error("Google Finance 图表接口 HTTP "+res.status);
      const data=parseResponse(await res.text());
      const points=parseSeries(data,range);
      const value={symbol,exchange,range,source:"Google Finance",sourceUrl:"https://www.google.com/finance/quote/"+symbol+":"+exchange+"?hl=en",
        points,pointsCount:points.length,lastTimestamp:new Date(points.at(-1).t).toISOString()};
      cache.set(key,{fetched:Date.now(),value});
      return value;
    }catch(e){
      if(cached&&Date.now()-cached.fetched<600000)return {...cached.value,stale:true,warning:"历史曲线获取失败，显示近期缓存",cachedAt:new Date(cached.fetched).toISOString()};
      throw e;
    }
  })().finally(()=>inflight.delete(key));
  inflight.set(key,task);return task;
}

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
function parseQuote(html,stock){
  const [symbol,name,exchange,sector,region,currency]=stock;
  const at=html.indexOf('class="N6SYTe"');
  if(at<0)throw Error('Google Finance 页面结构变化，未找到报价');
  const block=html.slice(at,at+4000);
  const value=block.match(/class="N6SYTe"[^>]*>([\s\S]*?)<\/div>/);
  const price=value?num(plain(value[1])):NaN;
  const timeAt=block.indexOf('class="jZZ2de"');
  const main=block.slice(0,timeAt>=0?timeAt:1400);
  const percent=main.match(/([-+]?\d+(?:\.\d+)?)\s*%/);
  const closePct=percent?Number(percent[1]):NaN;
  const tm=block.match(/class="jZZ2de"[^>]*>([\s\S]*?)<\/div>/);
  const quoteTime=tm?plain(tm[1]):'';
  const opening=html.match(/class="SwQK7"[^>]*>\s*Open\s*<\/div>\s*<div[^>]*class="dO6ijd"[^>]*>([\s\S]*?)<\/div>/);
  const open=opening?num(plain(opening[1])):NaN;
  if(!Number.isFinite(price)||price<=0||!Number.isFinite(closePct)||Math.abs(closePct)>100||!Number.isFinite(open)||open<=0||!quoteTime)throw Error('行情字段验证失败，不展示不完整数据');
  return {symbol,name,exchange,sector,region:region||'美国',currency:currency||'USD',price,open,
    vsClose:Number(closePct.toFixed(2)),
    vsOpen:Number(((price/open-1)*100).toFixed(2)),
    quoteTime,source:quoteUrl(stock)};
}
async function getOne(stock){
  const [symbol,name,exchange,sector]=stock;
  const last=store.get(symbol),now=Date.now();
  if(last&&now-last.fetched< CACHE_MS)return {...last.value,status:'ok',fetchedAt:new Date(last.fetched).toISOString()};
  try{
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    let res;
    try{res=await fetch(quoteUrl(stock),{signal:controller.signal,headers:{'User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36','Accept-Language':'en-US,en;q=0.9','Cache-Control':'no-cache'}});}
    finally{clearTimeout(timer);}
    if(!res.ok)throw Error(`HTTP ${res.status}`);
    const value=parseQuote(await res.text(),stock);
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
    return {provider:'Google Finance 网页（非官方 API，可能延迟）',fetchedAt:new Date().toISOString(),quotes:values};
  })().finally(()=>work=null);
  return work;
}
async function getAsia(){
  if(asiaWork)return asiaWork;
  asiaWork=(async()=>{
    let next=0;const values=new Array(asiaStocks.length);
    await Promise.all(Array.from({length:4},async()=>{while(next<asiaStocks.length){const i=next++;values[i]=await getOne(asiaStocks[i]);}}));
    return {provider:'Google Finance 公开网页',fetchedAt:new Date().toISOString(),quotes:values};
  })().finally(()=>{asiaWork=null;});
  return asiaWork;
}

export default {async fetch(req,env,ctx){const u=new URL(req.url);const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});if(!u.pathname.startsWith('/api/'))return new Response('Not Found',{status:404,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}});if(req.method!=='GET')return json(405,{error:'Method not allowed'});if(u.pathname==='/api/health')return json(200,{ok:true,count:stocks.length+asiaStocks.length,usCount:stocks.length,asiaCount:asiaStocks.length,platform:'cloudflare-workers'});try{if(u.pathname==='/api/quotes')return json(200,await getAll());if(u.pathname==='/api/asia')return json(200,await getAsia());if(u.pathname==='/api/chart'){const symbol=u.searchParams.get('symbol'),range=u.searchParams.get('range')||'1D';const stock=[...stocks,...asiaStocks].find(x=>x[0]===symbol);if(!stock||!['1D','1M'].includes(range))return json(400,{error:'Unsupported symbol or range'});return json(200,await fetchHistory(stock[0],stock[2],range));}return json(404,{error:'Not found'});}catch(e){return json(503,{error:String(e.message||e)});}}};
