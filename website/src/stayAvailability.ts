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
