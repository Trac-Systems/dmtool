const path = require('path');
const fs = require('fs');
const { readJSON, writeJSON, listFiles } = require('./utils/io');

async function validate({ configPath, outPath } = {}){
  const projectRoot = path.resolve(__dirname, '..');
  const cfg = readJSON(path.resolve(projectRoot, configPath || 'dmtool.config.json'));
  if (!cfg) throw new Error('Config not found');

  const layersRoot = path.resolve(projectRoot, cfg.layersRoot);
  const cat = cfg.category;
  const folders = cfg.folders.map(f => ({ key: `${cat}.${f.key}`, path: f.path }));
  const folderMap = new Map();
  for (const f of folders){
    const files = listFiles(layersRoot, f.path).map(p => path.basename(p));
    folderMap.set(f.key, new Set(files));
  }

  const weightsPath = path.resolve(projectRoot, cfg.weightsPath || './weights.json');
  const weights = (fs.existsSync(weightsPath) ? readJSON(weightsPath) : {}) || {};

  const unknownKeys = [];
  const missingFiles = []; // declared in weights but not on disk
  const unlistedFiles = []; // on disk but not declared in weights

  // Check each weights key against folderMap
  for (const key of Object.keys(weights)){
    if (!folderMap.has(key)){
      unknownKeys.push(key);
      continue;
    }
    const disk = folderMap.get(key);
    const declared = Object.keys(weights[key] || {});
    for (const name of declared){ if (!disk.has(name)) missingFiles.push({ key, name }); }
  }

  // Find files present on disk but not listed in weights
  for (const [key, disk] of folderMap.entries()){
    const declared = new Set(Object.keys(weights[key] || {}));
    for (const name of disk){ if (!declared.has(name)) unlistedFiles.push({ key, name }); }
  }

  // Produce skeleton for unlisted files
  const skeleton = {};
  for (const { key, name } of unlistedFiles){
    if (!skeleton[key]) skeleton[key] = {};
    skeleton[key][name] = { group: 'common', w: 1 };
  }

  // Write report
  const report = { unknownKeys, missingFiles, unlistedFilesCount: unlistedFiles.length };
  const outDir = path.resolve(projectRoot, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const repPath = path.resolve(outDir, 'weights-validate.json');
  writeJSON(repPath, report);

  if (unlistedFiles.length > 0){
    const skelPath = path.resolve(projectRoot, outPath || path.join('out','weights-skeleton.json'));
    writeJSON(skelPath, skeleton);
    console.log('Wrote weights skeleton with', unlistedFiles.length, 'entries to', skelPath);
  } else {
    console.log('All files are listed in weights.json; no skeleton needed.');
  }
  if (unknownKeys.length > 0){
    console.warn('Unknown weights folder keys:', unknownKeys.join(', '));
    console.warn('Known keys are:', Array.from(folderMap.keys()).join(', '));
  }
  if (missingFiles.length > 0){
    console.warn('Files declared in weights but not found on disk:', missingFiles.length);
  }
  console.log('Validation report written to', repPath);
}

module.exports = validate;

