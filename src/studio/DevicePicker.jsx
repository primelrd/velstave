// Output and microphone pickers, shared by the setup wizard and Settings.
import { useEffect, useState } from 'react';
import { RefreshCw, Speaker, Mic } from 'lucide-react';
import { listAudioDevices, canPickOutput } from './devices.js';
import { useT } from './i18n.jsx';

// `only`: 'output' or 'input' to show one picker (the setup wizard asks one thing per step)
export default function DevicePicker({ prefs, onChange, only = null }) {
  const t = useT();
  const [devices, setDevices] = useState({ inputs: [], outputs: [] });
  const scan = (ask) => listAudioDevices(ask).then(setDevices).catch(() => {});
  useEffect(() => {
    scan(false);
  }, []);
  const unnamed = [...devices.inputs, ...devices.outputs].some((d) => !d.label);
  const sel = 'w-full rounded-md border border-line bg-ink px-2 py-1.5 text-xs text-text outline-none focus:border-teal';
  return (
    <div className={`grid gap-3 ${only ? '' : 'sm:grid-cols-2'}`}>
      {only !== 'input' && <label className="text-xs text-mute">
        <span className="mb-1 flex items-center gap-1.5"><Speaker size={13} /> {t('settings.output')}</span>
        <select className={sel} value={prefs.outputId} disabled={!canPickOutput()} onChange={(e) => onChange({ ...prefs, outputId: e.target.value })}>
          <option value="">{t('settings.default')}</option>
          {devices.outputs.map((d, i) => (
            <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Output ${i + 1}`}</option>
          ))}
        </select>
        {!canPickOutput() && <span className="mt-1 block text-[11px] text-dim">{t('settings.outputNote')}</span>}
      </label>}
      {only !== 'output' && <label className="text-xs text-mute">
        <span className="mb-1 flex items-center gap-1.5"><Mic size={13} /> {t('settings.input')}</span>
        <select className={sel} value={prefs.inputId} onChange={(e) => onChange({ ...prefs, inputId: e.target.value })}>
          <option value="">{t('settings.default')}</option>
          {devices.inputs.map((d, i) => (
            <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Input ${i + 1}`}</option>
          ))}
        </select>
      </label>}
      {(unnamed || devices.inputs.length === 0) && (
        <button type="button" onClick={() => scan(true)} className="inline-flex w-max items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs text-text hover:border-teal sm:col-span-2">
          <RefreshCw size={12} /> {t('settings.showNames')}
        </button>
      )}
    </div>
  );
}
