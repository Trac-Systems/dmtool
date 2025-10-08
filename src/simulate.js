const path = require('path');
const fs = require('fs');
const http = require('http');
const { readJSON, writeJSON, listFiles } = require('./utils/io');
const { rfloat } = require('./utils/hash');

// Gate logic (same as build template)
function lastDigitsStr(n,k){ const s=String(Math.abs(n)); return s.slice(-k); }
const SQUARES3=(()=>{ const set=new Set(); for(let i=10;i<=31;i++){ const v=i*i; if(v>=100&&v<=999) set.add(String(v)); } return set; })();
function gatesFor(blk){ const s=lastDigitsStr(blk,6); let pal4=false; for(let i=0;i+3<s.length;i++){ const a=s[i],b=s[i+1],c=s[i+2],d=s[i+3]; if(a===d && b===c){ pal4=true; break; } } let square3=false; for(let i=0;i+2<s.length;i++){ if(SQUARES3.has(s.slice(i,i+3))){ square3=true; break; } } let tz=0; let t=blk; while(t%10===0 && t>0){ tz++; t=Math.floor(t/10);} let run4=false; { let r=1; for(let i=1;i<s.length;i++){ if(s[i]===s[i-1]){ r++; if(r>=4){ run4=true; break; } } else r=1; } } function isPrime3(n){ if(n<2) return false; for(let i=2;i*i<=n;i++){ if(n%i===0) return false; } return true; } const tail=blk%1000; const rarePrime=isPrime3(tail) && [1,3,7].includes(tail%10); const mod97=[0,1].includes(blk%97); return { pal4:()=>pal4, square3:()=>square3, tz2:()=>tz>=2, tz3:()=>tz>=3, run4:()=>run4, rarePrime:()=>rarePrime, mod97:()=>mod97, mod1000_in:(arr)=>arr.includes(blk%1000)} }
function evalRule(rule, blk){ const g=gatesFor(blk); if(typeof rule==='string'){ return (g[rule] && g[rule]()); } if(Array.isArray(rule)){ return rule.every(r=>evalRule(r,blk)); } if(rule && typeof rule==='object'){ if(rule.any) return rule.any.some(r=>evalRule(r,blk)); if(rule.all) return rule.all.every(r=>evalRule(r,blk)); if(rule.mod1000_in) return g.mod1000_in(rule.mod1000_in); } return false; }
function allowedGroupsFor(folderKey, rules, blk){ const fr = (rules && rules[folderKey]) || {}; const base=new Set(['common','uncommon']); if(fr.rare && evalRule(fr.rare, blk)) base.add('rare'); if(fr.mythic && evalRule(fr.mythic, blk)) base.add('mythic'); return base; }

// HTTP helpers for minted-set mode
function httpGet(host, pathname){
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, host);
    const req = http.get(url, (res) => {
      let data=''; res.setEncoding('utf8'); res.on('data', c=>data+=c);
      res.on('end', ()=>{ try { resolve(JSON.parse(data)); } catch(e){ resolve(data); } });
    });
    req.on('error', reject);
  });
}
async function fetchMintedBlocks({ host, ticker, unique=true }){
  const lenResp = await httpGet(host, `/r/tap/getTickerMintListLength/${ticker}`);
  const total = (typeof lenResp === 'number') ? lenResp : Number(lenResp && lenResp.result);
  const page = 500;
  const blocks=[];
  for(let offset=0; offset<total; offset+=page){
    const resp = await httpGet(host, `/r/tap/getTickerMintList/${ticker}?offset=${offset}&max=${page}`);
    const arr = Array.isArray(resp) ? resp : (resp && resp.result);
    if (!Array.isArray(arr)) continue;
    for (const m of arr){ if(m && m.fail===false){ const b = Number(m.dmtblck || m.blck || m.blk || 0); if(Number.isFinite(b)&&b>0) blocks.push(b); } }
  }
  return unique ? Array.from(new Set(blocks)) : blocks;
}

