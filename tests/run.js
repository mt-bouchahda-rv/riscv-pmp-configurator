'use strict';
// Usage: node tests/run.js
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const m = {exports:{}};
new Function('module', 'window', 'document', html.split('<script>')[1].split('</script>')[0])(m, {}, undefined);
const c = m.exports, S = c.S;
let n = 0; const fails = [];
const eq = (a, b, msg) => { n++; if (a !== b) fails.push(`${msg}: got ${a}, expected ${b}`); };
const set = (i, a, l, r, w, x, addr) => Object.assign(S.regs[i], {a, l, r, w, x, addr:'0x' + addr.toString(16)});

// Reference permission model [R,W,X]
function ref(mml, L, R, W, X, isM) {
  if (!mml) return (isM && !L) ? [1,1,1] : [R,W,X];
  if (!R && W) {
    if (!L) return isM ? [1,1,0] : (X ? [1,1,0] : [1,0,0]);
    return X ? (isM ? [1,0,1] : [0,0,1]) : [0,0,1];
  }
  if (L && R && W && X) return [1,0,0];
  return (!!L === isM) ? [R,W,X] : [0,0,0];
}
const TYPES = ['load', 'store', 'fetch'];
for (const mml of [0,1]) for (const mmwp of [0,1]) for (let k = 0; k < 16; k++) {
  const [L,R,W,X] = [k>>3&1, k>>2&1, k>>1&1, k&1];
  if (!mml && !R && W) continue;
  for (const cur of ['M','U']) TYPES.forEach((type, p) => {
    c.init(); S.mml = !!mml; S.mmwp = !!mmwp;
    set(0, 3, L, R, W, X, parseInt(c.napotEncode('0x20400000', '4KB').hex));
    const q = {addr:0x20400000n, type, cur, mprv:false, mpp:'U', size:4};
    eq(c.checkAccess(q).ok, !!ref(mml,L,R,W,X,cur === 'M')[p], `perm mml=${mml} LRWX=${k.toString(2)} ${cur} ${type}`);
    eq(c.checkAccess({...q, addr:0x80000000n}).ok, !mmwp && cur === 'M' && (!mml || type !== 'fetch'), `no match mml=${mml} mmwp=${mmwp} ${cur} ${type}`);
  });
}
// NAPOT and NA4
for (let e = 3n; e <= 32n; e++) {
  c.init(); const r = c.napotEncode('0', (1n << e).toString()); set(0, 3, 0,1,1,1, parseInt(r.hex));
  const b = c.bounds(0); eq(b.hi - b.lo, 1n << e, `napot 2^${e}`);
}
c.init(); set(0, 2, 0,1,0,0, 0x1000); eq(c.bounds(0).lo, 0x4000n, 'na4 lo'); eq(c.bounds(0).hi, 0x4004n, 'na4 hi');
// TOR
c.init(); set(0, 1, 0,1,0,0, 0x400);
eq(c.bounds(0).lo, 0n, 'tor0 lo'); eq(c.bounds(0).hi, 0x1000n, 'tor0 hi');
set(1, 1, 1,1,0,0, 0x800); eq(c.bounds(1).lo, 0x1000n, 'tor1 lo'); eq(c.bounds(1).hi, 0x2000n, 'tor1 hi');
eq(c.addrLocked(0), true, 'locked TOR locks previous pmpaddr'); eq(c.addrLocked(2), false, 'next pmpaddr free');
set(2, 1, 0,1,0,0, 0x100); eq(c.bounds(2), null, 'empty TOR');
// Access size and partial match
c.init(); set(0, 2, 0,1,1,1, 0x1000); set(1, 3, 0,1,1,1, parseInt(c.napotEncode('0x4000', '4KB').hex));
const acc = (addr, size) => c.checkAccess({addr, size, type:'load', cur:'U', mprv:false, mpp:'U'});
eq(acc(0x4000n, 4).ok, true, 'exact'); eq(acc(0x4000n, 8).ok, false, 'partial match fails');
eq(acc(0x4000n, 8).idx, 0, 'lowest entry matching any byte wins'); eq(acc(0x4008n, 8).ok, true, 'fully in region 1');
// Physical address width
c.init(); eq(!!c.napotEncode('0x200000000', '4KB').err, false, '34-bit address');
S.pa = 32; eq(!!c.napotEncode('0x200000000', '4KB').err, true, 'rejected in 32-bit'); S.pa = 34;
// Every pmpcfg write: all old bytes x all new bytes x MML x RLB
const bits = v => ({r:v & 1, w:v >> 1 & 1, x:v >> 2 & 1, a:v >> 3 & 3, l:v >> 7 & 1});
for (const strict of [true,false]) for (const mml of [false,true]) for (const rlb of [false,true])
  for (let old = 0; old < 256; old++) { if (old & 0x60) continue;
    for (let nb = 0; nb < 256; nb++) {
      c.init(); S.strict = strict; S.mml = mml; S.rlb = rlb; Object.assign(S.regs[0], bits(old));
      c.cfgWriteBytes(0, BigInt(nb));
      const o = bits(old), w = bits(nb);
      let want = nb;
      if (nb !== old) {
        const clearL = !strict && nb === (old & 0x7f);
        if ((nb & 0x60) || (o.l && !rlb && !clearL)) want = old;
        else if (!mml && !w.r && w.w) want = (old & 0x07) | (nb & 0x98);
        else if (mml && !rlb && [9,10,11,13].includes(w.l*8 + w.r*4 + w.w*2 + w.x)) want = old;
      }
      eq(c.cfgByte(S.regs[0]), want, `write mml=${+mml} rlb=${+rlb} old=${old} new=${nb}`);
    }
  }
