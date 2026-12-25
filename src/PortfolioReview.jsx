import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { D, ACCT_TYPES, FX, gbp, gbpD } from "./theme.js";

const MUTED = "#94A3B8";
// Validated for colour-blind separation on D.panel; keep the order fixed.
const SERIES = ["#338ced","#e76624","#00a888","#d28e05","#e24d8b","#0aac23","#9887ef"];
const GREY = "#64748B";

const CATS = {
  core:        {label:"Core compounder",   color:SERIES[0]},
  safe:        {label:"Safe haven / value",color:SERIES[1]},
  highbeta:    {label:"High-beta growth",  color:SERIES[2]},
  speculative: {label:"Speculative",       color:SERIES[3]},
  commodity:   {label:"Commodity",         color:SERIES[4]},
  cash:        {label:"Cash",              color:SERIES[5]},
  crypto:      {label:"Crypto",            color:SERIES[6]},
  none:        {label:"Unclassified",      color:GREY},
};
const CRYPTO = ["SOL","BTC","ETH"];

// Percent of portfolio. `limit` is the largest single position; null means no check.
const DEFAULT_TARGETS = {
  core:        {min:30,max:30,limit:null},
  safe:        {min:30,max:30,limit:null},
  highbeta:    {min:10,max:10,limit:5},
  speculative: {min:0, max:5, limit:2},
  commodity:   {min:5, max:10,limit:null},
  cash:        {min:10,max:20,limit:null},
  nonUS:       {min:10,max:20,limit:null},
};
const TOLERANCE = 2; // points either side of a single-figure target

const REVIEW_DAYS = 30;

const EMPTY = {cash:0,patreon:"",tags:{},targets:DEFAULT_TARGETS,history:[]};
const load = key => {
  try{
    const s=JSON.parse(localStorage.getItem(key))||{};
    return{...EMPTY,...s,targets:{...DEFAULT_TARGETS,...s.targets}};
  }catch{return EMPTY;}
};
const today = () => {
  const d=new Date();
  return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
};
const daysSince = d => Math.round((Date.parse(today())-Date.parse(d))/864e5);
const reviewStatus = d => {
  if(!d)return["Not reviewed",D.amber];
  const n=daysSince(d);
  return[n<1?"Today":n===1?"Yesterday":n+" days ago",n>REVIEW_DAYS?D.amber:D.green];
};
// Only ever link out to patreon.com
const patreonUrl = s => {
  try{
    const u=new URL(/^https?:/i.test(s)?s:"https://"+s);
    return /^https?:$/.test(u.protocol)&&/(^|\.)patreon\.com$/i.test(u.hostname)?u.href:null;
  }catch{return null;}
};
const p1 = n => n.toFixed(1)+"%";
const signed = n => (n>0?"+":"")+gbpD(n);
const dateLabel = d => new Date(d+"T12:00").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"});

const card = {background:D.panel,borderRadius:14,border:"1px solid "+D.border,padding:"18px 20px",minWidth:0};
const field = {padding:"9px 10px",borderRadius:8,border:"1px solid "+D.border2,background:D.panel2,color:D.text,fontSize:13,minWidth:0};
const button = {...field,cursor:"pointer",fontWeight:600,fontFamily:D.sans};

function Title({children,right}){
  return <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:14}}>
    <h2 style={{fontSize:14,fontWeight:600,color:D.text}}>{children}</h2>{right}
  </div>;
}

function Tabs({options,value,onChange}){
  return <div style={{display:"flex",gap:4,flexWrap:"wrap"}}>
    {options.map(([v,l])=>(
      <button key={v} aria-pressed={value===v} onClick={()=>onChange(v)}
        style={{padding:"6px 10px",borderRadius:7,border:"1px solid "+(value===v?D.indigo:D.border),background:value===v?D.indigoBg:"transparent",color:value===v?D.text:MUTED,fontSize:12,fontWeight:500,cursor:"pointer",fontFamily:D.sans}}>{l}</button>
    ))}
  </div>;
}

function Stat({label,value,sub,subColor,hero}){
  return <div style={{...card,padding:"14px 16px",borderLeft:"3px solid "+(hero?D.indigo:D.border2)}}>
    <div style={{fontSize:12,color:MUTED,marginBottom:6}}>{label}</div>
    <div style={{fontSize:hero?28:20,fontWeight:700,color:D.text,overflowWrap:"anywhere"}}>{value}</div>
    {sub&&<div style={{fontSize:12,color:subColor||MUTED,marginTop:5}}>{sub}</div>}
  </div>;
}

