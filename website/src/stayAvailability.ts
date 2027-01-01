// Sample inventory only. The check-out date is not a booked night.
export function sampleShift(index:number, start:number, nights:number, limit=0) {
  if (!Number.isInteger(start) || !Number.isInteger(nights) || nights < 1 || start < 0) return;
  const blocked = 7 + index*5;
  for (let distance=0; distance<=Math.min(limit,30); distance++) {
    for (const shift of distance ? [-distance,distance] : [0]) {
      const arrival = start + shift;
      if (arrival>=0 && (arrival+nights<=blocked || arrival>=blocked+2)) return shift;
    }
  }
}

// Match the dates shown in the planner, even after a flexible search shifted them.
export function matchesStay(home:{index:number;capacity:number;beds:number},
  plan:{start:number;end:number;guests:number;beds:number}) {
  if(home.capacity<plan.guests || home.beds<plan.beds) return false;
  if(plan.start<0) return true;
  const nights=plan.end<0 ? 1 : plan.end-plan.start;
  return sampleShift(home.index,plan.start,nights)===0;
}
