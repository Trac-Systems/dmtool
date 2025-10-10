const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { readJSON, listFiles, writeJSON } = require('./utils/io');

async function resizeContain(bufOrFile, width, height){
  const img = Buffer.isBuffer(bufOrFile) ? sharp(bufOrFile) : sharp(bufOrFile);
  const out = await img.ensureAlpha().resize({ width, height, fit: 'contain', background: { r:0,g:0,b:0,alpha:0 } }).toBuffer({ resolveWithObject: true });
  return { data: out.data, info: out.info };
}

async function makeAtlas(files, width, targetH, encode){
  const tiles = [];
  let totalH = 0;
  for (const f of files){
    const { data, info } = await resizeContain(f, width, targetH);
    tiles.push({ data, w: info.width, h: info.height });
    totalH += info.height;
  }
  if (!tiles.length){
    const empty = await sharp({ create: { width, height: 1, channels: 4, background: { r:0,g:0,b:0,alpha:0 } } }).png().toBuffer();
    return { mime: 'image/png', width, height: 1, data: empty, rects: [] };
  }
  const base = sharp({ create: { width, height: totalH, channels: 4, background: { r:0,g:0,b:0,alpha:0 } } });
  const composites = []; const rects = []; let y=0;
  for (const t of tiles){ composites.push({ input: t.data, top: y, left: 0 }); rects.push({ x:0, y, w: width, h: t.h }); y += t.h; }
  const composed = base.composite(composites);
  let buf, mime;
  if (encode.kind === 'avif'){
    buf = await composed.avif({ quality: encode.quality ?? 50, effort: 6, chromaSubsampling: '4:2:0' }).toBuffer(); mime = 'image/avif';
  } else if (encode.kind === 'png8'){
    buf = await composed.png({ palette: true, colors: encode.colors ?? 16, compressionLevel: 9 }).toBuffer(); mime = 'image/png';
  } else { // png
    buf = await composed.png({ palette: false, compressionLevel: 9 }).toBuffer(); mime = 'image/png';
  }
  return { mime, width, height: y, data: buf, rects };
}