// -- TRADINGVIEW -----------------------------------------------
// Their widgets render in an iframe: prices can be shown but not read back into totals.
function TradingView({widget,config,height}){
  const ref=useRef(null);
  const json=JSON.stringify(config);
  useEffect(()=>{
    const el=ref.current;
    const inner=document.createElement("div");
    inner.className="tradingview-widget-container__widget";
    inner.style.height="100%";
    const s=document.createElement("script");
    s.src="https://s3.tradingview.com/external-embedding/embed-widget-"+widget+".js";
    s.async=true;
    s.text=json;
    s.onerror=()=>{inner.textContent="TradingView couldn't load. Check your connection or ad blocker.";};
    el.replaceChildren(inner,s);
    return()=>el.replaceChildren();
  },[widget,json]);
  return <div ref={ref} className="tradingview-widget-container" style={{height,color:MUTED,fontSize:12,overflow:"hidden"}}/>;
}

const tvSymbol = ({ticker,tv},tags) => tags[ticker]?.tv||tv||(CRYPTO.includes(ticker)?ticker+"GBP":ticker);

function HoldingPanel({holding,tag,symbol,onTag,onClose}){
  const [draft,setDraft]=useState(symbol);
  const [note,setNote]=useState(tag.note||"");
  const [post,setPost]=useState(tag.post||"");
  const ref=useRef(null);
  const {ticker,name}=holding,url=patreonUrl(post),[status,color]=reviewStatus(tag.reviewed);
  useEffect(()=>{ref.current?.scrollIntoView({behavior:"smooth",block:"nearest"});},[]);
  return <section ref={ref} aria-label={ticker+" chart and review"} style={{...card,marginBottom:16}}>
    <Title right={<button style={button} onClick={onClose}>Close</button>}>{ticker}{name?" · "+name:""}</Title>
    <TradingView widget="advanced-chart" height={440} config={{autosize:true,symbol,interval:"D",timezone:"Europe/London",theme:"dark",style:"1",locale:"en",allow_symbol_change:false,support_host:"https://www.tradingview.com"}}/>
    <form onSubmit={e=>{e.preventDefault();onTag({tv:draft.trim().toUpperCase()});}} style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",margin:"12px 0 18px",fontSize:12,color:MUTED}}>
      <label htmlFor="tv-symbol">Wrong chart? Set the TradingView symbol, e.g. NASDAQ:NVDA</label>
      <input id="tv-symbol" value={draft} onChange={e=>setDraft(e.target.value)} style={{...field,width:150}}/>
      <button style={button}>Set symbol</button>
    </form>
    <Title right={<span style={{fontSize:12,color}}>{status}</span>}>Your review</Title>
    <label style={{display:"block",fontSize:12,color:MUTED}}>Notes: why you hold it, and what would change your mind
      <textarea value={note} onChange={e=>setNote(e.target.value)} rows={4} style={{...field,display:"block",width:"100%",marginTop:6,fontFamily:D.sans,resize:"vertical"}}/>
    </label>
    <label style={{display:"block",fontSize:12,color:MUTED,marginTop:12}}>Long Investor post about {ticker}
      <input type="url" value={post} onChange={e=>setPost(e.target.value)} placeholder="Paste a Patreon link" style={{...field,display:"block",width:"100%",marginTop:6}}/>
    </label>
    {post&&!url&&<p style={{fontSize:12,color:D.amber,marginTop:6}}>That isn't a patreon.com link, so it won't be saved.</p>}
    <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:14}}>
      <button style={{...button,background:D.indigo,border:"none",color:"white"}} onClick={()=>onTag({note:note.trim(),post:url||"",reviewed:today()})}>Save and mark reviewed</button>
      {url&&<a href={url} target="_blank" rel="noopener noreferrer" style={{...button,textDecoration:"none"}}>Open post</a>}
    </div>
  </section>;
}

