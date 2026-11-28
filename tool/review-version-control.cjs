// Read-only pre-commit review. Report locations, never matched credential values.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const git=args=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
const rules=[
 ['private-key',/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g],
 ['aws-access-key',/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
 ['github-token',/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g],
 ['private-api-token',/\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{30,}|sb_secret_[A-Za-z0-9_-]{20,})\b/g],
 ['credential-url',/(?:https?|smb|ssh):\/\/[^\s/@:'"<>]+:[^\s/@'"<>]{3,}@/g],
 ['literal-auth',/(?:Bearer|Basic) [A-Za-z0-9_+/.=-]{30,}/g],
 ['jwt',/\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\b/g],
 ['credential-assignment',/(?:password|passwd|api_?key|secret|access_?token|refresh_?token|client_?secret|cookie)\s*[=:]\s*['"][^'"\r\n]{12,}['"]/gi],
];
function inspect(file,text){const findings=[];for(const [kind,re]of rules){re.lastIndex=0;for(const match of text.matchAll(re)){
 if(kind==='jwt'){try{const p=JSON.parse(Buffer.from(match[0].split('.')[1],'base64url'));if(p.role==='anon')continue;}catch{}}
 const line=text.slice(0,match.index).split('\n').length;findings.push({file,line,kind});
 }}return findings;}
const tracked=git(['diff','--name-only','--diff-filter=ACMRTUXB','HEAD','-z']).split('\0').filter(Boolean);
const untracked=git(['ls-files','--others','--exclude-standard','-z']).split('\0').filter(Boolean);
const files=[...new Set([...tracked,...untracked])],findings=[],emails=[];let bytes=0;
for(const file of files){if(!fs.existsSync(file)||fs.statSync(file).isDirectory())continue;const data=fs.readFileSync(file);bytes+=data.length;if(data.includes(0))continue;const text=data.toString('utf8');findings.push(...inspect(file,text));
 for(const match of text.matchAll(/[A-Z0-9._%+-]+@(?:gmail\.com|yahoo\.com|hotmail\.com|outlook\.com)/gi)){
 if(match[0].toLowerCase()==='borispitel1@gmail.com')continue;
 emails.push({file,line:text.slice(0,match.index).split('\n').length});
 }
}
let upstream;try{upstream=git(['rev-parse','--abbrev-ref','--symbolic-full-name','@{upstream}']).trim();}catch{}
const history=upstream?git(['log','--format=%h','-p','--no-ext-diff',upstream+'..HEAD']):'';
const historyFindings=inspect('[outgoing commit patches]',history);
const report={files:files.length,bytes,findings,personalEmailLocations:emails,historyFindings};
fs.mkdirSync('output',{recursive:true});fs.writeFileSync('output/version-control-review.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
