import { useEffect, useState } from 'react';
import { Download as DownloadIcon, Monitor, Apple, Terminal, ShieldAlert, HardDrive, Mic, Keyboard, FileAudio, LifeBuoy } from 'lucide-react';
import SiteLayout from './Layout.jsx';

const KIND = {
  exe: { title: 'Windows installer', note: 'Recommended. Adds Velstave to the Start menu and desktop.' },
  zip: { title: 'Windows portable ZIP', note: 'No installation: unzip anywhere and run Velstave.exe.' },
};

const HELP = [
  [HardDrive, 'Save your songs', 'Press Save (Ctrl+S). The first time, choose where the .velstave file goes; later saves update it. The file holds every sound in the song, so it can be backed up or moved to another computer. Open it again with Ctrl+O.'],
  [Keyboard, 'Play instruments', 'Select an instrument track and press Keys. Play with A W S E D F T G Y H U J K, change octave with Z and X. A USB MIDI keyboard is picked up automatically.'],
  [Mic, 'Record your voice or guitar', 'Add an Audio track, arm it and press Record. Use headphones while listening to yourself. Settings → Hardware tests checks your microphone and MIDI keyboard.'],
  [FileAudio, 'Export a song', 'Press Export WAV, choose the whole song or the loop range, and pick where to save the file.'],
];

export default function Download() {
  const [manifest, setManifest] = useState(null);
  useEffect(() => {
    fetch('/downloads/releases.json').then((r) => {
      if (!r.ok) throw new Error('No release manifest');
      return r.json();
    }).then((data) => setManifest({ version: data.version, releases: data.releases || [] })).catch(() => setManifest({ releases: [] }));
  }, []);
  const releases = manifest?.releases;
  return (
    <SiteLayout>
      <section className="bg-ink pb-16 pt-32 text-white md:pt-40">
        <div className="mx-auto max-w-5xl px-6">
          <p className="font-semibold text-teal">Velstave for desktop{manifest?.version ? ` · version ${manifest.version}` : ''}</p>
          <h1 className="mt-4 text-4xl font-bold tracking-tight md:text-5xl">Download Velstave</h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-white/75">Install the studio and it opens straight into your music. Instruments, effects, recording, project files and WAV export work without an internet connection. No account, no subscription.</p>
          <div className="mt-9 grid gap-4 sm:grid-cols-2">
            {releases?.map((release) => {
              const kind = KIND[release.filename.split('.').pop()] || { title: release.filename, note: '' };
              return (
                <a key={release.filename} href={release.url || `/downloads/${encodeURIComponent(release.filename)}`} download className="rounded-2xl border border-white/15 bg-white/5 p-6 transition-colors hover:border-teal">
                  <DownloadIcon className="text-teal" size={26} />
                  <div className="mt-4 text-xl font-semibold">{kind.title}</div>
                  <div className="mt-1 text-sm text-white/70">{kind.note}</div>
                  <div className="mt-3 text-sm text-white/60">Windows 10/11 · 64-bit · {(release.bytes / 1048576).toFixed(1)} MB</div>
                  <div className="mt-2 break-all text-xs text-white/40">{release.filename}</div>
                </a>
              );
            })}
          </div>
          {releases === undefined && <p className="mt-6 text-white/70">Checking desktop downloads…</p>}
          {releases?.length === 0 && <p className="mt-6 text-white/70">Desktop downloads are not published on this copy of the site yet.</p>}
        </div>
      </section>

      <section id="requirements" className="mx-auto max-w-5xl px-6 py-16">
        <h2 className="text-3xl font-bold tracking-tight">Which computers can run it</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 p-6">
            <Monitor className="text-teal-deep" size={24} />
            <h3 className="mt-3 text-lg font-bold">Windows</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">Windows 10 or 11, 64-bit. 4 GB of memory and about 400 MB of disk space. Available now.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 p-6">
            <Apple className="text-slate-400" size={24} />
            <h3 className="mt-3 text-lg font-bold">macOS</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">Prepared, not released yet. A Mac build has to be made and tested on a Mac first.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 p-6">
            <Terminal className="text-slate-400" size={24} />
            <h3 className="mt-3 text-lg font-bold">Linux</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">Prepared, not released yet. It will be offered once it has been built and tested on Linux.</p>
          </div>
        </div>
      </section>

      <section id="install" className="bg-paper">
        <div className="mx-auto grid max-w-5xl gap-10 px-6 py-16 md:grid-cols-2">
          <div>
            <h2 className="text-3xl font-bold tracking-tight">Install on Windows</h2>
            <ol className="mt-6 list-decimal space-y-3 pl-5 text-[15px] leading-relaxed text-slate-700">
              <li>Download the Windows installer above.</li>
              <li>Open the downloaded file. Windows may say it “protected your PC” because the installer is not signed yet: choose <b>More info</b>, then <b>Run anyway</b>.</li>
              <li>Choose where to install, then finish. Velstave appears on the desktop and in the Start menu.</li>
              <li>Open Velstave. The first time, pick a language, a colour theme and an empty studio or a starter beat.</li>
            </ol>
            <p className="mt-5 flex items-start gap-2 text-sm text-slate-600"><ShieldAlert size={16} className="mt-0.5 shrink-0 text-amber-600" /> To remove it, use Windows Settings → Apps → Velstave. Your saved .velstave files are not touched.</p>
          </div>
          <figure className="self-start overflow-hidden rounded-2xl border border-slate-200 bg-ink shadow-xl">
            <img src="/screenshots/studio-piano-roll.png" alt="Velstave with the arrangement and the piano roll" width="1600" height="960" loading="lazy" className="w-full" />
            <figcaption className="bg-white px-4 py-2 text-xs text-slate-500">The studio with the Keys panel open.</figcaption>
          </figure>
        </div>
      </section>

      <section id="help" className="mx-auto max-w-5xl px-6 py-16">
        <h2 className="text-3xl font-bold tracking-tight">Getting started</h2>
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {HELP.map(([Icon, title, text]) => (
            <div key={title} className="rounded-2xl border border-slate-200 p-6">
              <Icon className="text-teal-deep" size={22} />
              <h3 className="mt-3 text-lg font-bold">{title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{text}</p>
            </div>
          ))}
        </div>
        <figure className="mt-10 overflow-hidden rounded-2xl border border-slate-200 bg-ink shadow-xl">
          <img src="/screenshots/studio-mixer.png" alt="Velstave mixer with channel strips and the master signal view" width="1600" height="960" loading="lazy" className="w-full" />
          <figcaption className="bg-white px-4 py-2 text-xs text-slate-500">The mixer: faders, pan, meters and the master limiter with a live spectrum.</figcaption>
        </figure>
        <p className="mt-8 flex items-start gap-2 text-sm leading-relaxed text-slate-600">
          <LifeBuoy size={16} className="mt-0.5 shrink-0 text-teal-deep" /> Found a problem? Note what you did, what you expected and what happened, and include the .velstave file if you can.
        </p>
      </section>
    </SiteLayout>
  );
}