// -- CHARTS ----------------------------------------------------
function Allocation({rows,money}){
  const [hov,setHov]=useState(null);
  const total=rows.reduce((s,r)=>s+r.value,0);
  if(!(total>0))return <p style={{fontSize:13,color:MUTED}}>Nothing to show yet.</p>;
  const R=54,C=2*Math.PI*R;
  let at=0;
  const active=rows.find(r=>r.key===hov);
  return <div style={{display:"flex",gap:20,alignItems:"center",flexWrap:"wrap"}}>
    <svg viewBox="0 0 150 150" width="150" height="150" role="img" aria-label="Allocation; figures are in the list alongside" style={{flexShrink:0}}>
      {rows.map(r=>{
        const len=r.value/total*C,start=at;at+=len;
        const gap=rows.length>1?Math.min(2,len/2):0;
        return <circle key={r.key} cx="75" cy="75" r={R} fill="none" stroke={r.color} strokeWidth="26" transform="rotate(-90 75 75)"
          strokeDasharray={(len-gap)+" "+(C-len+gap)} strokeDashoffset={-start} opacity={active&&active!==r?0.3:1}
          onMouseEnter={()=>setHov(r.key)} onMouseLeave={()=>setHov(null)}/>;
      })}
      <text x="75" y={active?72:79} textAnchor="middle" fontSize={active?15:12} fontWeight="600" fill={D.text}>{active?p1(active.value/total*100):rows.length+(rows.length===1?" slice":" slices")}</text>
      {active&&<text x="75" y="88" textAnchor="middle" fontSize="9" fill={MUTED}>{active.label.slice(0,14)}</text>}
    </svg>
    <div style={{flex:"1 1 180px",minWidth:0}}>
      {rows.map(r=>(
        <div key={r.key} onMouseEnter={()=>setHov(r.key)} onMouseLeave={()=>setHov(null)}
          style={{display:"flex",alignItems:"center",gap:8,fontSize:12,padding:"4px 0",color:D.text2}}>
          <span style={{width:9,height:9,borderRadius:2,background:r.color,flexShrink:0}}/>
          <span style={{flex:1}}>{r.label}</span>
          <span style={{color:MUTED,fontVariantNumeric:"tabular-nums"}}>{money(r.value)}</span>
          <strong style={{width:46,textAlign:"right",fontVariantNumeric:"tabular-nums"}}>{p1(r.value/total*100)}</strong>
        </div>
      ))}
    </div>
  </div>;
}

