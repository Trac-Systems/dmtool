const fs = require('fs');
const path = require('path');
const readline = require('readline');

function ask(rl, q){ return new Promise(res => rl.question(q, ans => res(ans.trim()))); }

async function init(){
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log('dmtool init — create dmtool.config.json');
    const cwd = process.cwd();
    const layersRoot = await ask(rl, `Layers root (relative or absolute) [./layers]: `) || './layers';
    const category = await ask(rl, `Category name [main]: `) || 'main';
    const foldersN = Number((await ask(rl, `How many trait folders in z-order? [8]: `)) || '8');
    const folders = [];
    for (let i=0;i<foldersN;i++){
      const key = await ask(rl, `  Folder ${i+1} key (e.g., bg, base, jacket, outline, hand, eyes, head, overlay) [f${i+1}]: `) || `f${i+1}`;
      const p = await ask(rl, `  Folder ${i+1} path under layers root [${category}/${i+1}]: `) || `${category}/${i+1}`;
      folders.push({ key, path: p });
    }
    const renderWidth = Number((await ask(rl, `Render width (px) [300]: `)) || '300');
    const brandPath = await ask(rl, `Brand overlay image path (optional) []: `) || null;
    const weightsPath = await ask(rl, `Weights file path [./weights.json]: `) || './weights.json';
    const elementId = await ask(rl, `DMT element INSCRIPTION id to reference (e.g., <TXID>i0) [af328dc8cb5955c7f9e3db10ce3bd295f8e6974a7c7af456d1beefb702b04c33i0]: `) || 'af328dc8cb5955c7f9e3db10ce3bd295f8e6974a7c7af456d1beefb702b04c33i0';
    const ordTapHost = await ask(rl, `ord-tap host for analyze (optional, leave blank): `);
    const strategy = await ask(rl, `Strategy [natcats]: `) || 'natcats';
    const compressionAns = (await ask(rl, `Enable compression profiles? [y/N]: `) || 'n').toLowerCase();
    const compression = { enabled: compressionAns.startsWith('y') };

    // Default folderRules using Natcats-like gates
    const folderRules = {};
    for (const f of folders){
      const key = `${category}.${f.key}`;
      folderRules[key] = {
        mythic: { any: [ 'run4', 'tz3', { mod1000_in: [111,222,333,444,555,666,777,888,999] } ] },
        rare: { any: [ 'pal4', 'square3', 'tz2', 'mod97', 'rarePrime' ] }
      };
    }

    const config = {
      elementId,
      strategy,
      layersRoot,
      category,
      folders,
      render: { width: renderWidth, brand: { path: brandPath, width: Math.max(1, Math.round(renderWidth*0.1)), opacity: 1.0 } },
      compression,
      weightsPath,
      folderRules
    };
    if (ordTapHost) config.ordTapHost = ordTapHost;
    const outPath = path.resolve(cwd, 'dmtool.config.json');
    fs.writeFileSync(outPath, JSON.stringify(config, null, 2));
    console.log('Wrote', outPath);
    // Optionally scaffold empty folder structure (no art copied)
    const createDirs = (await ask(rl, `Create empty folder structure under ${layersRoot}? [y/N]: `) || 'n').toLowerCase().startsWith('y');
    if (createDirs){
      for (const f of folders){
        const dir = path.resolve(cwd, layersRoot, f.path);
        fs.mkdirSync(dir, { recursive: true });
        console.log('Created', dir);
      }
      console.log('Now copy your layer files into these folders.');
    }
  } finally {
    rl.close();
  }
}

module.exports = init;
