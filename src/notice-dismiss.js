export function shouldDismissSwipe(start,end){return !!start&&!!end&&end.x-start.x>=64&&end.x-start.x>Math.abs(end.y-start.y)*1.5;}
export function readDismissedNotice(storage,userId,key){try{return !!userId&&storage.getItem('forma:feed-dismiss:'+userId+':'+key)==='1';}catch{return false;}}
export function saveDismissedNotice(storage,userId,key){try{if(userId)storage.setItem('forma:feed-dismiss:'+userId+':'+key,'1');return !!userId;}catch{return false;}}