S.strict = false;
// RLB set rule and locks
c.init(); eq(c.setRLB(true), true, 'set RLB at reset'); S.regs[3].l = 1;
eq(c.cfgLocked(3), false, 'RLB bypasses lock'); eq(c.setRLB(false), true, 'clear RLB');
eq(c.cfgLocked(3), true, 'locked again'); eq(c.setRLB(true), false, 'cannot set RLB with a locked OFF entry'); eq(S.rlb, false, 'RLB stays 0');
c.init(); set(1, 1, 1,1,0,0, 0x800); eq(c.addrLocked(0), true, 'TOR lock'); S.rlb = true; eq(c.addrLocked(0), false, 'TOR lock bypassed');

// Export: replaying the sequence from reset must rebuild the configuration
let seed = 1; const rnd = k => { seed = (seed * 48271) % 2147483647; return seed % k; };
for (let t = 0; t < 5000; t++) {
  c.init(); const mml = !!rnd(2), mmwp = !!rnd(2), rlb = !!rnd(2);
  S.mml = mml; S.mmwp = mmwp; S.rlb = rlb;
  for (let i = 0; i < 16; i++) {
    const g = {a:rnd(4), l:rnd(2), r:rnd(2), w:rnd(2), x:rnd(2)};
    if (!mml && !g.r && g.w) g.w = 0;   // reserved
    Object.assign(S.regs[i], g, {addr:'0x' + rnd(2147483646).toString(16)});
  }
  const want = S.regs.map((g, i) => `${c.cfgByte(g)}:${BigInt(g.addr)}`).join();
  const {ops} = c.exportPlan();
  c.init(); S.strict = true;
  for (const o of ops) {
    if (o.csr.startsWith('pmpaddr')) { const i = +o.csr.slice(7); if (!c.addrLocked(i)) S.regs[i].addr = '0x' + o.value.toString(16); }
    else if (o.csr.startsWith('pmpcfg')) c.cfgWriteBytes(+o.csr.slice(6), BigInt(o.value));
    else if (o.name === 'mseccfg.RLB') c.setRLB(!!o.set);
    else { S.mml = !!(o.value & 1); S.mmwp = !!(o.value & 2); }
  }
  eq(S.regs.map(g => `${c.cfgByte(g)}:${BigInt(g.addr)}`).join(), want, `export replay #${t}`);
  eq(S.mml === mml && S.mmwp === mmwp && S.rlb === rlb, true, `export mseccfg #${t}`);
  S.strict = false;
}
console.log(`${n} checks, ${fails.length} failures`);
if (fails.length) { console.log(fails.slice(0, 10).join('\n')); process.exit(1); }
