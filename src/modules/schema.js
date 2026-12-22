/**
 * Tiny strict schema cleaner for the life modules (health, car, documents, split, projects, loans...). Unknown fields are
 * dropped, wrong types / out-of-range values are REJECTED with a clear path (same behaviour as validate.js).
 * spec: S.str(max) S.num(min,max) S.int(min,max) S.date() S.bool() S.en([..]) S.id() S.arr(spec,max) S.obj({k:spec}) S.map(spec,maxKeys,keyMax)
 * Each spec can carry a default: spec.d = value (used when the field is missing).
 */
'use strict';
const DATE = /^\d{4}-\d{2}-\d{2}$/, ID = /^[A-Za-z0-9_-]{1,40}$/;
const w = (o, d) => (d === undefined ? o : Object.assign(o, { d }));
const S = {
  str: (max, d) => w({ t: 'str', max: max || 200 }, d === undefined ? '' : d),
  num: (min, max, d) => w({ t: 'num', min, max }, d === undefined ? 0 : d),
  nnum: (min, max) => ({ t: 'num', min, max, nullable: true, d: null }),            // number or null
  int: (min, max, d) => w({ t: 'int', min, max }, d === undefined ? 0 : d),
  date: (d) => w({ t: 'date' }, d === undefined ? '' : d),                          // 'YYYY-MM-DD' or ''
  bool: (d) => w({ t: 'bool' }, !!d),
  en: (list, d) => w({ t: 'en', list }, d === undefined ? list[0] : d),
  id: (d) => w({ t: 'id' }, d === undefined ? '' : d),
  arr: (spec, max) => ({ t: 'arr', spec, max: max || 1000, d: [] }),
  obj: (fields) => ({ t: 'obj', fields, d: undefined }),
  map: (spec, max, keyMax) => ({ t: 'map', spec, max: max || 200, keyMax: keyMax || 40, d: {} }),
};
function make(fail) {
  const real = (v, p) => { if (typeof v !== 'number' || !Number.isFinite(v)) fail(p, 'must be a number'); return v; };
  function clean(v, sp, p) {
    if (v === undefined || v === null || (v === '' && (sp.t === 'num' || sp.t === 'int'))) {
      if (sp.nullable && (v === null || v === undefined || v === '')) return null;
      if (sp.t === 'obj') v = {}; else if ('d' in sp && sp.d !== undefined) return sp.d && typeof sp.d === 'object' ? JSON.parse(JSON.stringify(sp.d)) : sp.d; else fail(p, 'is required');
    }
    switch (sp.t) {
      case 'str': if (typeof v !== 'string') fail(p, 'must be text'); if (v.length > sp.max) fail(p, 'is too long'); if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(v)) fail(p, 'has control characters'); return v;
      case 'num': real(v, p); if ((sp.min != null && v < sp.min) || (sp.max != null && v > sp.max)) fail(p, 'is out of range'); return Math.round(v * 1e6) / 1e6;
      case 'int': real(v, p); if (!Number.isInteger(v) || (sp.min != null && v < sp.min) || (sp.max != null && v > sp.max)) fail(p, 'must be a whole number in range'); return v;
      case 'date': if (v === '') return ''; if (typeof v !== 'string' || !DATE.test(v) || Number.isNaN(Date.parse(v + 'T00:00:00Z'))) fail(p, 'must be a date'); return v;
      case 'bool': if (typeof v !== 'boolean') fail(p, 'must be true or false'); return v;
      case 'en': if (!sp.list.includes(v)) fail(p, 'is not an allowed value'); return v;
      case 'id': if (v === '') return ''; if (typeof v !== 'string' || !ID.test(v)) fail(p, 'must be an id'); return v;
      case 'arr': if (!Array.isArray(v)) fail(p, 'must be a list'); if (v.length > sp.max) fail(p, 'has too many items'); return v.map((x, i) => clean(x, sp.spec, p + '[' + i + ']'));
      case 'map': { if (typeof v !== 'object' || Array.isArray(v)) fail(p, 'must be an object'); const k = Object.keys(v); if (k.length > sp.max) fail(p, 'has too many entries'); const o = {}; k.forEach((key) => { if (key === '__proto__' || key.length > sp.keyMax || /[\u0000-\u001F]/.test(key)) fail(p, 'has a bad key'); o[key] = clean(v[key], sp.spec, p + '.' + key); }); return o; }
      case 'obj': { if (typeof v !== 'object' || Array.isArray(v)) fail(p, 'must be an object'); const o = {}; Object.keys(sp.fields).forEach((k) => { o[k] = clean(v[k], sp.fields[k], p + '.' + k); }); return o; }
      default: return fail(p, 'bad spec');
    }
  }
  return clean;
}
module.exports = { S, make };
