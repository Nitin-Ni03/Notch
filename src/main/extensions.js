// Extensions contribute data only. No module loading, eval or callbacks.
const kinds = new Set(['activities','commands','widgets','integrations','notificationHandlers']);
const identifier = /^[a-z][a-z0-9-]{0,47}$/;

class ExtensionRegistry {
  #entries = new Map();

  register(json, grants) {
    if(typeof json!=='string'||json.length>16384) throw Error('Expected a small JSON manifest');
    const {id, contributions}=JSON.parse(json);
    if(typeof id!=='string'||!identifier.test(id)||this.#entries.has(id)||
       !Array.isArray(contributions)||contributions.length>32) throw Error('Invalid extension');
    const records=contributions.map(({kind,name,label})=>{
      if(!kinds.has(kind)||!grants?.has(kind)) throw Error('Permission denied');
      if(typeof name!=='string'||!identifier.test(name)||typeof label!=='string'||!label.trim()||label.length>80)
        throw Error('Invalid contribution');
      return Object.freeze({id:id+'.'+name,kind,label});
    });
    if(new Set(records.map(r=>r.id)).size!==records.length) throw Error('Duplicate contribution');
    this.#entries.set(id,records);
    return ()=>{if(this.#entries.get(id)===records) this.#entries.delete(id);};
  }

  list(kind) {
    return [...this.#entries.values()].flat().filter(r=>r.kind===kind);
  }
}
module.exports={ExtensionRegistry};
