/** "1.21.4" や "26.1" を比較する(数字部分のみ) */
function cmpVer(a, b) {
  const pa = String(a).split(/[.\-+]/).map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(/[.\-+]/).map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

const isRelease = (v) => /^\d+(\.\d+)+$/.test(v);

module.exports = { cmpVer, isRelease };
