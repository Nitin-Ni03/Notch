const actions = ['switch', 'minimize', 'maximize', 'left', 'right', 'center', 'resize'];
class DesktopWindows {
  constructor(bridge, ownPid = process.pid) {
    this.bridge = bridge;
    this.ownPid = ownPid;
    this.windows = [];
  }

  async list() {
    const reply = await this.bridge.sendCommand({ cmd: 'windows.list', ownPid: this.ownPid });
    this.windows = Array.isArray(reply?.windows) ? reply.windows.filter(w => w.owner !== this.ownPid && w.id && w.title) : [];
    return this.windows;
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
      handle: target.id,
      owner: target.owner,
      action,
      bounds: action === 'resize' ? [x, y, width, height] : [],
    });
    return reply?.ok ? { ok: true } : { ok: false, error: 'Window closed, restricted or unavailable' };
  }
}
module.exports = { DesktopWindows, actions };
