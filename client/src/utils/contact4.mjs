export function contactText(name,phone){
  if(typeof name!=="string" || typeof phone!=="string" ||
     /[\p{Cc}\p{Cf}•\u2028\u2029]/u.test(name) ||
     !/^[+0-9 ().-]+$/.test(phone)) return "";
  const n=name.trim().replace(/ +/g," ");
  const p=phone.replace(/[ ().-]/g,"");
  if(!n || n.length>80 || !/^\+?[0-9]{7,15}$/.test(p)) return "";
  return "👤 "+n+" • "+p;
}
export function readContact(text){
  if(typeof text!=="string" || !text.startsWith("👤 ")) return null;
  const [name,phone]=text.slice(3).split(" • ");
  return contactText(name,phone)===text ? {name,phone}:null;
}