async function build(opts={}){
  const projectRoot = path.resolve(__dirname, '..');
  const configPath = path.resolve(projectRoot, opts.configPath || 'dmtool.config.json');
  const config = readJSON(configPath);
  if (!config) throw new Error('Config not found: ' + configPath);
  const outDir = path.resolve(projectRoot, 'out');
  fs.mkdirSync(outDir, { recursive: true });

  const layersRoot = path.resolve(projectRoot, config.layersRoot);
  const cat = config.category;
  const brandPath = config.render?.brand?.path ? path.resolve(projectRoot, config.render.brand.path) : null;
  const widthDefault = config.render?.width || 400;
  const compressionCfg = config.compression || { enabled: false };
  const compressionEnabled = (Object.prototype.hasOwnProperty.call(opts, 'compressionEnabled') && opts.compressionEnabled !== undefined)
    ? !!opts.compressionEnabled
    : !!compressionCfg.enabled;
  const maxKB = Number((Object.prototype.hasOwnProperty.call(opts, 'maxKB') && opts.maxKB != null) ? opts.maxKB : (compressionCfg.maxKB || 350));
  // auto-tune removed: rely on explicit profiles/widths/overrides
  const folders = config.folders.map(f => ({ key: `${cat}.${f.key}`, rel: f.path, files: listFiles(layersRoot, f.path) }));
  // Weights/meta
  const weightsPath = path.resolve(projectRoot, config.weightsPath || './weights.json');
  const wjson = (fs.existsSync(weightsPath) ? JSON.parse(fs.readFileSync(weightsPath,'utf8')) : {});
  const META = {};
  for (const f of folders){
    META[f.key] = f.files.map(file => { const name=path.basename(file); const e=(wjson[f.key]&&wjson[f.key][name])||{group:'common', w:1}; return { name, group:e.group||'common', w:Number(e.w||1), abs:file }; });
  }
  // basE91 encoder (Node)
  function b91encode(buf){
    const TABLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!#$%&()*+,./:;<=>?@[]^_' + String.fromCharCode(96) + '{|}~"';
    const B = Buffer.isBuffer(buf)?buf:Buffer.from(buf);
    let b=0,n=0,out='';
    for(let i=0;i<B.length;i++){
      b |= B[i] << n; n += 8;
      if (n > 13){
        let v = b & 8191; if (v > 88){ b >>= 13; n -= 13; } else { v = b & 16383; b >>= 14; n -= 14; }
        out += TABLE[v % 91] + TABLE[Math.floor(v / 91)];
      }
    }
    if (n){ out += TABLE[b % 91]; if (n > 7 || b > 90) out += TABLE[Math.floor(b / 91)]; }
    return out;
  }
  function encHeuristic(key, att){
    const k = key.toLowerCase();
    if (!compressionEnabled) {
      // Non-compression mode: preserve quality; encode as PNG (no palette)
      return { kind: 'png' };
    }
    // Per-folder overrides from config
    const ov = (compressionCfg.overrides && (compressionCfg.overrides[key] || compressionCfg.overrides[k] ||
                compressionCfg.overrides[k.split('.').slice(-1)[0]] || // e.g., 'bg'
                compressionCfg.overrides['.' + k.split('.').slice(-1)[0]])) || null; // e.g., '.bg'
    if (ov) {
      if (ov.kind === 'png8') return { kind: 'png8', colors: Number(ov.colors || ov.palette || 16) };
      if (ov.kind === 'png') return { kind: 'png' };
      if (ov.kind === 'avif') return { kind: 'avif', quality: Number(ov.q || ov.quality || 40) };
    }
    if (k.includes('outline') || k.includes('line')) return { kind: 'png8', colors: att.OUT_COL || 20 };
    if (k.includes('.bg') || k.includes('background')) return { kind: 'avif', quality: att.BG_Q || 16 };
    return { kind: 'avif', quality: att.FG_Q || 42 };
  }
  // Build compression attempts: if user provided profiles in config.compression.profiles, use them; otherwise defaults.
  let attempts;
  if (compressionEnabled) {
    if (Array.isArray(compressionCfg.profiles) && compressionCfg.profiles.length > 0) {
      // Normalize provided profiles to expected shape; ensure width default fallback
      attempts = compressionCfg.profiles.map(p => {
        const inherit = (p.W === undefined || p.W === null || p.W === 'inherit');
        const W = inherit ? widthDefault : Number(p.W);
        return {
          W,
          BG_Q: Number(p.BG_Q ?? 14),
          FG_Q: Number(p.FG_Q ?? 40),
          OUT_COL: Number(p.OUT_COL ?? 16),
          BRAND_COL: Number(p.BRAND_COL ?? 6)
        };
      });
    } else if (Array.isArray(compressionCfg.widths) && compressionCfg.widths.length > 0) {
      // Generate attempts for provided widths with default quality tiers
      attempts = [];
      for (const W of compressionCfg.widths.map(w=>Number(w))) {
        attempts.push({ W, BG_Q: 14, FG_Q: 40, OUT_COL: 16, BRAND_COL: 6 });
        attempts.push({ W, BG_Q: 12, FG_Q: 38, OUT_COL: 12, BRAND_COL: 6 });
      }
    } else {
      attempts = [
        { W: widthDefault, BG_Q: 14, FG_Q: 40, OUT_COL: 16, BRAND_COL: 6 },
        { W: widthDefault, BG_Q: 12, FG_Q: 38, OUT_COL: 12, BRAND_COL: 6 },
        { W: Math.max(360, Math.round(widthDefault*0.9)), BG_Q: 12, FG_Q: 38, OUT_COL: 12, BRAND_COL: 6 },
        { W: 360, BG_Q: 12, FG_Q: 36, OUT_COL: 12, BRAND_COL: 6 }
      ];
    }
  } else {
    // Non-compression mode: single attempt using configured width; no quality downgrades or width fallback
    attempts = [ { W: widthDefault } ];
  }
  let chosen=null, html='';
  for (const att of attempts){
    async function probeH(file){ const out = await sharp(file).ensureAlpha().resize({ width: att.W, fit:'inside', background:{r:0,g:0,b:0,alpha:0} }).toBuffer({ resolveWithObject: true }); return out.info.height || att.W; }
    const heights = {}; for (const f of folders){ const m=META[f.key]; heights[f.key] = (m && m[0]) ? await probeH(m[0].abs) : att.W; }
    const PACK = { folders: folders.map(f=>f.key), atlases:{}, meta:{}, rules: config.folderRules || {}, render:{ width: att.W, brand: null } };
    for (const f of folders){
      const key = f.key;
      const files = META[key].map(m => m.abs);
      const enc = encHeuristic(key, att);
      const atlas = await makeAtlas(files, att.W, heights[key], enc);
      PACK.atlases[key] = { mime: atlas.mime, width: atlas.width, height: atlas.height, enc: 'b91', data: b91encode(atlas.data), rects: atlas.rects };
      PACK.meta[key] = META[key].map(({ name, group, w }) => ({ name, group, w }));
    }
    if (brandPath && fs.existsSync(brandPath)){
      const brandW = Math.round(att.W * 0.12);
      let bbuf;
      if (compressionEnabled) {
        const brandColors = (compressionCfg.brand && Number(compressionCfg.brand.colors)) || (att.BRAND_COL || 6);
        bbuf = await sharp(brandPath).ensureAlpha().resize({ width: brandW, fit: 'inside', background: { r:0,g:0,b:0,alpha:0 } }).png({ palette: true, colors: brandColors, compressionLevel: 9 }).toBuffer();
      } else {
        bbuf = await sharp(brandPath).ensureAlpha().resize({ width: brandW, fit: 'inside', background: { r:0,g:0,b:0,alpha:0 } }).png({ palette: false, compressionLevel: 9 }).toBuffer();
      }
      PACK.render.brand = { mime: 'image/png', enc: 'b91', data: b91encode(bbuf), width: brandW };
    }
    const htmlTry = template(PACK); const size = Buffer.byteLength(htmlTry);
    if (size <= maxKB*1024){
      html=htmlTry; chosen=att;
      console.log(`Selected compression profile: W=${att.W}, BG_Q=${att.BG_Q ?? 'n/a'}, FG_Q=${att.FG_Q ?? 'n/a'}, OUT_COL=${att.OUT_COL ?? 'n/a'}, BRAND_COL=${att.BRAND_COL ?? 'n/a'} (size ${(size/1024).toFixed(1)} KB)`);
      break;
    }
    html=htmlTry; // keep last
  }
  // no auto-tune: if no profile meets maxKB, we warn and keep last attempt
  if (!chosen){ console.warn(`Warning: renderer exceeds ${maxKB}KB cap. Consider reducing width or asset complexity, or adjust compression profiles/overrides.`); }
  const outPath = path.resolve(projectRoot, opts.outPath || path.join('out','renderer.html'));
  fs.writeFileSync(outPath, html);
  console.log(`Renderer written to ${outPath} (${(Buffer.byteLength(html)/1024).toFixed(1)} KB)`);
}

