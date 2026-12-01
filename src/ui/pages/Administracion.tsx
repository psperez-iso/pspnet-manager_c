import { useEffect, useRef, useState } from 'react';
import { APP_VERSION, downloadText, repo, safetyDb, store } from '../../app/services';
import { backupFileName, buildBackup, serializeBackup } from '../../persistence/backup/format';
import type { BackupFile } from '../../persistence/backup/format';
import { validateBackupText } from '../../persistence/backup/validate';
import type { ValidationResult } from '../../persistence/backup/validate';
import { restoreReplaceAll } from '../../persistence/backup/restore';
import { classifyStorage, formatBytes } from '../../persistence/storageStatus';
import type { StorageLevel } from '../../persistence/storageStatus';
import { useLoad } from '../useLive';
import { ColorRules, CustomFields } from './AdminInventario';

const LEVEL_TEXT: Record<StorageLevel, string> = {
  desconocido: 'El navegador no informa del espacio disponible.', ok: 'Espacio suficiente.',
  aviso: 'El espacio usado supera el umbral de aviso. Descargue una copia y revise el historial.', critico: 'Espacio casi agotado. Descargue una copia y libere espacio cuanto antes.',
};

function Backups() {
  const [info, setInfo] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [val, setVal] = useState<ValidationResult | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [preDialog, setPreDialog] = useState<((ok: boolean) => void) | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const exportBackup = async () => {
    const file = await buildBackup(await store.readAll(), { appVersion: APP_VERSION });
    const json = serializeBackup(file);
    const name = backupFileName();
    downloadText(name, json);
    const total = Object.values(file.manifest.counts).reduce((a, b) => a + b, 0);
    setInfo(`Copia generada: ${name} · ${new Date(file.exportedAt).toLocaleString('es-ES')} · ${formatBytes(new Blob([json]).size)} · ${total} registro(s).`);
  };

  const onFile = async (f: File | undefined) => {
    setVal(null); setResult(null); setConfirm(false); setText(null);
    if (!f) return;
    setFileName(f.name);
    if (!f.name.toLowerCase().endsWith('.json')) { setVal({ ok: false, errors: [{ code: 'NOT_JSON', message: 'La extensión debe ser .json.' }] }); return; }
    const t = await f.text();
    setText(t);
    setVal(await validateBackupText(t));
  };

  const deliverPreBackup = (file: BackupFile) => new Promise<boolean>((resolve) => {
    downloadText(`PREVIA_${backupFileName()}`, serializeBackup(file));
    setPreDialog(() => resolve);
  });

  const restore = async () => {
    if (!text) return;
    setBusy(true); setResult(null);
    const r = await restoreReplaceAll({
      store, appVersion: APP_VERSION, deliverPreBackup,
      saveInternalSafetyCopy: async (f) => { await safetyDb.copies.put({ id: 'ultima', savedAt: f.exportedAt, json: serializeBackup(f) }); },
    }, { text, confirmReplaceAll: confirm });
    setBusy(false); setPreDialog(null);
    if (r.ok) {
      await repo.noteRestore(`Restauración completa desde «${fileName}»`);
      setResult({ ok: true, msg: 'Restauración completada y verificada. Datos anteriores reemplazados.' });
      setText(null); setVal(null); setConfirm(false); if (fileRef.current) fileRef.current.value = '';
    } else {
      setResult({ ok: false, msg: `La restauración se detuvo en la etapa «${r.stage}»${r.rolledBack ? ' (datos anteriores conservados)' : ''}: ${r.errors.map((e) => e.message).join(' ')}` });
    }
  };

  return (
    <div className="card" aria-labelledby="h-backups">
      <h2 id="h-backups">Copias de seguridad</h2>
      <p className="warn">La copia JSON contiene información sensible de red (IP, topologías, dispositivos). Guárdela en un lugar protegido. No está cifrada.</p>
      <p className="muted">Los datos están en IndexedDB, asociada a este perfil de navegador y a este origen web. Borrar datos del sitio, cambiar de perfil o de dirección web los hace inaccesibles. Una copia descargada es la única protección real.</p>
      <div className="row"><button className="primary" onClick={() => void exportBackup()}>Descargar copia de seguridad</button></div>
      {info && <p role="status" data-testid="backup-info">{info}</p>}

      <h3>Restaurar copia (reemplaza todos los datos actuales)</h3>
      <input ref={fileRef} type="file" accept=".json,application/json" aria-label="Archivo de copia" onChange={(e) => void onFile(e.target.files?.[0])} />
      {val && !val.ok && <div className="error" role="alert" data-testid="restore-error">{val.errors.map((e, i) => <p key={i}>{e.message}{e.detail ? ` (${e.detail.slice(0, 3).map((d) => d.message).join('; ')}…)` : ''}</p>)}<p>No se ha modificado ningún dato.</p></div>}
      {val?.ok && (
        <div data-testid="restore-summary">
          <p>Copia válida de {new Date(val.summary.exportedAt).toLocaleString('es-ES')} (app {val.summary.appVersion}, formato {val.summary.formatVersion}).
            {' '}Contiene: {val.summary.counts.installations} instalación(es), {val.summary.counts.devices} dispositivo(s), {val.summary.counts.ipAddresses} IP, {val.summary.counts.connections} enlace(s), {val.summary.counts.changeLog} entradas de historial.</p>
          {val.warnings.length > 0 && <p className="warn">Avisos: {val.warnings.map((w) => w.message).join('; ')}</p>}
          <p className="warn">Se reemplazarán TODOS los datos actuales. Antes se le pedirá descargar una copia de los datos actuales.</p>
          <label><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> Entiendo que se reemplazarán todos los datos actuales</label>
          <div className="row"><button className="danger" disabled={!confirm || busy} onClick={() => void restore()}>Restaurar y reemplazar</button></div>
        </div>
      )}
      {result && <p className={result.ok ? 'ok' : 'error'} role="status" data-testid="restore-result">{result.msg}</p>}
      {preDialog && (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Copia previa">
          <div className="card">
            <h2>Copia de los datos actuales</h2>
            <p>Se ha iniciado la descarga de la copia previa. Compruebe que el archivo está guardado antes de continuar; la restauración no seguirá sin su confirmación.</p>
            <div className="row"><button onClick={() => preDialog(false)}>Cancelar restauración</button><button className="primary" onClick={() => preDialog(true)}>He guardado la copia previa</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

function Almacenamiento() {
  const [st, setSt] = useState<{ usage?: number; quota?: number; persisted?: boolean }>({});
  const [msg, setMsg] = useState('');
  const refresh = async () => {
    const e = await navigator.storage?.estimate?.();
    const p = await navigator.storage?.persisted?.();
    setSt({ ...(e?.usage !== undefined ? { usage: e.usage } : {}), ...(e?.quota !== undefined ? { quota: e.quota } : {}), ...(p !== undefined ? { persisted: p } : {}) });
  };
  useEffect(() => { void refresh(); }, []);
  const { data: settings } = useLoad(() => repo.ensureSettings());
  const cls = classifyStorage(st.usage, st.quota, settings?.storageThresholds);
  const persist = async () => {
    const ok = await navigator.storage?.persist?.();
    setMsg(ok ? 'Almacenamiento persistente concedido. No sustituye a las copias de seguridad.' : 'El navegador no concedió almacenamiento persistente. Los datos pueden borrarse si falta espacio; haga copias.');
    await refresh();
  };
  return (
    <div className="card">
      <h2>Almacenamiento</h2>
      <p data-testid="storage-usage">{st.usage !== undefined && st.quota !== undefined ? `Usado ${formatBytes(st.usage)} de ${formatBytes(st.quota)} (${((cls.ratio ?? 0) * 100).toFixed(1)} %).` : 'Uso no disponible.'}</p>
      <p className={cls.level === 'ok' ? '' : cls.level === 'desconocido' ? 'muted' : 'warn'}>{LEVEL_TEXT[cls.level]}</p>
      <p>Persistencia: {st.persisted === undefined ? 'no disponible' : st.persisted ? 'concedida' : 'no concedida'}.</p>
      <p className="muted">Pedir persistencia reduce el riesgo de que el navegador borre los datos con poco espacio, pero no protege frente a borrado manual ni sustituye a las copias.</p>
      {st.persisted !== true && <button onClick={() => void persist()}>Solicitar almacenamiento persistente</button>}
      {msg && <p role="status">{msg}</p>}
    </div>
  );
}

function Historial() {
  const { data, reload } = useLoad(async () => ({ log: await repo.listChangeLog(), settings: await repo.ensureSettings(), prune: await repo.previewPrune() }));
  const [exported, setExported] = useState(false);
  const [max, setMax] = useState('');
  useEffect(() => { if (data) setMax(String(data.settings.changeLogRetention.maxEntries ?? '')); }, [data]);
  if (!data) return null;
  const save = async () => {
    const n = Number(max);
    await repo.updateSettings({ changeLogRetention: { ...data.settings.changeLogRetention, ...(Number.isInteger(n) && n >= 1 ? { maxEntries: n } : {}) } });
    setExported(false); reload();
  };
  const exportLog = () => { downloadText(`PSPnet_Historial_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data.log, null, 2)); setExported(true); };
  const prune = async () => { await repo.pruneChangeLog(data.prune); setExported(false); reload(); };
  return (
    <div className="card">
      <h2>Historial de cambios</h2>
      <p data-testid="log-count">{data.log.length} entrada(s) registradas. Es un registro local: no ofrece auditoría independiente.</p>
      <label>Máximo de entradas a conservar <input type="number" min={1} value={max} onChange={(e) => setMax(e.target.value)} /></label>
      <div className="row"><button onClick={() => void save()}>Guardar política</button><button onClick={exportLog}>Exportar historial</button></div>
      {data.prune.length > 0
        ? <p className="warn">Con la política actual se podarían {data.prune.length} entrada(s). Nada se borra sin su confirmación; se recomienda exportar antes.
            {' '}<button className="danger" disabled={!exported} onClick={() => void prune()}>Podar ahora</button>{!exported && ' (exporte el historial para habilitar)'}</p>
        : <p className="muted">Ninguna entrada excede la política actual.</p>}
    </div>
  );
}

export function Administracion() {
  return (
    <section>
      <h1>Administración</h1>
      <Backups />
      <ColorRules />
      <CustomFields />
      <Almacenamiento />
      <Historial />
      <div className="card"><h2>Acerca de</h2><p>PSPnet Manager {APP_VERSION}. Esta aplicación no envía datos a ningún servidor: todo se guarda en este navegador.</p></div>
    </section>
  );
}