function History({points,money,hide}){
  const [hov,setHov]=useState(null);
  if(points.length<2)return <p style={{fontSize:13,color:MUTED,lineHeight:1.6}}>Your portfolio value is recorded each day you open this tab. The chart appears after the second day.</p>;
  const W=600,H=170,T=12,B=12;
  const xs=points.map(p=>Date.parse(p.d)),vs=points.map(p=>p.v);
  const lo=Math.min(...vs),hi=Math.max(...vs),pad=(hi-lo)*0.1||Math.abs(hi)*0.05||1;
  const x=i=>(xs[i]-xs[0])/(xs[xs.length-1]-xs[0])*(W-12)+6;
  const y=v=>T+(hi+pad-v)/(hi-lo+2*pad)*(H-T-B);
  const i=hov??points.length-1;
  const move=e=>{
    const b=e.currentTarget.getBoundingClientRect(),px=(e.clientX-b.left)/b.width*W;
    setHov(points.reduce((best,_,k)=>Math.abs(x(k)-px)<Math.abs(x(best)-px)?k:best,0));
  };
  const change=points[i].v-points[0].v;
  return <div>
    <div style={{display:"flex",gap:12,flexWrap:"wrap",fontSize:13,color:MUTED,marginBottom:6}}>
      <span>{dateLabel(points[i].d)}</span><strong style={{color:D.text}}>{money(points[i].v)}</strong>
      {i>0&&<span>{hide?"":signed(change)+" "}since {dateLabel(points[0].d)}</span>}
    </div>
    <svg viewBox={`0 0 ${W} ${H}`} style={{width:"100%",display:"block",touchAction:"pan-y"}} role="img" aria-label="Portfolio value over time; figures are in the table below"
      onPointerMove={move} onPointerDown={move} onPointerLeave={()=>setHov(null)}>
      {[lo,hi].map((v,k)=><line key={k} x1="0" x2={W} y1={y(v)} y2={y(v)} stroke={D.border}/>)}
      <polyline points={points.map((p,k)=>x(k)+","+y(p.v)).join(" ")} fill="none" stroke={SERIES[0]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
      {hov!=null&&<line x1={x(i)} x2={x(i)} y1="0" y2={H} stroke={GREY}/>}
      <circle cx={x(i)} cy={y(points[i].v)} r="5" fill={SERIES[0]} stroke={D.panel} strokeWidth="2"/>
    </svg>
    <div style={{display:"flex",justifyContent:"space-between",fontSize:12,color:MUTED}}><span>Low {money(lo)}</span><span>High {money(hi)}</span></div>
    <details style={{marginTop:10,fontSize:12,color:MUTED}}><summary style={{cursor:"pointer"}}>Show figures</summary>
      <div style={{maxHeight:180,overflowY:"auto",marginTop:6}}>
        {[...points].reverse().map(p=><div key={p.d} style={{display:"flex",justifyContent:"space-between",padding:"3px 0"}}><span>{dateLabel(p.d)}</span><span>{money(p.v)}</span></div>)}
      </div>
    </details>
  </div>;
}

const rangeText = t => t.min===t.max?t.max+"%":t.min+"–"+t.max+"%";
function targetStatus(v,t){
  const slack=t.min===t.max?TOLERANCE:0;
  return v<t.min-slack?"Under":v>t.max+slack?"Over":"On target";
}

function Benchmark({label,value,target}){
  const status=targetStatus(value,target),ok=status==="On target";
  const scale=Math.max(50,value,target.max);
  return <div style={{marginBottom:13}}>
    <div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap",fontSize:12,marginBottom:5}}>
      <span style={{color:D.text}}>{label}</span>
      <span style={{color:ok?D.green:D.amber}}>{status} · {p1(value)} vs {rangeText(target)}</span>
    </div>
    <div style={{position:"relative",height:8,borderRadius:4,background:D.panel3}}>
      <div style={{width:value/scale*100+"%",height:"100%",borderRadius:"0 4px 4px 0",background:SERIES[0]}}/>
      {[...new Set([target.min,target.max])].map(t=><div key={t} style={{position:"absolute",left:`calc(${t/scale*100}% - 1px)`,top:-3,width:2,height:14,background:D.text}}/>)}
    </div>
  </div>;
}

function TargetEditor({targets,onChange}){
  const set=(k,f,raw)=>{
    const v=raw===""?(f==="limit"?null:0):Math.min(100,Math.max(0,Number(raw)));
    onChange({...targets,[k]:{...targets[k],[f]:v}});
  };
  return <div style={{display:"grid",gridTemplateColumns:"minmax(90px,1fr) repeat(3,58px)",gap:6,alignItems:"center",fontSize:12,color:MUTED}}>
    <span/><span>Min %</span><span>Max %</span><span>Position</span>
    {Object.keys(DEFAULT_TARGETS).flatMap(k=>{
      const label=k==="nonUS"?"Non-US":CATS[k].label;
      return[<span key={k} style={{color:D.text}}>{label}</span>,...["min","max","limit"].map(f=>
        f==="limit"&&(k==="cash"||k==="nonUS")?<span key={k+f}/>:
        <input key={k+f} type="number" min="0" max="100" aria-label={label+" "+(f==="limit"?"largest position":f)+" percent"} placeholder="none"
          value={targets[k][f]??""} onChange={e=>set(k,f,e.target.value)} style={{...field,padding:"6px",width:"100%"}}/>)];
    })}
  </div>;
}

// -- LINKED ACCOUNTS -------------------------------------------
// status: loading | linked | not_configured | not_owner | error
function useTrading212(token){
  const [state,setState]=useState({status:"loading",accounts:[]});
  const tokenRef=useRef(token);
  tokenRef.current=token;
  const refresh=useCallback(async()=>{
    try{
      const r=await fetch("/api/trading212",{headers:{Authorization:"Bearer "+tokenRef.current},signal:AbortSignal.timeout(25000)});
      if(!r.ok)throw new Error();
      const d=await r.json();
      setState({status:d.status,accounts:d.accounts||[],at:new Date()});
    }catch{
      // Keep the last good figures, but say they're out of date
      setState(s=>s.accounts.length?{...s,stale:true}:{status:"error",accounts:[]});
    }
  },[]);
  useEffect(()=>{refresh();const id=setInterval(refresh,60000);return()=>clearInterval(id);},[refresh]);
  return{...state,refresh};
}

function Accounts({link,rows,money,cash,onCash,hide}){
  const text={
    loading:"Checking Trading 212…",
    linked:"Linked to Trading 212, read only."+(link.at?" Updated "+link.at.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"})+".":""),
    not_configured:"Trading 212 isn't linked yet, so this uses your logged trades. Add the API keys in Vercel to link it.",
    not_owner:"Showing your logged trades.",
    error:"Couldn't reach Trading 212, so this uses your logged trades.",
  }[link.status];
  return <section style={card}>
    <Title right={<button style={button} onClick={link.refresh}>Refresh</button>}>Accounts</Title>
    <p style={{fontSize:12,color:MUTED,marginBottom:10,lineHeight:1.6}}>{text}</p>
    {rows.map(r=><div key={r.acct} style={{display:"flex",justifyContent:"space-between",gap:10,padding:"9px 0",borderBottom:"1px solid "+D.border,fontSize:13}}>
      <div><div style={{color:D.text}}>{r.acct}</div><div style={{fontSize:12,color:MUTED}}>{r.linked?money(r.cash)+" cash":"Logged trades"}</div></div>
      <div style={{textAlign:"right"}}><div style={{color:D.text,fontWeight:600}}>{money(r.value+r.cash)}</div>
        <div style={{fontSize:12,color:r.pnl>=0?D.green:D.red}}>{hide?"":signed(r.pnl)}</div></div>
    </div>)}
    {link.status!=="linked"&&<label style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,fontSize:13,color:D.text,marginTop:12}}>Cash to invest
      {hide?<span>{money(cash)}</span>:<span>£ <input key={cash} type="number" min="0" step="any" defaultValue={cash} style={{...field,width:120,textAlign:"right"}}
        onKeyDown={e=>e.key==="Enter"&&e.currentTarget.blur()} onBlur={e=>{const v=parseFloat(e.target.value);if(v>=0)onCash(v);else e.target.value=cash;}}/></span>}
    </label>}
  </section>;
}

