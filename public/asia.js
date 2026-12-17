(()=>{
"use strict";
const regions=["韩国","日本","台湾","中国"];
const currencyNames={韩国:"KRW 韩元",日本:"JPY 日元",台湾:"TWD 新台币",中国:"CNY 人民币 / HKD 港币"};
const currencySigns={KRW:"₩",JPY:"¥",TWD:"NT$",CNY:"CN¥",HKD:"HK$",USD:"$"};
const linkage={
 "000660":"MU / HBM","005930":"MU / 存储","042700":"MU / HBM设备",
 "285A":"MU / NAND","8035":"AMAT / 半导体设备","6857":"NVDA / AI芯片测试",
 "2330":"TSM / NVDA / AMD","3711":"NVDA / AMD 封装","2317":"NVDA / AI服务器",
 "002371":"AMAT / 设备","0981":"TSM / 晶圆代工","301308":"MU / 存储模组"
};
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const cash=(v,c)=>Number(v).toLocaleString("en-US",{minimumFractionDigits:(c==="JPY"||c==="KRW")?0:2,maximumFractionDigits:2});
const pct=n=>(n>=0?"+":"")+Number(n).toFixed(2)+"%";
const movement=n=>n>0?"positive":n<0?"negative":"neutral";
let quotes=[],busy=false,intervalId;
function row(q){
 const nam='<div class="namecol"><div class="symbol">'+esc(q.name)+'<span class="region-chip">'+esc(q.region)+'</span></div><div class="stockname">'+esc(q.symbol+":"+q.exchange)+" · 对应 "+esc(linkage[q.symbol]||q.sector||"")+"</div></div>";
 const href=esc(q.source||"#");
 if(q.status==="error")return '<div class="stock" data-symbol="'+esc(q.symbol)+'" data-exchange="'+esc(q.exchange)+'">'+nam+
 '<div class="pricecol"><span class="error">获取失败</span></div>'+
 '<div class="closecol"><span class="pct-label">较昨收</span><span class="error">报价未验证</span></div>'+
 '<div class="opencol"><span class="pct-label">较开盘</span><span class="error">报价未验证</span></div>'+
 '<div class="datecol"><span class="timestamp">'+esc(q.error||"获取失败")+'</span><a class="source" target="_blank" rel="noopener noreferrer" href="'+href+'">Google Finance ↗</a></div></div>';
 const cur=currencySigns[q.currency]||esc(q.currency||"");
 const status=q.status==="stale";
 return '<div class="stock" data-symbol="'+esc(q.symbol)+'" data-exchange="'+esc(q.exchange)+'">'+nam+
 '<div class="pricecol"><div class="price">'+cur+cash(q.price,q.currency)+'</div><div class="stamptext">开盘 '+cur+cash(q.open,q.currency)+' · '+esc(q.currency)+'</div></div>'+
 '<div class="closecol"><div class="pct-label">较昨收</div><div class="pct '+movement(q.vsClose)+'">'+pct(q.vsClose)+'</div></div>'+
 '<div class="opencol"><div class="pct-label">较开盘</div><div class="pct '+movement(q.vsOpen)+'">'+pct(q.vsOpen)+'</div></div>'+
 '<div class="datecol"><div><div class="timestamp">'+esc(q.quoteTime)+'</div><div class="stamptext '+(status?'warn':'')+'">'+(status?esc(window.stockCacheLabel(q)):esc((q.provider||"Google Finance")+" · 当地报价时间"))+'</div></div><a class="source" href="'+href+'" rel="noopener noreferrer" target="_blank">来源 ↗</a></div></div>';
}
function draw(){
 const filter=$("asia-filter").value,sort=$("asia-sort").value;
 const selected=quotes.filter(q=>filter==="all"||q.region===filter);
 let content="";
 for(const region of regions){
  let items=selected.filter(q=>q.region===region);
  if(!items.length)continue;
  if(sort==="close")items.sort((a,b)=>(b.vsClose??-999)-(a.vsClose??-999));
  if(sort==="open")items.sort((a,b)=>(b.vsOpen??-999)-(a.vsOpen??-999));
  content+='<div class="region-hd">'+region+'<span class="region-meta">'+currencyNames[region]+' · '+items.length+'只</span></div>'+items.map(row).join("");
 }
 $("asia-rows").innerHTML=content||'<div class="region-hd">加载中……</div>';
 $("asia-count").textContent=selected.length+"只";
}
async function load(){
 if(busy)return;
 busy=true;$("asia-refresh").disabled=true;$("asia-state").textContent="亚洲行情更新中";
 try{
  const codes=["000660","005930","042700","285A","8035","6857","2330","3711","2317","002371","0981","301308"];
  const normalize=rows=>rows.map((q,i)=>q.region?q:{...q,region:regions[Math.floor(i/3)],exchange:['KRX','KRX','KRX','TYO','TYO','TYO','TPE','TPE','TPE','SHE','HKG','SHE'][i],source:'https://www.google.com/finance/'});
  quotes=normalize(await window.stockSync('asia','/api/asia',codes,(rows,ok,attempt)=>{quotes=normalize(rows);draw();$("asia-state").textContent=ok===codes.length?"亚洲行情已同步":ok+"/"+codes.length+" 已同步 · "+(attempt<3?"自动补取中":"补取完成");}));
  draw();
  const failed=quotes.filter(q=>q.status==="error").length;
  const stale=quotes.filter(q=>q.status==="stale").length,ok=quotes.length-failed-stale;
  $("asia-state").textContent=failed||stale?ok+"/"+codes.length+" 已同步"+(stale?" · 缓存 "+stale:"")+(failed?" · 待更新 "+failed:""):"亚洲行情已同步";
  $("asia-status").textContent="最新同步 "+ok+"/"+codes.length+" 只；缓存 "+stale+" 只；暂无报价 "+failed+" 只。各行以当地交易所报价时间为准。";
 }catch(e){$("asia-state").textContent="亚洲行情更新失败";quotes=quotes.map(q=>q.status==="error"?q:{...q,status:"stale"});if(quotes.length)draw();$("asia-status").textContent="已有报价仅作历史缓存："+String(e.message||e);}
 finally{busy=false;$("asia-refresh").disabled=false;}
}
function schedule(){clearInterval(intervalId);intervalId=setInterval(()=>{if(document.visibilityState!=="hidden")load()},Number($("interval").value)*1000);}
$("asia-refresh").addEventListener("click",load);
$("asia-filter").addEventListener("change",draw);
$("asia-sort").addEventListener("change",draw);
$("interval").addEventListener("change",schedule);
const savedAsia=window.stockCache.stale('asia');if(savedAsia.length){quotes=savedAsia;draw();$('asia-status').textContent='已显示本机上次缓存，非实时行情；正在后台刷新。'}
schedule();load();
})();