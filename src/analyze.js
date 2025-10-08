const http = require('http');
const path = require('path');
const { writeJSON, readJSON } = require('./utils/io');

function get(host, pathname){
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, host);
    const req = http.get(url, (res) => {
      let data=''; res.setEncoding('utf8'); res.on('data', c=>data+=c);
      res.on('end', ()=>{ try { resolve(JSON.parse(data)); } catch(e){ resolve(data); } });
    });
    req.on('error', reject);
  });
}

function lastDigitsStr(n,k){ const s=String(Math.abs(n)); return s.slice(-k); }
const SQUARES3=(()=>{ const set=new Set(); for(let i=10;i<=31;i++){ const v=i*i; if(v>=100&&v<=999) set.add(String(v)); } return set; })();
function hasPal4(s){ for(let i=0;i+3<s.length;i++){ const a=s[i],b=s[i+1],c=s[i+2],d=s[i+3]; if(a===d && b===c) return true; } return false; }
function hasSquare3(s){ for(let i=0;i+2<s.length;i++){ if(SQUARES3.has(s.slice(i,i+3))) return true; } return false; }
function trailingZeros(n){ let c=0; while(n%10===0 && n>0){ c++; n=Math.floor(n/10);} return c; }
function hasRun4(s){ let r=1; for(let i=1;i<s.length;i++){ if(s[i]===s[i-1]){ r++; if(r>=4) return true; } else r=1; } return false; }
function isPrime3(n){ if(n<2) return false; for(let i=2;i*i<=n;i++){ if(n%i===0) return false; } return true; }
function rarePrimeTail(n){ const t=n%1000; const last=t%10; return isPrime3(t) && [1,3,7].includes(last); }
function mod97Gate(n){ const r=n%97; return r===0||r===1; }

async function analyze({ host, ticker='dmt-natcats', configPath }={}){
  // Load host from config if not provided
  const projectRoot = path.resolve(__dirname, '..');
  if (!host) {
    const cfg = readJSON(path.resolve(projectRoot, configPath || 'dmtool.config.json')) || {};
    host = cfg.ordTapHost || '';
  }
  if (!host) {
    console.log('No ord-tap host configured. Analyze is optional — pass --host or set ordTapHost in dmtool.config.json to run this command.');
    return;
  }
  const lenResp = await get(host, `/r/tap/getTickerMintListLength/${ticker}`);
  const total = (typeof lenResp === 'number') ? lenResp : Number(lenResp && lenResp.result);
  const page = 500;
  let success=0; const blocks=[];
  for(let offset=0; offset<total; offset+=page){
    const resp = await get(host, `/r/tap/getTickerMintList/${ticker}?offset=${offset}&max=${page}`);
    const arr = Array.isArray(resp) ? resp : (resp && resp.result);
    if (!Array.isArray(arr)) continue;
    for (const m of arr){ if(m && m.fail===false){ success++; const b = Number(m.dmtblck || m.blck || m.blk || 0); if(Number.isFinite(b)&&b>0) blocks.push(b); } }
  }
  const uniq = Array.from(new Set(blocks));
  const gates = { pal4:0, square3:0, tz2:0, tz3:0, run4:0, rarePrime:0, mod97:0 };
  for (const blk of uniq){ const s=lastDigitsStr(blk,6); if(hasPal4(s)) gates.pal4++; if(hasSquare3(s)) gates.square3++; const tz=trailingZeros(blk); if(tz>=2) gates.tz2++; if(tz>=3) gates.tz3++; if(hasRun4(s)) gates.run4++; if(rarePrimeTail(blk)) gates.rarePrime++; if(mod97Gate(blk)) gates.mod97++; }
  const rates={}; const N=uniq.length||1; for(const [k,v] of Object.entries(gates)) rates[k]=v/N;
  const report = { ticker, total, success, uniqueBlocks:N, gates, rates };
  const outPath = path.resolve(projectRoot, 'out', 'ticker-gate-report.json');
  writeJSON(outPath, report);
  console.log('Ticker gate report written to', outPath);
  console.log('Rates:', rates);
}

module.exports = analyze;