function template(PACK){
  const json = JSON.stringify(PACK);
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  html,body{margin:0;background:#000;color:#fff;font-family:monospace}
  #wrap{width:100%;max-width:${PACK.render.width}px;min-height:100vh;margin:0 auto;box-sizing:border-box;padding:0;display:flex;justify-content:center;align-items:center}
  #cv{image-rendering:pixelated;width:100%;height:auto;display:block}
</style>
</head><body>
<div id="wrap"><canvas id="cv"></canvas></div>
<div style="position:fixed;left:8px;top:8px"><input id="blk" type="number" placeholder="blk"/></div>
<!-- Natcats UNAT pattern: set 'mint' to the mint inscription id when deployed; keep default for preview mode -->
<script id="preview" mint="MINT_INSCRIPTION_ID"></script>
<script>
const PACK=${json};
function hash32(x){ x|=0; x^=x>>>16; x=Math.imul(x,0x7feb352d); x^=x>>>15; x=Math.imul(x,0x846ca68b); x^=x>>>16; return x>>>0; }
function rfloat(blk,salt){ const s=(salt|0)*0x9e3779b9; const z=hash32((blk|0)^s); return z/4294967296; }
function pickWeighted(meta, allowed, blk, salt){ if(!meta.length) return 0; let total=0; for(const e of meta){ if(allowed.has(e.group||'common')) total+=Number(e.w||1);} if(total<=0) return 0; let t=Math.floor(rfloat(blk,salt)*total); for(let i=0;i<meta.length;i++){ const e=meta[i]; const w=allowed.has(e.group||'common')?Number(e.w||1):0; if(w>0){ if(t<w) return i; t-=w; } } return meta.length-1; }
function lastDigitsStr(n,k){ const s=String(Math.abs(n)); return s.slice(-k); }
const SQUARES3=(()=>{ const set=new Set(); for(let i=10;i<=31;i++){ const v=i*i; if(v>=100&&v<=999) set.add(String(v)); } return set; })();
function gatesFor(blk){ const s=lastDigitsStr(blk,6); let pal4=false; for(let i=0;i+3<s.length;i++){ const a=s[i],b=s[i+1],c=s[i+2],d=s[i+3]; if(a===d && b===c){ pal4=true; break; } } let square3=false; for(let i=0;i+2<s.length;i++){ if(SQUARES3.has(s.slice(i,i+3))){ square3=true; break; } } let tz=0; let t=blk; while(t%10===0 && t>0){ tz++; t=Math.floor(t/10);} let run4=false; { let r=1; for(let i=1;i<s.length;i++){ if(s[i]===s[i-1]){ r++; if(r>=4){ run4=true; break; } } else r=1; } } function isPrime3(n){ if(n<2) return false; for(let i=2;i*i<=n;i++){ if(n%i===0) return false; } return true; } const tail=blk%1000; const rarePrime=isPrime3(tail) && [1,3,7].includes(tail%10); const mod97=[0,1].includes(blk%97); return { pal4:s=>pal4, square3:s=>square3, tz2:s=>tz>=2, tz3:s=>tz>=3, run4:s=>run4, rarePrime:s=>rarePrime, mod97:s=>mod97, mod1000_in:(arr)=>arr.includes(blk%1000) } }
function evalRule(rule, blk){ const g=gatesFor(blk); if(typeof rule==='string'){ return (g[rule] && g[rule]()); } if(Array.isArray(rule)){ return rule.every(r=>evalRule(r,blk)); } if(rule && typeof rule==='object'){ if(rule.any) return rule.any.some(r=>evalRule(r,blk)); if(rule.all) return rule.all.every(r=>evalRule(r,blk)); if(rule.mod1000_in) return g.mod1000_in(rule.mod1000_in); } return false; }
function allowedGroupsFor(folderKey, blk){ const rules=PACK.rules && PACK.rules[folderKey] || {}; const base=new Set(['common','uncommon']); if(rules.rare && evalRule(rules.rare, blk)) base.add('rare'); if(rules.mythic && evalRule(rules.mythic, blk)) base.add('mythic'); return base; }
// basE91 decoder
const B91_TABLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!#$%&()*+,./:;<=>?@[]^_' + String.fromCharCode(96) + '{|}~"';
const B91_DEC = (()=>{ const d=new Int16Array(256); d.fill(-1); for(let i=0;i<B91_TABLE.length;i++) d[B91_TABLE.charCodeAt(i)]=i; return d; })();
function b91decode(str){ let v=-1,b=0,n=0; const out=[]; for(let i=0;i<str.length;i++){ const c=B91_DEC[str.charCodeAt(i)&255]; if(c===-1) continue; if(v<0) v=c; else { v+=c*91; b|=v<<n; n+=((v&8191)>88)?13:14; do{ out.push(b&255); b>>=8; n-=8; }while(n>7); v=-1; } } if(v+1) out.push((b|v<<n)&255); return new Uint8Array(out); }
const atlases = {}; function loadAtlas(key){ if(atlases[key]) return atlases[key]; const a=PACK.atlases[key]; if(!a) return null; const p=new Promise((res,rej)=>{ let bytes; if(a.enc==='b91') bytes=b91decode(a.data); else bytes=Uint8Array.from(atob(a.data), c=>c.charCodeAt(0)); const blob=new Blob([bytes], { type:a.mime }); const url=URL.createObjectURL(blob); const img=new Image(); img.onload=()=>res(img); img.onerror=rej; img.src=url; }); atlases[key]=p; return p; }
const cv=document.getElementById('cv'); const ctx=cv.getContext('2d'); ctx.imageSmoothingEnabled=false; const blkEl=document.getElementById('blk');
let LAST_W = 0, LAST_H = 0;
async function render(){ const blk=Number(blkEl.value||0); const W=PACK.render.width||400; const keys=PACK.folders; // in z-order
  // compute canvas height
  async function getRectH(key,salt){ const i=pickWeighted(PACK.meta[key]||[], allowedGroupsFor(key, blk), blk, salt); const rect=(PACK.atlases[key]||{}).rects?.[i]; return rect?rect.h:W; }
  let h=0; for(let idx=0; idx<keys.length; idx++){ const key=keys[idx]; const rr=await getRectH(key, 100+idx); h=Math.max(h, rr); }
  cv.width=W; cv.height=h; ctx.clearRect(0,0,W,h);
  for(let idx=0; idx<keys.length; idx++){ const key=keys[idx]; const img=await loadAtlas(key); if(!img) continue; const meta=PACK.meta[key]||[]; const allowed=allowedGroupsFor(key, blk); const sel=pickWeighted(meta, allowed, blk, 200+idx); const rect=(PACK.atlases[key]||{}).rects?.[sel]; if(!rect) continue; ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h); }
  // brand
  if(PACK.render.brand && PACK.render.brand.data){ const b=PACK.render.brand; let bytes; if(b.enc==='b91') bytes=b91decode(b.data); else bytes=Uint8Array.from(atob(b.data), c=>c.charCodeAt(0)); const blob=new Blob([bytes],{type:b.mime}); const url=URL.createObjectURL(blob); const img=new Image(); img.onload=()=>{ const bw=Math.min(Math.round(W*0.18), b.width||Math.round(W*0.18)); const bh=Math.round(img.height*(bw/img.width)); ctx.drawImage(img, W-bw-8, h-bh-8, bw, bh); }; img.src=url; }

  // Responsive display size: fit within viewport width and height while preserving aspect
  LAST_W = W; LAST_H = h;
  const MARGIN = 24; // px
  const availW = Math.max(0, (window.innerWidth || W) - MARGIN*2);
  const availH = Math.max(0, (window.innerHeight || h) - MARGIN*2);
  const maxTargetW = Math.min(PACK.render.width || W, availW);
  const scaleW = maxTargetW / W;
  const scaleH = availH / h;
  const scale = Math.max(0.01, Math.min(scaleW, scaleH));
  cv.style.width = Math.round(W * scale) + 'px';
  cv.style.height = Math.round(h * scale) + 'px';
}
blkEl.addEventListener('input', render);
// Natcats UNAT behavior: if a real mint id is present, fetch its JSON and render that blk;
// otherwise show the blk input for preview mode.
(function(){
  const previewEl = document.getElementById('preview');
  const mintId = (previewEl && previewEl.getAttribute('mint')) || '';
  if (mintId && !mintId.includes('MINT_INSCRIPTION_ID')) {
    try {
      const r = new XMLHttpRequest();
      r.open('GET', '/content/' + mintId);
      r.responseType = 'text';
      r.onload = function(){
        let blk = '0';
        try {
          const data = JSON.parse(r.response || '{}');
          blk = String(data.blk ?? '0');
        } catch(e){ blk = '0'; }
        blkEl.value = blk;
        blkEl.style.display = 'none';
        render();
      };
      r.onerror = function(){
        blkEl.style.display = 'block';
        blkEl.value = '0';
        render();
      };
      r.send();
    } catch(e){
      blkEl.style.display = 'block';
      blkEl.value = '0';
      render();
    }
  } else {
    blkEl.style.display = 'block';
    blkEl.value = '0';
    render();
  }
})();

// Update CSS display size on window resize without forcing a redraw
window.addEventListener('resize', () => {
  if (!LAST_W || !LAST_H) return;
  const W = LAST_W, h = LAST_H;
  const MARGIN = 24;
  const availW = Math.max(0, (window.innerWidth || W) - MARGIN*2);
  const availH = Math.max(0, (window.innerHeight || h) - MARGIN*2);
  const maxTargetW = Math.min(PACK.render.width || W, availW);
  const scaleW = maxTargetW / W;
  const scaleH = availH / h;
  const scale = Math.max(0.01, Math.min(scaleW, scaleH));
  cv.style.width = Math.round(W * scale) + 'px';
  cv.style.height = Math.round(h * scale) + 'px';
});
</script>
</body></html>`;
}

module.exports = build;
