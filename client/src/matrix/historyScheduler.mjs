// Sequential refreshes; never relax authorization checks or retry sends.
export function startHistoryRefresh(update,{interval=3000,maxDelay=15000,schedule=setTimeout,cancel=clearTimeout}={}){
 let stopped=false,timer,failures=0;
 async function tick(){if(stopped)return;try{await update();failures=0;}catch{failures++;}finally{if(!stopped)timer=schedule(tick,Math.min(maxDelay,interval*2**Math.min(failures,4)));}}
 void tick();return ()=>{stopped=true;if(timer!==undefined)cancel(timer);};
}
export function recentRows(rows,limit=100){if(!Number.isInteger(limit)||limit<1||limit>10000)throw Error('Invalid display limit');return rows.slice(-limit);}
export async function guardedPage({client,room,guard,isCurrent}){
 if(!isCurrent())throw Error('Chat changed');const before=await guard();if(!isCurrent()||before.roomId!==room)throw Error('Chat changed');
 if(before.oldState?.paginationToken!==null)await client.scrollback(before,30);
 const after=await guard();if(!isCurrent()||after.roomId!==room)throw Error('Chat changed');return after;
}
