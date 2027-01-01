export const defaults = { palm:'controls', fist:'toggle', left:'prev', right:'next', up:'louder', down:'quieter', pinch:'media', two:'off', movement:'off' };

export function pose(p, sensitivity) {
  const distance = (i,j) => Math.hypot(p[i].x-p[j].x,p[i].y-p[j].y);
  const span = distance(5,17);
  if (span < .065) return '';
  const fingers = [8,12,16,20].map(i=>distance(i,0)>1.18*distance(i-2,0));
  if (distance(4,8)<span*(.18+sensitivity*.0018) && fingers[1]) return 'pinch';
  if (fingers.every(Boolean)) return 'palm';
  if (fingers.join() === 'true,true,false,false') return 'two';
  if (!fingers.some(Boolean)) {
    const dy = (p[2].y-p[4].y)/span;
    if (Math.abs(dy)>.64 && distance(4,5)>span*.55) return dy>0?'up':'down';
    return 'fist';
  }
  return '';
}

export function detector() {
  let trail=[], last='', count=0, locked='', until=0;
  return (points,time,{sensitivity=50,cooldown=1200})=>{
    if (!points) { trail=[]; last=''; count=0; locked=''; return; }
    const {x,y}=points[9];
    trail=trail.filter(t=>time-t.time<420);
    trail.push({x,y,time});
    const dx=trail[0].x-x, dy=trail[0].y-y;
    const threshold=.34-sensitivity*.0016;
    const swipe=trail.length>=3 && Math.abs(dx)>threshold && Math.abs(dx)>2*Math.abs(dy);
    const gesture=swipe ? (dx>0?'right':'left') : Math.abs(dy)>threshold?'movement':pose(points,sensitivity);
    count=gesture===last?count+1:1;
    last=gesture;
    if (!gesture && count>=3) locked='';
    if (!gesture || gesture===locked || time<until || (!swipe && count<(gesture==='movement'?2:5))) return;
    trail=[]; locked=gesture; until=time+cooldown;
    return gesture;
  };
}