function Reviews({holdings,tags,onOpen,patreon,onPatreon}){
  const [editing,setEditing]=useState(false);
  const [draft,setDraft]=useState(patreon);
  const url=patreonUrl(patreon);
  const order=[...holdings].sort((a,b)=>(tags[a.ticker]?.reviewed||"").localeCompare(tags[b.ticker]?.reviewed||"")||b.value-a.value);
  return <section style={card}>
    <Title>Review tracker</Title>
    {editing||!url?<form onSubmit={e=>{e.preventDefault();const u=patreonUrl(draft.trim());if(u){onPatreon(u);setEditing(false);}}} style={{marginBottom:12}}>
      <label style={{fontSize:12,color:MUTED}}>The Long Investor's Patreon page
        <input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="patreon.com/…" style={{...field,display:"block",width:"100%",margin:"6px 0 8px"}}/></label>
      <button disabled={!patreonUrl(draft.trim())} style={{...button,opacity:patreonUrl(draft.trim())?1:0.5}}>Save link</button>
    </form>:<div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>
      <a href={url} target="_blank" rel="noopener noreferrer" style={{...button,textDecoration:"none"}}>Open The Long Investor</a>
      <button style={{...button,color:MUTED}} onClick={()=>{setDraft(patreon);setEditing(true);}}>Change link</button>
    </div>}
    {!order.length&&<p style={{fontSize:13,color:MUTED}}>Your holdings appear here to review.</p>}
    <div style={{maxHeight:340,overflowY:"auto"}}>{order.map(h=>{
      const t=tags[h.ticker]||{},[status,color]=reviewStatus(t.reviewed);
      return <div key={h.ticker} style={{display:"flex",alignItems:"center",gap:10,padding:"9px 0",borderBottom:"1px solid "+D.border}}>
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontSize:13,color:D.text}}><strong>{h.ticker}</strong> <span style={{fontSize:12,color}}>{status}</span></div>
          {t.note&&<div style={{fontSize:12,color:MUTED,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{t.note}</div>}
          {patreonUrl(t.post)&&<a href={patreonUrl(t.post)} target="_blank" rel="noopener noreferrer" style={{fontSize:12,color:D.cyan}}>Long Investor post</a>}
        </div>
        <button style={button} aria-label={"Review "+h.ticker} onClick={()=>onOpen(h.ticker)}>Review</button>
      </div>;
    })}</div>
  </section>;
}

