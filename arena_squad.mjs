// Coordination is local to the staged officers in one arena round.
export function createArenaSquad(ops, emit) {
  const moving = new Map();
  let nextAlert = 0;
  let nextCheck = 0;
  const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const fit = w => w.available && ops.living(w.entity) && ops.ready(w.entity.id);

  function finish(order, reason) {
    const {w, start, goal} = order;
    moving.delete(w.entity.id);
    if (w.action === 'reposition') {
      w.action = '';
      w.until = 0;
    }
    const at = ops.living(w.entity) ? ops.position(w.entity.id) : start;
    emit({type:'squad_move', name:w.label, reason, metres:+distance(start, at).toFixed(1),
      remaining:+distance(goal, at).toFixed(1), incident:order.incident});
  }

  function route(order, alternate, now) {
    const ped = order.w.entity.id;
    const reserved = [...moving.values()].filter(other => other !== order).map(other => other.goal);
    if (alternate) reserved.push(order.goal);
    const goal = ops.destination(ped, order.danger, reserved, order.side, alternate);
    if (!goal) return false;
    ops.walk(ped, goal);
    order.goal = goal;
    order.best = distance(ops.position(ped), goal);
    order.progressAt = now;
    return true;
  }

  function dispatch(reporter,nearby,fact,now,rememberAlert,briefed){
    if(!fit(reporter))return;
    const origin=ops.position(reporter.entity.id);
    const others=nearby.filter(({w})=>fit(w) && !ops.exchanges?.owns(w.entity.id) && distance(origin,ops.position(w.entity.id))<=32);
    if(!others.length)return;
    const responders = [];
    for (const {w} of others) {
      const order = {w, at:now, start:ops.position(w.entity.id), incident:fact.id,
        danger:fact.point, side:responders.length ? -1 : 1, retried:false};
      if (!route(order, false, now)) continue;
      moving.set(w.entity.id, order);
      w.action = 'reposition';
      w.until = Infinity;
      responders.push({name:w.label, goal:order.goal.map(v => +v.toFixed(1))});
      if (responders.length === 2) break;
    }
    for (const {w} of others) if(w!==briefed)rememberAlert(w, reporter, fact,'radio',now);
    reporter.action = 'alert squad';
    reporter.until = now + 2200;
    reporter.acted = Math.max(reporter.acted, fact.id);
    emit({type:'squad_alert', reporter:reporter.label, recipients:others.map(o=>o.w.label),
      incident:fact.id, inPerson:briefed?.label, responders});
  }

  function tick(people, now, fighting, rememberAlert) {
    if (!fighting) {
      for (const order of moving.values()) {
        if (fit(order.w)) ops.stop(order.w.entity.id);
        finish(order, 'round ended');
      }
      return;
    }
    if (now < nextCheck) return;
    nextCheck = now + 220;
    for (const order of moving.values()) {
      if (!fit(order.w)) { finish(order, 'interrupted'); continue; }
      const gap = distance(ops.position(order.w.entity.id), order.goal);
      if (gap <= 1.6) { finish(order, 'arrived'); continue; }
      if (gap < order.best - .35) { order.best = gap; order.progressAt = now; }
      if (now - order.progressAt < 2200 && now - order.at < 6500) continue;
      if (!order.retried && now - order.at < 5000) {
        order.retried = true;
        if (route(order, true, now)) continue;
      }
      finish(order, 'route ended');
    }
    if (now < nextAlert || moving.size) return;
    const officers = people.filter(w => w.role === 'Officer' && fit(w) && !ops.exchanges?.owns(w.entity.id));
    if (officers.length < 2) return;
    for (const reporter of officers) {
      const fact = reporter.memory.findLast(f => f.sense !== 'told' && now - f.time <= 1800);
      if (!fact) continue;
      const origin = ops.position(reporter.entity.id);
      const others = officers.filter(w => w !== reporter)
        .map(w => ({w, gap:distance(origin, ops.position(w.entity.id))}))
        .filter(other => other.gap <= 32).sort((a, b) => a.gap - b.gap);
      if (!others.length) continue;
      nextAlert = now + 8500;
      const partner=ops.exchanges?.start(reporter,others.map(o=>o.w),now,'squad',
        (listener,time)=>rememberAlert(listener,reporter,fact,'face',time),
        (time,active,briefed)=>{if(active)dispatch(reporter,others,fact,time,rememberAlert,briefed);});
      if(!partner)dispatch(reporter,others,fact,now,rememberAlert,null);
      return;
    }
  }
  return {tick, owns:ped => moving.has(ped)};
}
