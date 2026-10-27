import {decode} from '../kino/parse.js';
const entities={rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',ndash:'–',mdash:'—',hellip:'…',middot:'·',euro:'€',copy:'©',aacute:'á',eacute:'é',iacute:'í',oacute:'ó',uacute:'ú',ouml:'ö',auml:'ä',uuml:'ü',szlig:'ß',amp:'&'};
export const unescape=value=>decode(value||'').replace(/&([a-z]+);/gi,(all,key)=>entities[key]??all);
const voids=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
export function parseHtml(html){
 const root={tag:'root',attrs:{},children:[]},stack=[root];
 const clean=html.replace(/<!--[^]*?-->/g,'').replace(/<(script|style)\b[^>]*>[^]*?<\/\1\s*>/gi,'');
 for(const match of clean.matchAll(/<[^>]+>|[^<]+/g)){
  const token=match[0];if(token[0]!=='<'){stack.at(-1).children.push(unescape(token));continue;}
  if(/^<!|^<\?/.test(token))continue;
  const closing=/^<\/\s*([a-z][\w:-]*)/i.exec(token);
  if(closing){const index=stack.findLastIndex(node=>node.tag===closing[1].toLowerCase());if(index>0)stack.length=index;continue;}
  const opening=/^<\s*([a-z][\w:-]*)([^]*)>/i.exec(token);if(!opening)continue;
  const node={tag:opening[1].toLowerCase(),attrs:{},children:[]};
  for(const a of opening[2].matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g))node.attrs[a[1].toLowerCase()]=unescape(a[2]??a[3]??a[4]??'');
  stack.at(-1).children.push(node);if(!voids.has(node.tag)&&!token.endsWith('/>'))stack.push(node);
 }
 return root;
}
export const hasClass=(node,name)=>node.attrs?.class?.split(/\s+/).includes(name)||false;
export function all(node,predicate){const result=[];function visit(n){if(typeof n==='string')return;if(predicate(n))result.push(n);for(const child of n.children)visit(child);}visit(node);return result;}
export const first=(node,predicate)=>all(node,predicate)[0]||null;
export const text=node=>!node?'':typeof node==='string'?node:node.children.map(text).join(' ').replace(/\s+/g,' ').trim();
