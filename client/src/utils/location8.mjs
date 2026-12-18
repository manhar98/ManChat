const base='https://www.google.com/maps/search/?api=1&query=';
export function pin(latitude,longitude){
 if(!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180)
   throw Error('Invalid coordinates. Try again.');
 return latitude.toFixed(5)+','+longitude.toFixed(5);
}
export function makeLocation(value){
 if(typeof value!=='string')return null;
 const query=value.trim();
 if(!query||query.length>160||/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/u.test(query))return null;
 try{
   const href=base+encodeURIComponent(query);
   return {query,href,text:'📍 '+query+' · '+href};
 }catch{return null}
}
export function readLocation(text){
 if(typeof text!=='string'||text.length>1800||!text.startsWith('📍 '))return null;
 const i=text.lastIndexOf(' · '+base);
 if(i<3)return null;
 const result=makeLocation(text.slice(3,i));
 return result?.text===text?result:null;
}
export function locateOnce(secure,geo){
 return new Promise((resolve,reject)=>{
   if(!secure||typeof geo?.getCurrentPosition!=='function'){
     reject(Error('Use HTTPS or localhost for device location, or enter a place below.'));
     return;
   }
   geo.getCurrentPosition(({coords})=>{
     try{
       const query=pin(coords.latitude,coords.longitude);
       const accuracy=Number.isFinite(coords.accuracy)&&coords.accuracy>=0?Math.ceil(coords.accuracy):null;
       resolve({query,accuracy});
     }catch(e){reject(e)}
   },e=>reject(Error(e.code===1?'Permission denied. Enter a place or allow location in browser settings.':
     e.code===3?'Location timed out. Try again or enter a place.':'Location unavailable. Enter a place instead.')),
   {enableHighAccuracy:true,maximumAge:0,timeout:15000});
 });
}
