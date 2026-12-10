import {createHash} from 'node:crypto';
// Keep lexical number types at JSON boundaries: Python gives 1 and 1.0 different revision hashes.
class Token { value:string; constructor(s:string){this.value=s;} }
function numeric(source:string){
 if(!/[.eE]/.test(source)) return BigInt(source).toString();
 const n=Number(source);if(!Number.isFinite(n)) throw new Error('Non-finite JSON number');
 if(Object.is(n,-0))return '-0.0';if(n===0)return '0.0';
 const [digits,p]=n.toExponential().split('e'),e=Number(p);
 if(e< -4||e>=16)return digits+'e'+(e<0?'-':'+')+String(Math.abs(e)).padStart(2,'0');
 const s=String(n);return s.includes('.')?s:s+'.0';
}
function string(s:string){if(!s.isWellFormed())throw new Error('Invalid Unicode scalar');return JSON.stringify(s);}
function encode(v:unknown):string {
 if(v instanceof Token)return v.value;if(v===null)return 'null';if(typeof v==='string')return string(v);if(typeof v==='boolean')return String(v);
 if(Array.isArray(v))return '['+v.map(encode).join(',')+']';
 if(typeof v==='object'){const obj=v as Record<string,unknown>;return '{'+Object.keys(obj).sort((a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b))).map(k=>string(k)+':'+encode(obj[k])).join(',')+'}';}
 throw new Error('Expected a JSON value');
}
export function canonicalJSON(raw:string){const value=JSON.parse(raw,(_key:string,v:unknown,ctx?:{source?:string})=>typeof v==='number'?new Token(numeric(ctx!.source!)):v);return encode(value);}
export function jsonRevision(raw:string){return createHash('sha256').update(canonicalJSON(raw)).digest('hex');}
// Expose ordinary numbers when JSON.stringify reproduces the stored token. Keep exact tokens otherwise.
export function parseStoredJSON(raw:string){return JSON.parse(raw,(_k:string,v:unknown,c?:{source?:string})=>typeof v==='number' && c?.source!==undefined && JSON.stringify(v)!==c.source?JSON.rawJSON(c.source):v);}
