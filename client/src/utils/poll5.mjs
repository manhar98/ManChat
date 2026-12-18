'use strict';
export function parsePoll(text){
  if(typeof text!=='string'||!text.startsWith('📊 ')||text.length>1000||/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(text))return null;
  const [question,...options]=text.slice(3).split(' | ');
  if(!question||question.length>180||options.length<2||options.length>6||
    options.some(x=>!x||x.length>80)||[question,...options].some(x=>x.includes('|')||x!==x.trim())||
    new Set(options.map(x=>x.normalize('NFC').toLowerCase())).size!==options.length)return null;
  return {question,options};
}
