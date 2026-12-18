// Return the next usable control without wrapping out of the menu.
export function destination(key,index,enabled,columns,rtl=false){
 const step=({'ArrowLeft':rtl?1:-1,'ArrowRight':rtl?-1:1,ArrowUp:-columns,ArrowDown:columns,Home:1,End:-1})[key];
 if(!Number.isInteger(step)||!step)return -1;
 let n=key==='Home'?0:key==='End'?enabled.length-1:index+step;
 for(;n>=0&&n<enabled.length;n+=step)if(enabled[n])return n;
 return -1;
}