async function simulate({ configPath, sample=20000, start=600000, end=900000, ticker, host, unique=true }){
  const projectRoot = path.resolve(__dirname, '..');
  const cfg = readJSON(path.resolve(projectRoot, configPath || 'dmtool.config.json'));
  if (!cfg) throw new Error('Config not found');
  const layersRoot = path.resolve(projectRoot, cfg.layersRoot);
  const cat = cfg.category;
  const weights = (cfg.weightsPath && readJSON(path.resolve(projectRoot, cfg.weightsPath))) || {};
  const rules = cfg.folderRules || {};
  const folders = cfg.folders.map(f => ({ key: `${cat}.${f.key}`, files: listFiles(layersRoot, f.path) }));
  const meta = {};
  for (const f of folders){
    meta[f.key] = f.files.map(file => { const name=path.basename(file); const e=(weights[f.key]&&weights[f.key][name])||{group:'common', w:1}; return { name, group:e.group||'common', w:Number(e.w||1) }; });
  }
  const tally = {}; for (const f of folders){ tally[f.key] = { common:0, uncommon:0, rare:0, mythic:0 }; }
  const gatesTally = {}; for (const f of folders){ gatesTally[f.key] = { rare:0, mythic:0 }; }

  let s = 0x12345678;
  function rnd(){ s ^= s<<13; s ^= s>>>17; s ^= s<<5; return (s>>>0)/4294967296; }
  let mode='sampled'; let blocks=[];
  if (ticker){
    mode='minted';
    if (!host) host = cfg.ordTapHost || 'http://localhost:4444';
    blocks = await fetchMintedBlocks({ host, ticker, unique: unique!==false });
  }

  if (mode==='sampled'){
    for (let n=0;n<sample;n++){
      const blk = Math.floor(start + rnd()*(end-start));
      for (let fi=0; fi<folders.length; fi++){
        const f = folders[fi];
        const allowed = allowedGroupsFor(f.key, rules, blk);
        if (allowed.has('rare')) gatesTally[f.key].rare++;
        if (allowed.has('mythic')) gatesTally[f.key].mythic++;
        const m = meta[f.key]; let total=0; for(const e of m){ if(allowed.has(e.group)) total+=e.w; }
        if(total<=0){ tally[f.key].common++; continue; }
        let t = Math.floor(rfloat(blk, 200+fi)*total);
        let idx=0; for(idx=0; idx<m.length; idx++){ const e=m[idx]; const w=allowed.has(e.group)?e.w:0; if(w>0){ if(t<w) break; t-=w; } }
        const g = m[Math.min(idx,m.length-1)].group; tally[f.key][g] = (tally[f.key][g]||0)+1;
      }
    }
  } else {
    for (let bi=0; bi<blocks.length; bi++){
      const blk = blocks[bi];
      for (let fi=0; fi<folders.length; fi++){
        const f = folders[fi];
        const allowed = allowedGroupsFor(f.key, rules, blk);
        if (allowed.has('rare')) gatesTally[f.key].rare++;
        if (allowed.has('mythic')) gatesTally[f.key].mythic++;
        const m = meta[f.key]; let total=0; for(const e of m){ if(allowed.has(e.group)) total+=e.w; }
        if(total<=0){ continue; }
        let t = Math.floor(rfloat(blk, 200+fi)*total);
        let idx=0; for(idx=0; idx<m.length; idx++){ const e=m[idx]; const w=allowed.has(e.group)?e.w:0; if(w>0){ if(t<w) break; t-=w; } }
        const g = m[Math.min(idx,m.length-1)].group; tally[f.key][g] = (tally[f.key][g]||0)+1;
      }
    }
  }

  const baseCount = (mode==='sampled') ? sample : blocks.length;
  const report = { mode, params: (mode==='sampled') ? { sample, start, end } : { ticker, host, unique: unique!==false, total: baseCount }, folders:{} };
  for (const f of folders){ const k=f.key; const tt=tally[k]; const sum=(tt.common||0)+(tt.uncommon||0)+(tt.rare||0)+(tt.mythic||0); report.folders[k]={ counts:tt, percents: { common:(tt.common||0)/Math.max(1,sum), uncommon:(tt.uncommon||0)/Math.max(1,sum), rare:(tt.rare||0)/Math.max(1,sum), mythic:(tt.mythic||0)/Math.max(1,sum) } }; const gt=gatesTally[k]; report.folders[k].gateCounts={ rare:gt.rare||0, mythic:gt.mythic||0 }; report.folders[k].gatePercents={ rare:(gt.rare||0)/Math.max(1,baseCount), mythic:(gt.mythic||0)/Math.max(1,baseCount) }; }
  const outPath = path.resolve(projectRoot, 'out', 'rarity-report.json');
  writeJSON(outPath, report);
  console.log('Rarity report written to', outPath);
}

module.exports = simulate;
