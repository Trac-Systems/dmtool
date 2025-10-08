#!/usr/bin/env node
const path = require('path');
const fs = require('fs');

function printHelp(){
  console.log(`dmtool — DMT on-chain art toolkit

Usage:
  dmtool init                           # interactive setup (writes dmtool.config.json)
  dmtool build [--config file] [--out file] [--compress|--no-compress|--compression true|false] [--maxKB N]
  dmtool simulate [--config file] [--sample N] [--start H] [--end H]
                 [--ticker NAME] [--host URL] [--unique true|false]
  dmtool analyze [--host URL] [--ticker NAME]   # optional; requires ord-tap
  dmtool dmt:deploy-template [--config file] [--tick NAME] [--renderer <INSCRIPTION_ID>] [--prv <INSCRIPTION_ID>] [--out file]
  dmtool dmt:mint-template [--dep <DEPLOY_INSCRIPTION_ID>] [--tick NAME] [--blk <BLOCK_HEIGHT>] [--out file]
  dmtool weights:validate [--config file] [--out file]  # validate weights mapping; write skeleton

Examples:
  dmtool init
  dmtool build --config ./dmtool.config.json --out ./out/renderer.html
  dmtool build --compress   # override config to enable compression
  dmtool build --no-compress # override config to disable compression
  dmtool simulate --sample 20000 --start 600000 --end 900000
  dmtool analyze --host http://localhost:4444 --ticker dmt-natcats
  dmtool dmt:deploy-template --tick gibnat --renderer <RENDERER_INSCRIPTION_ID>
  dmtool dmt:mint-template --dep <DEPLOY_INSCRIPTION_ID> --tick gibnat --blk <BLOCK_HEIGHT>
`);
}

function parseFlags(argv){
  const out = {}; for(let i=0;i<argv.length;i++){ const a=argv[i]; if(a.startsWith('--')){ out[a.slice(2)] = argv[i+1] && !argv[i+1].startsWith('--') ? (argv[++i]) : true; } }
  return out;
}

async function main(){
  const [, , cmd, ...rest] = process.argv;
  const flags = parseFlags(rest);
  if (!cmd || cmd === '--help' || cmd === '-h') return printHelp();

  const root = path.resolve(__dirname, '..');
  if (cmd === 'init'){
    const init = require('../src/interactive');
    await init();
  } else if (cmd === 'build'){
    const build = require('../src/build');
    let compressionEnabled;
    let maxKB;
    if (typeof flags.compression !== 'undefined'){
      const v = String(flags.compression).toLowerCase();
      compressionEnabled = (v === 'true' || v === '1' || v === 'yes' || v === 'y');
    } else if (typeof flags.compress !== 'undefined'){
      compressionEnabled = true;
    } else if (typeof flags['no-compress'] !== 'undefined'){
      compressionEnabled = false;
    }
    if (typeof flags.maxKB !== 'undefined'){
      const n = Number(flags.maxKB);
      if (!Number.isNaN(n) && n > 0) maxKB = n;
    }
    await build({ configPath: flags.config, outPath: flags.out, compressionEnabled, maxKB });
  } else if (cmd === 'simulate'){
    const simulate = require('../src/simulate');
    const unique = (typeof flags.unique === 'undefined') ? true : (String(flags.unique).toLowerCase() !== 'false');
    await simulate({ configPath: flags.config, sample: Number(flags.sample||20000), start: Number(flags.start||600000), end: Number(flags.end||900000), ticker: flags.ticker, host: flags.host, unique });
  } else if (cmd === 'analyze'){
    const analyze = require('../src/analyze');
    await analyze({ host: flags.host, ticker: flags.ticker || 'dmt-natcats', configPath: flags.config });
  } else if (cmd === 'dmt:deploy-template'){
    const { writeDeployTemplate } = require('../src/dmt');
    await writeDeployTemplate({ configPath: flags.config, outPath: flags.out, tick: flags.tick, renderer: flags.renderer, prv: flags.prv });
  } else if (cmd === 'dmt:mint-template'){
    const { writeMintTemplate } = require('../src/dmt');
    await writeMintTemplate({ dep: flags.dep, tick: flags.tick, blk: flags.blk, outPath: flags.out });
  } else if (cmd === 'weights:validate'){
    const validate = require('../src/weights');
    await validate({ configPath: flags.config, outPath: flags.out });
  } else {
    printHelp();
    process.exitCode = 1;
  }
}

main().catch(e=>{ console.error(e); process.exit(1); });
