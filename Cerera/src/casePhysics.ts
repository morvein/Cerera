export type CaseParticle = {
  id: string; x: number; y: number; vx: number; vy: number; homeX: number; homeY: number; folder: string;
};
export type CaseForces = { repulsion: number; gravity: number; grouping: boolean; radius: number };
export const clampCasePoint = (point: { x: number; y: number }) => ({ x: Math.min(94, Math.max(6, point.x)), y: Math.min(91, Math.max(9, point.y)) });

/** One fixed 60 Hz step. Coordinates stay normalized so resizing preserves the map. */
export function stepCasePhysics(bodies: CaseParticle[], width: number, height: number, forces: CaseForces, pinned: string | null, heat = 1) {
  if (width <= 0 || height <= 0) return 0;
  const sx = width / 100, sy = height / 100;
  const acceleration = bodies.map(() => ({ x: 0, y: 0 }));
  const groups = new Map<string, { x: number; y: number; count: number }>();
  if (forces.grouping) for (const body of bodies) if (body.folder) {
    const group = groups.get(body.folder) ?? { x: 0, y: 0, count: 0 };
    group.x += body.x; group.y += body.y; group.count++;
    groups.set(body.folder, group);
  }
  for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
    let dx = (bodies[i].x - bodies[j].x) * sx, dy = (bodies[i].y - bodies[j].y) * sy;
    if (dx * dx + dy * dy < .01) {
      // Deterministic separation also handles cases imported at identical coordinates.
      const angle = (i * 2.399963 + j * 1.618034) % (Math.PI * 2);
      dx = Math.cos(angle) * .1; dy = Math.sin(angle) * .1;
    }
    // Screen-space coordinates are bounded; sqrt avoids hypot's overflow handling in this hot loop.
    const distance = Math.sqrt(dx * dx + dy * dy);
    const clearance = forces.radius * 2 + 20;
    const repulsion = Math.min(3, forces.repulsion * 35 / (distance * distance + 600)) * heat;
    const collision = Math.max(0, clearance - distance) * .12;
    const pushX = dx / distance * (repulsion + collision), pushY = dy / distance * (repulsion + collision);
    acceleration[i].x += pushX; acceleration[i].y += pushY;
    acceleration[j].x -= pushX; acceleration[j].y -= pushY;
  }
  let speed = 0;
  bodies.forEach((body, index) => {
    if (body.id === pinned) { body.vx = 0; body.vy = 0; return; }
    const force = acceleration[index];
    force.x += (body.homeX - body.x) * sx * .02 + (50 - body.x) * sx * forces.gravity * .000018 * heat;
    force.y += (body.homeY - body.y) * sy * .02 + (50 - body.y) * sy * forces.gravity * .000018 * heat;
    const group = groups.get(body.folder);
    if (group && group.count > 1) {
      force.x += (group.x / group.count - body.x) * sx * .003 * heat;
      force.y += (group.y / group.count - body.y) * sy * .003 * heat;
    }
    body.vx = (body.vx + force.x) * .78;
    body.vy = (body.vy + force.y) * .78;
    const point = clampCasePoint({ x: body.x + body.vx / sx, y: body.y + body.vy / sy });
    if (point.x === 6 || point.x === 94) body.vx = 0;
    if (point.y === 9 || point.y === 91) body.vy = 0;
    body.x = point.x; body.y = point.y;
    speed = Math.max(speed, Math.hypot(body.vx, body.vy));
  });
  return speed;
}
