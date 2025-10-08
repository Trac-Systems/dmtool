const path = require('path');
const fs = require('fs');
const { readJSON, writeJSON } = require('./utils/io');

async function writeDeployTemplate({ configPath, outPath, tick, renderer, prv }){
  const projectRoot = path.resolve(__dirname, '..');
  const cfg = readJSON(path.resolve(projectRoot, configPath || 'dmtool.config.json')) || {};
  const elem = cfg.elementId || '<ELEMENT_INSCRIPTION_ID>';
  const ticker = tick || '<TICKER>'; // e.g., gibnat
  const dt = 'h'; // html
  const id = renderer || '<RENDERER_INSCRIPTION_ID>';
  const out = {
    p: 'tap',
    op: 'dmt-deploy',
    elem,
    tick: ticker,
    dt,
    id
  };
  const cfgPrv = cfg.prv || cfg.privilegeAuthId || null;
  const prvFinal = prv || cfgPrv || null;
  if (prvFinal) out.prv = prvFinal; // optional privilege authority inscription id
  const dest = path.resolve(projectRoot, outPath || path.join('out','dmt-deploy-template.json'));
  writeJSON(dest, out);
  console.log('dmt-deploy template written to', dest);
}

async function writeMintTemplate({ dep, tick, blk, outPath }){
  const out = {
    p: 'tap',
    op: 'dmt-mint',
    dep: dep || '<DEPLOY_INSCRIPTION_ID>',
    tick: tick || '<TICKER>',
    blk: blk || '<BLOCK_HEIGHT>'
  };
  const projectRoot = path.resolve(__dirname, '..');
  const dest = path.resolve(projectRoot, outPath || path.join('out','dmt-mint-template.json'));
  writeJSON(dest, out);
  console.log('dmt-mint template written to', dest);
}

module.exports = { writeDeployTemplate, writeMintTemplate };
