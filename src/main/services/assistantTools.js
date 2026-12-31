const { TOPICS } = require('../eventBus');
const { actions } = require('./desktopWindows');

const text = { type: 'string', minLength: 1, maxLength: 160 };
const level = { type: 'integer', minimum: 0, maximum: 100 };
const choice = (...values) => ({ type: 'string', enum: values });
const definitions = {
  open_app: { name: text },
  search_files: { query: text },
  open_folder: { name: text },
  set_volume: { percent: level },
  set_brightness: { percent: level },
  get_battery: {},
  get_cpu_ram: {},
  start_focus: { minutes: { type: 'integer', minimum: 1, maximum: 240 } },
  create_task: { title: text },
  change_setting: {
    setting: choice('wifi', 'bluetooth', 'nightLight', 'dnd', 'airplane'),
    enabled: { type: 'boolean' },
  },
  media: { action: choice('play', 'pause', 'prev', 'next', 'toggle') },
  window: { title: text, action: choice(...actions.filter((a) => a !== 'resize')) },
};
const schemas = Object.entries(definitions).map(([name, properties]) => ({
  type: 'function',
  function: {
    name,
    description: name.replaceAll('_', ' '),
    parameters: {
      type: 'object',
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  },
}));

function validate(name, args) {
  if (!Object.hasOwn(definitions, name) || !args || typeof args !== 'object' || Array.isArray(args))
    return false;
  const fields = definitions[name];
  return (
    Object.keys(args).length === Object.keys(fields).length &&
    Object.entries(fields).every(([key, rule]) => {
      const v = args[key];
      if (rule.enum) return rule.enum.includes(v);
      if (rule.type === 'integer') return Number.isInteger(v) && v >= rule.minimum && v <= rule.maximum;
      if (rule.type === 'boolean') return typeof v === 'boolean';
      return typeof v === 'string' && v.trim() && v.length <= 160 && !/[\x00-\x1f\u202a-\u202e]/.test(v);
    })
  );
}

async function execute(service, call, signal) {
  let args;
  try {
    args = JSON.parse(call.args);
  } catch {
    return { ok: false, error: 'Malformed tool arguments' };
  }
  const { name } = call;
  const {
    launcherService: launcher,
    windowsSystemService: system,
    desktop,
    mediaService,
    storeService,
  } = service;
  if (!storeService.getSettings().aiTools || !validate(name, args))
    return { ok: false, error: 'Tool disabled or invalid' };
  const matches = (s, q) => s.toLowerCase().includes(q.toLowerCase());
  let target;
  if (name === 'open_app') target = launcher.appsIndex.find((a) => matches(a.title, args.name));
  if (name === 'open_folder') target = launcher.roots.find((root) => matches(root, args.name));
  if (name === 'window') target = (await desktop.list()).find((w) => matches(w.title, args.title));
  if (['open_app', 'open_folder', 'window'].includes(name) && !target)
    return { ok: false, error: 'No matching approved target' };
  const detail = [JSON.stringify(args), target?.title || target, target?.filePath].filter(Boolean).join('\n');
  signal.throwIfAborted();
  if (!(await service.confirm('Allow ' + name.replaceAll('_', ' ') + '?', detail)))
    return { ok: false, error: 'Declined' };
  signal.throwIfAborted();
  if (!storeService.getSettings().aiTools) return { ok: false, error: 'Permission revoked' };
  const snapshot = system.getState();
  const sys = snapshot.system;
  switch (name) {
    case 'open_app':
      if (launcher.appsById.get(target.id) !== target) return { ok: false, error: 'App index changed' };
      return launcher.execute(target);
    case 'open_folder': {
      if (!launcher.roots.includes(target)) return { ok: false, error: 'Folder permission revoked' };
      const error = await launcher.shellApi.openPath(target);
      return { ok: !error, error };
    }
    case 'window':
      return desktop.act({ id: target.id, action: args.action });
    case 'search_files':
      return {
        ok: true,
        files: [...launcher.files.values()]
          .filter((f) => matches(f.title, args.query))
          .slice(0, 8)
          .map((f) => f.filePath),
      };
    case 'get_battery':
      return sys.hasBattery
        ? { ok: true, percent: sys.batteryPct, charging: sys.charging }
        : { ok: false, error: 'No battery data' };
    case 'get_cpu_ram':
      return { ok: sys.cpu != null && sys.ramPct != null, cpu: sys.cpu, ram: sys.ramPct };
    case 'start_focus':
    case 'create_task':
      system.eventBus.publish(TOPICS.ISLAND_COMMAND, { type: name, payload: args });
      return { ok: true, dispatched: name };
    case 'set_volume':
    case 'set_brightness': {
      const volume = name === 'set_volume';
      if (!(volume ? snapshot.audio : snapshot.brightness).available)
        return { ok: false, error: 'Device unavailable' };
      const response = await system.bridgeService.sendCommand({
        cmd: volume ? 'volume.set' : 'brightness.set',
        value: args.percent,
      });
      return { ok: response?.ok === true };
    }
    case 'change_setting':
      return { ok: (await system.setToggle(args.setting, args.enabled)).ok };
    case 'media':
      if (!mediaService.getState().hasSession) return { ok: false, error: 'No session' };
      return mediaService.command(args.action);
  }
}
module.exports = { schemas, validate, execute };
