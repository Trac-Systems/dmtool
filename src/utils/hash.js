function hash32(x){ x|=0; x ^= x>>>16; x = Math.imul(x, 0x7feb352d); x ^= x>>>15; x = Math.imul(x, 0x846ca68b); x ^= x>>>16; return x>>>0; }
function rfloat(blk, salt){ const s = (salt|0) * 0x9e3779b9; const z = hash32((blk|0) ^ s); return z / 4294967296; }
module.exports = { hash32, rfloat };

