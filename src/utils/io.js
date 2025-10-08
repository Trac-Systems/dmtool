const fs = require('fs');
const path = require('path');

function readJSON(p){ try { return JSON.parse(fs.readFileSync(p,'utf8')); } catch(e){ return null; } }
function writeJSON(p, obj){ fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(obj, null, 2)); }

function listFiles(root, sub){
  const abs = path.join(root, sub);
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs, { withFileTypes: true })
    .filter(d=>d.isFile())
    .map(d=>path.join(abs, d.name))
    .filter(f=>/\.(png|jpg|jpeg|webp|avif|svg)$/i.test(f))
    .sort();
}

module.exports = { readJSON, writeJSON, listFiles };

