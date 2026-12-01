// Keep leaderboard data intact; hide exactly zero-point rows in the display.
export const visibleRatedMembers = (members=[]) => members.filter(m=>Number(m.points??0)!==0);
export const countUnread = (rows=[]) => rows.filter(row=>!row.read_at).length;
export function newAdminNotifications(rows,seen,initialized){
  if(!initialized)return [];
  return rows.filter(row=>!row.read_at&&!seen.has(row.id)).reverse();
}
export function notificationId(id){
  return Math.abs(Array.from(String(id)).reduce((a,c)=>(a*31+c.charCodeAt(0))|0,7))%2147483000;
}
