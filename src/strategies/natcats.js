/**
 * Strategy: natcats (overview)
 *
 * Purpose
 * - Implements a simple, generic block‑driven gating strategy inspired by Natcats.
 * - Not a copy of Natcats’ exact rules or art; it mirrors the principle only.
 * - Default configs in dmtool reference the Natcats element (content "3b.3b.11.element") with an observed supply of 8,064 mints, but that elementId lives in config and is not used here.
 *
 * What it does
 * - Derives rarity gates from the mint block (blk) using small number‑theoretic hooks:
 *   - pal4 (palindrome substring), square3 (3‑digit perfect square), trailing zeros (tz2/tz3), run4 (repeated digit runs), rarePrime tail (3‑digit prime ending in 1/3/7), mod97, mod1000 membership.
 * - Computes allowed groups per folder key (common/uncommon always; rare/mythic toggled by gates).
 * - Provides a deterministic RNG (`rfloat`) keyed by blk + salt so trait selection is stable and reproducible.
 *
 * Extensibility
 * - You can replace or add strategies in `src/strategies/` and select them via `dmtool.config.json` → `strategy`.
 * - Folder‑level mapping uses key suffixes (e.g., ".bg", ".jacket", ".head", ".eyes", ".hand", ".overlay") to vary gates by trait type while remaining generic.
 */
const { hash32, rfloat } = require('../utils/hash');

function lastDigitsStr(n,k){ const s=String(Math.abs(n)); return s.slice(-k); }
function hasPal4(s){ for(let i=0;i+3<s.length;i++){ const a=s[i],b=s[i+1],c=s[i+2],d=s[i+3]; if(a===d && b===c) return true; } return false; }
const SQUARES3 = (()=>{ const set=new Set(); for(let i=10;i<=31;i++){ const v=i*i; if(v>=100 && v<=999) set.add(String(v)); } return set; })();
function hasSquare3(s){ for(let i=0;i+2<s.length;i++){ if(SQUARES3.has(s.slice(i,i+3))) return true; } return false; }
function trailingZeros(n){ let c=0; while(n%10===0 && n>0){ c++; n=Math.floor(n/10); } return c; }
function hasRun4(s){ let r=1; for(let i=1;i<s.length;i++){ if(s[i]===s[i-1]){ r++; if(r>=4) return true; } else r=1; } return false; }
function isPrime3(n){ if(n<2) return false; for(let i=2;i*i<=n;i++){ if(n%i===0) return false; } return true; }
function rarePrimeTail(n){ const t=n%1000; const last=t%10; return isPrime3(t) && (last===1||last===3||last===7); }
function mod97Gate(n){ const r=n%97; return r===0||r===1; }
function mod1000In(n, arr){ const r=n%1000; return arr.includes(r); }

// Given config folders (category.key space) return allowed groups per folder
function allowedGroupsFor(folderKey, blk){
  const s = lastDigitsStr(blk, 6);
  const pal4 = hasPal4(s);
  const sq3 = hasSquare3(s);
  const tz = trailingZeros(blk);
  const run4 = hasRun4(s);
  const rprime = rarePrimeTail(blk);
  const m97 = mod97Gate(blk);
  const mythicBgHook = mod1000In(blk, [111,222,333,444,555,666,777,888,999]);
  const mythicOvHook = mod1000In(blk, [123,321,999]);
  const base = new Set(['common','uncommon']);
  // heuristic mapping by key suffix
  if (folderKey.endsWith('.bg')){
    if (run4 || tz>=3 || mythicBgHook) base.add('mythic');
    if (pal4 || sq3 || tz>=2 || m97) base.add('rare');
  } else if (folderKey.endsWith('.jacket')){
    if (run4 || tz>=3) base.add('mythic');
    if (pal4 || sq3 || rprime) base.add('rare');
  } else if (folderKey.endsWith('.head')){
    if (pal4 || rprime || (blk%97===0)) base.add('rare');
  } else if (folderKey.endsWith('.eyes')){
    if (sq3 || tz>=2) base.add('rare');
  } else if (folderKey.endsWith('.hand')){
    if (pal4 || rprime) base.add('rare');
  } else if (folderKey.endsWith('.overlay')){
    if (run4 || tz>=3 || mythicOvHook) base.add('mythic');
    if (pal4 || sq3 || tz>=2) base.add('rare');
  }
  return base;
}

module.exports = {
  name: 'natcats',
  allowedGroupsFor,
  rfloat
};
