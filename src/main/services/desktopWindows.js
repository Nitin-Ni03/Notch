const actions = ['switch', 'minimize', 'maximize', 'left', 'right', 'center', 'resize'];
class DesktopWindows {
  constructor(bridge, ownPid = process.pid) {
    this.bridge = bridge;
    this.ownPid = ownPid;
    this.windows = [];
  }

  async list() {
    const reply = await this.bridge.sendCommand({ cmd: 'windows.list', ownPid: this.ownPid });
    this.monitors = Array.isArray(reply?.monitors) ? reply.monitors : [];
    this.windows = Array.isArray(reply?.windows) ? reply.windows.filter(w => w.owner !== this.ownPid && w.id && w.title) : [];
    return this.windows;
  }

  async layout(command) {
    if (command==='capture') {
      const windows=await this.list();
      this.saved=windows.filter(w=>w.bounds?.length===4).slice(0,32);
      return this.saved.length;
    }
    if(command!=='restore' || !this.saved) return 0;
    await this.list();
    let count=0;
    for(const {id,owner,bounds:[x,y,width,height]} of this.saved) {
      if(this.windows.some(w=>w.id===id && w.owner===owner) &&
        (await this.act({id,action:'resize',x,y,width,height})).ok) count++;
    }
    return count;
  }

  async act(input) {
    const target = this.windows.find((w) => w.id === input?.id);
    if (!target || !actions.includes(input.action)) return { ok: false, error: 'Refresh the window list' };
    const { action, x, y, width, height } = input;
    if (
      action === 'resize' &&
      (![x, y, width, height].every((n) => Number.isInteger(n) && Math.abs(n) <= 32768) ||
        width < 200 ||
        height < 120)
    )
      return { ok: false, error: 'Invalid bounds' };
    const reply = await this.bridge.sendCommand({
      cmd: 'windows.act',
      monitor: Number.isInteger(input.monitor) && input.monitor>=0 && input.monitor<this.monitors?.length ? input.monitor : null,
      handle: target.id,
      owner: target.owner,
      action,
      bounds: action === 'resize' ? [x, y, width, height] : [],
    });
    return reply?.ok ? { ok: true } : { ok: false, error: 'Window closed, restricted or unavailable' };
  }
}
module.exports = { DesktopWindows, actions };
