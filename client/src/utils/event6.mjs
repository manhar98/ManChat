function clean(s,n){
 return typeof s==='string' && s.length<=n && s.trim()===s && !/[|\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(s);
}
function utc(date){
 return date.toISOString().slice(0,16)+'Z';
}
export function parseEvent(text){
 if(typeof text!=='string'||text.length>450||!text.startsWith('📅 '))return null;
 const parts=text.slice(3).split(' | ');
 const [title,start,end,place='',note='']=parts;
 if(parts.length!==5||!title||!clean(title,80)||!clean(place,100)||!clean(note,180))return null;
 for(const v of [start,end]){
   if(!/^20\d\d-\d\d-\d\dT\d\d:\d\dZ$/.test(v)||!Number.isFinite(Date.parse(v))||utc(new Date(v))!==v)return null;
 }
 if(end<=start)return null;
 return {title,start,end,place,note};
}
function localTime(v){
 const date=new Date(v);
 if(!Number.isFinite(+date)||new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16)!==v)
   throw Error('Choose a valid date and time.');
 return date;
}
export function draftEvent({title,start,end,place='',note=''},now=Date.now()){
 const a=localTime(start),b=localTime(end);
 if(+a<=now)throw Error('Choose a future start time.');
 if(+b<=+a)throw Error('End must be after the start.');
 const text='📅 '+[title.trim(),utc(a),utc(b),place.trim()||'—',note.trim()||'—'].join(' | ');
 if(!parseEvent(text))throw Error('Check the title and length. Avoid | and line breaks.');
 return text;
}
const stamp=s=>s.replace(/[-:]/g,'').replace('Z','00Z');
const escapeText=s=>s.replace(/[\\;,]/g,c=>'\\'+c);
function fold(line){
 let bytes=0,out='';
 const encoder=new TextEncoder();
 for(const c of line){
   const n=encoder.encode(c).length;
   if(bytes+n>75){out+='\r\n ';bytes=1}
   out+=c;bytes+=n;
 }
 return out;
}
export function calendar(text,id){
 const event=parseEvent(text);
 if(!event||typeof id!=='string'||!/^[a-f0-9]{24}$/i.test(id))throw Error('Invalid event');
 const {title,start,end,place,note}=event;
 return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//ManChat//Events//EN','BEGIN:VEVENT',
 'UID:'+id+'@manchat.invalid','DTSTAMP:'+stamp(utc(new Date())),
 'DTSTART:'+stamp(start),'DTEND:'+stamp(end),'SUMMARY:'+escapeText(title),
 ...(place&&place!=='—'?['LOCATION:'+escapeText(place)]:[]),
 ...(note&&note!=='—'?['DESCRIPTION:'+escapeText(note)]:[]),
 'END:VEVENT','END:VCALENDAR',''].map(fold).join('\r\n');
}