// -- PAGE ------------------------------------------------------
export default function PortfolioReview({userId,token,tradePositions,livePrices,liveRate,tradesLoaded,pricesIn,hide,setHide}){
  const key="review:"+userId;
  const link=useTrading212(token);
  const [state,setState]=useState(()=>load(key));
  const [saveError,setSaveError]=useState(false);
  const [view,setView]=useState("holding");
  const [topN,setTopN]=useState(10);
  const [editing,setEditing]=useState(false);
  const [chart,setChart]=useState(null);
  const {tags,targets,history,patreon}=state;

  // A linked account replaces any trades logged against the same account, so nothing counts twice
  const linked=link.accounts;
  const logged=useMemo(()=>tradePositions.filter(p=>!linked.some(a=>a.acct===p.acct)),[tradePositions,linked]);
  const positions=useMemo(()=>[...linked.flatMap(a=>a.positions),...logged],[linked,logged]);
  const cash=link.status==="linked"?linked.reduce((s,a)=>s+a.cash,0):state.cash;
  const failed=linked.filter(a=>a.error);
  const settled=["linked","not_configured","not_owner"].includes(link.status)&&!failed.length&&!link.stale;
  const ready=settled&&tradesLoaded&&(!logged.length||(pricesIn&&liveRate!=null));
  const accountRows=useMemo(()=>[...new Set([...linked.map(a=>a.acct),...logged.map(p=>p.acct)])].map(acct=>{
    const ps=positions.filter(p=>p.acct===acct),l=linked.find(a=>a.acct===acct);
    const value=ps.reduce((s,p)=>s+p.liveValueGBP,0);
    return{acct,linked:!!l,failed:!!l?.error,cash:l?.cash||0,value,pnl:value-ps.reduce((s,p)=>s+p.costBasisGBP,0)};
  }).filter(r=>!r.failed),[linked,logged,positions]);
  const patch=p=>setState(s=>({...s,...p}));
  const tag=(ticker,p)=>setState(s=>({...s,tags:{...s.tags,[ticker]:{...s.tags[ticker],...p}}}));
  const money=n=>hide?"£•••••":gbpD(n);

  useEffect(()=>{
    try{localStorage.setItem(key,JSON.stringify(state));setSaveError(false);}
    catch{setSaveError(true);}
  },[key,state]);

  const m=useMemo(()=>{
    const by={};
    positions.forEach(p=>{
      const h=by[p.ticker]||={ticker:p.ticker,name:p.name||"",tv:p.tv,shares:0,cost:0,value:0,priced:true};
      h.shares+=p.shares;h.cost+=p.costBasisGBP;h.value+=p.liveValueGBP;
      if(logged.includes(p)&&!livePrices[p.ticker])h.priced=false;
    });
    const invested=Object.values(by).reduce((s,h)=>s+h.value,0);
    const cost=Object.values(by).reduce((s,h)=>s+h.cost,0);
    const portfolio=invested+cash;
    const holdings=Object.values(by).map(h=>({
      ...h,weight:portfolio?h.value/portfolio*100:0,
      cat:tags[h.ticker]?.cat||(CRYPTO.includes(h.ticker)?"crypto":"none"),nonUS:!!tags[h.ticker]?.nonUS,
    })).sort((a,b)=>b.value-a.value);
    const catValue=Object.fromEntries(Object.keys(CATS).map(c=>[c,c==="cash"?cash:holdings.filter(h=>h.cat===c).reduce((s,h)=>s+h.value,0)]));
    return{holdings,invested,cost,portfolio,catValue,nonUS:holdings.filter(h=>h.nonUS).reduce((s,h)=>s+h.value,0)};
  },[cash,positions,logged,livePrices,tags]);

  // One snapshot a day, and only once trades and prices have loaded
  const hasData=cash>0||positions.length>0;
  useEffect(()=>{
    if(!ready||!hasData)return;
    const d=today(),v=Math.round(m.portfolio*100)/100;
    setState(s=>s.history.some(h=>h.d===d&&h.v===v)?s:{...s,history:[...s.history.filter(h=>h.d!==d),{d,v}].sort((a,b)=>a.d<b.d?-1:1)});
  },[ready,hasData,m.portfolio]);

  const slices=useMemo(()=>{
    let rows;
    if(view==="category")rows=Object.entries(CATS).map(([k,c])=>({key:k,...c,value:m.catValue[k]}));
    else if(view==="account")rows=[...ACCT_TYPES.map((a,i)=>({key:a,label:a,color:SERIES[i],value:positions.filter(p=>(ACCT_TYPES.includes(p.acct)?p.acct:"Other")===a).reduce((s,p)=>s+p.liveValueGBP,0)})),
      {key:"cash",label:"Cash",color:SERIES[6],value:cash}];
    else{
      const all=[...m.holdings.map(h=>({key:h.ticker,label:h.ticker,value:h.value})),{key:"__cash",label:"Cash",value:cash}].sort((a,b)=>b.value-a.value);
      rows=all.slice(0,7).map((r,i)=>({...r,color:SERIES[i]}));
      rows.push({key:"__other",label:"Other",color:GREY,value:all.slice(7).reduce((s,r)=>s+r.value,0)});
    }
    return rows.filter(r=>r.value>0);
  },[view,m,positions,cash]);

  const pnl=m.invested-m.cost;
  const top=m.holdings.slice(0,topN);
  const weightOf=list=>list.reduce((s,h)=>s+h.weight,0);
  const share=v=>m.portfolio?v/m.portfolio*100:0;
  const unpriced=pricesIn?m.holdings.filter(h=>!h.priced).map(h=>h.ticker):[];
  const outside=share(m.catValue.crypto+m.catValue.none);
  const due=m.holdings.filter(h=>!(tags[h.ticker]?.reviewed&&daysSince(tags[h.ticker].reviewed)<=REVIEW_DAYS)).length;
  const open=m.holdings.find(h=>h.ticker===chart);
  const tape=m.holdings.slice(0,15).map(h=>({proName:tvSymbol(h,tags),title:h.ticker}));
  const grid=min=>({display:"grid",gridTemplateColumns:`repeat(auto-fit,minmax(min(100%,${min}px),1fr))`,gap:14,marginBottom:16});
  const th={padding:"8px 10px",fontWeight:500,color:MUTED,textAlign:"right",whiteSpace:"nowrap"};
  const td={padding:"8px 10px",textAlign:"right",whiteSpace:"nowrap",color:D.text2,fontVariantNumeric:"tabular-nums"};
  const linkStyle={background:"none",border:"none",padding:0,cursor:"pointer",color:D.cyan,fontWeight:600,fontSize:"inherit",fontFamily:D.sans};

  const sizeCheck=h=>{
    const limit=targets[h.cat]?.limit;
    if(h.cat==="none")return["Pick a category",MUTED];
    if(limit==null)return["No limit",MUTED];
    return h.weight>limit?[`Over ${limit}% limit`,D.amber]:["In range",D.green];
  };

  return <div>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:14}}>
      <span style={{fontSize:12,color:MUTED}}>Notes, categories and history are saved in this browser only.</span>
      <button style={button} aria-pressed={hide} onClick={()=>setHide(!hide)}>{hide?"Show amounts":"Hide amounts"}</button>
    </div>
    {saveError&&<p role="alert" style={{color:D.amber,fontSize:13,marginBottom:12}}>Your changes couldn't be saved in this browser. They'll be lost when you close the page.</p>}
    {pricesIn&&logged.length>0&&!liveRate&&<p style={{color:D.amber,fontSize:13,marginBottom:12}}>No live exchange rate, so $ prices convert at {FX}. Today's value won't be added to your history.</p>}
    {failed.map(a=><p key={a.acct} role="alert" style={{color:D.amber,fontSize:13,marginBottom:12}}>Couldn't load your {a.acct} account: {a.error}. It's missing from the totals below.</p>)}
    {link.stale&&<p role="alert" style={{color:D.amber,fontSize:13,marginBottom:12}}>Couldn't refresh Trading 212. Showing figures from {link.at.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"})}.</p>}
    {unpriced.length>0&&<p style={{color:D.amber,fontSize:13,marginBottom:12}}>No live price for {unpriced.join(", ")}. Totals use your last buy price instead.</p>}

    <div style={grid(170)}>
      <Stat hero label="Portfolio value" value={money(m.portfolio)} sub={link.status==="loading"?"Loading your accounts":m.holdings.length+(m.holdings.length===1?" holding":" holdings")}/>
      <Stat label="Unrealised P&L" value={hide?money(0):signed(pnl)} sub={m.cost?(pnl>=0?"+":"")+p1(pnl/m.cost*100)+" return":"No holdings yet"} subColor={m.cost?(pnl>=0?D.green:D.red):MUTED}/>
      <Stat label="Cash" value={money(cash)} sub={p1(share(cash))+" of portfolio"}/>
      <Stat label="Due a review" value={due} sub={"not reviewed in "+REVIEW_DAYS+" days"}/>
      <Stat label="Top 10 concentration" value={p1(weightOf(m.holdings.slice(0,10)))} sub="of portfolio, cash included"/>
    </div>

    {tape.length>0&&<div style={{marginBottom:16}}><TradingView widget="ticker-tape" height={76} config={{symbols:tape,showSymbolLogo:true,isTransparent:true,displayMode:"adaptive",colorTheme:"dark",locale:"en"}}/></div>}

    {open&&<HoldingPanel key={chart} holding={open} tag={tags[chart]||{}} symbol={tvSymbol(open,tags)} onTag={p=>tag(chart,p)} onClose={()=>setChart(null)}/>}

    <div style={grid(320)}>
      <section style={card}><Title>Portfolio value over time</Title><History points={history} money={money} hide={hide}/></section>
      <Accounts link={link} rows={accountRows} money={money} hide={hide} cash={state.cash} onCash={cash=>patch({cash})}/>
      <Reviews holdings={m.holdings} tags={tags} onOpen={setChart} patreon={patreon} onPatreon={patreon=>patch({patreon})}/>
    </div>

    <div style={grid(320)}>
      <section style={card}>
        <Title>Allocation</Title>
        <div style={{marginBottom:14}}><Tabs value={view} onChange={setView} options={[["holding","Holding"],["category","Category"],["account","Account"]]}/></div>
        <Allocation key={view} rows={slices} money={money}/>
      </section>

      <section style={card}>
        <Title>Top holdings</Title>
        <div style={{marginBottom:14}}><Tabs value={topN} onChange={setTopN} options={[[5,"Top 5"],[10,"Top 10"],[15,"Top 15"],[Infinity,"All"]]}/></div>
        {!top.length&&<p style={{fontSize:13,color:MUTED}}>Link Trading 212 or log a trade to see your holdings here.</p>}
        {top.map(h=>(
          <div key={h.ticker} style={{marginBottom:10}} title={h.ticker+": "+money(h.value)+", "+p1(h.weight)}>
            <div style={{display:"flex",justifyContent:"space-between",fontSize:12,marginBottom:4}}>
              <button style={linkStyle} aria-label={"Open "+h.ticker+" chart"} onClick={()=>setChart(h.ticker)}>{h.ticker}</button>
              <span style={{color:MUTED}}>{money(h.value)} · <strong style={{color:D.text}}>{p1(h.weight)}</strong></span>
            </div>
            <div style={{height:6,borderRadius:3,background:D.panel3}}><div style={{height:"100%",width:(top[0].value?h.value/top[0].value*100:0)+"%",borderRadius:"0 3px 3px 0",background:SERIES[0]}}/></div>
          </div>
        ))}
        {top.length>0&&<div style={{display:"flex",justifyContent:"space-between",fontSize:12,fontWeight:600,color:D.text,marginTop:12}}><span>Total of {top.length}</span><span>{p1(weightOf(top))}</span></div>}
      </section>

      <section style={card}>
        <Title right={<button style={button} onClick={()=>setEditing(!editing)}>{editing?"Done":"Edit targets"}</button>}>TLI benchmark</Title>
        {editing?<TargetEditor targets={targets} onChange={targets=>patch({targets})}/>:<>
          <p style={{fontSize:12,color:MUTED,marginBottom:14}}>{p1(outside)} is crypto or unclassified, outside the categories. Single-figure targets allow {TOLERANCE} points either way.</p>
          {Object.keys(CATS).filter(c=>targets[c]).map(c=><Benchmark key={c} label={CATS[c].label} value={share(m.catValue[c])} target={targets[c]}/>)}
          <div style={{fontSize:12,fontWeight:600,color:D.text,margin:"18px 0 10px"}}>International exposure (overlaps the above)</div>
          <Benchmark label="Non-US holdings" value={share(m.nonUS)} target={targets.nonUS}/>
        </>}
      </section>
    </div>

    {m.holdings.length>0&&<section style={card}>
      <Title>Holdings and position sizing</Title>
      <p style={{fontSize:12,color:MUTED,marginBottom:10}}>Pick a category for each holding. Tap a ticker for its live chart and your review.{logged.length>0&&liveRate?` Logged trades are valued at $${liveRate.toFixed(4)} to £1.`:""}</p>
      <div style={{overflowX:"auto"}}>
        <table style={{borderCollapse:"collapse",width:"100%",fontSize:12}}>
          <thead><tr>{["Ticker","Quantity","Avg entry £","Cost","Value","P&L","Return","Weight","Category","Non-US","Size check"].map((h,i)=><th key={h} scope="col" style={{...th,textAlign:i?"right":"left"}}>{h}</th>)}</tr></thead>
          <tbody>{m.holdings.map(h=>{
            const gain=h.value-h.cost,c=gain>=0?D.green:D.red,[check,cc]=sizeCheck(h),avg=h.cost/h.shares;
            return <tr key={h.ticker} style={{borderTop:"1px solid "+D.border}}>
              <td style={{...td,textAlign:"left"}}><button style={linkStyle} aria-label={"Open "+h.ticker+" chart"} onClick={()=>setChart(h.ticker)}>{h.ticker}</button></td>
              <td style={td}>{hide?"•••":h.shares.toLocaleString("en-GB",{maximumFractionDigits:4})}</td>
              <td style={td}>{gbp(avg)}</td>
              <td style={td}>{money(h.cost)}</td><td style={td}>{money(h.value)}</td>
              <td style={{...td,color:c}}>{hide?money(0):signed(gain)}</td>
              <td style={{...td,color:c}}>{h.cost?(gain>=0?"+":"")+p1(gain/h.cost*100):"–"}</td>
              <td style={{...td,color:D.text,fontWeight:600}}>{p1(h.weight)}</td>
              <td style={td}><select aria-label={h.ticker+" category"} value={h.cat} onChange={e=>tag(h.ticker,{cat:e.target.value})} style={{...field,padding:"6px 8px",fontSize:12}}>
                {Object.entries(CATS).filter(([k])=>k!=="cash").map(([k,x])=><option key={k} value={k}>{x.label}</option>)}</select></td>
              <td style={td}><input type="checkbox" aria-label={h.ticker+" is non-US"} checked={h.nonUS} onChange={e=>tag(h.ticker,{nonUS:e.target.checked})} style={{width:18,height:18}}/></td>
              <td style={{...td,color:cc}}>{check}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </section>}
  </div>;
}
