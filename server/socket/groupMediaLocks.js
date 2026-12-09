const owners = new Map();
exports.acquire = (id, owner) => { if (owners.has(id)) return false; owners.set(id, owner); return true; };
exports.release = (id, owner) => { if (owners.get(id) === owner) owners.delete(id); };
  