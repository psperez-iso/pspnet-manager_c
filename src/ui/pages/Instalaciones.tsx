import { useState } from 'react';
import { repo } from '../../app/services';
import { useLoad } from '../useLive';
import type { DeleteImpact } from '../../persistence/repo';
import type { Installation, InstallationKind } from '../../domain/types';

const KINDS: [InstallationKind, string][] = [
  ['eolico', 'Parque eólico'], ['fotovoltaica', 'Planta fotovoltaica'], ['termosolar', 'Termosolar'], ['subestacion', 'Subestación'],
  ['centro_control', 'Centro de control'], ['bess', 'BESS'], ['hidroelectrica', 'Hidroeléctrica'], ['otro', 'Otro'],
];
const kindLabel = (k: InstallationKind) => KINDS.find((x) => x[0] === k)?.[1] ?? k;

export function Instalaciones() {
  const { data, error, reload } = useLoad(() => repo.listInstallations());
  const [name, setName] = useState('');
  const [kind, setKind] = useState<InstallationKind>('eolico');
  const [location, setLocation] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<{ inst: Installation; impact: DeleteImpact } | null>(null);

  const add = async (e: React.SyntheticEvent) => {
    e.preventDefault(); setMsg(null);
    try { await repo.createInstallation({ name, kind, location }); setName(''); setLocation(''); reload(); }
    catch (err) { setMsg((err as Error).message); }
  };
  const askDelete = async (inst: Installation) => setToDelete({ inst, impact: await repo.deleteImpact(inst.id) });
  const confirmDelete = async () => { if (!toDelete) return; await repo.deleteInstallation(toDelete.inst.id); setToDelete(null); reload(); };

  return (
    <section>
      <h1>Instalaciones</h1>
      <form className="card form" onSubmit={(e) => void add(e)}>
        <label>Nombre<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label>Tipo<select value={kind} onChange={(e) => setKind(e.target.value as InstallationKind)}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>Ubicación<input value={location} onChange={(e) => setLocation(e.target.value)} /></label>
        <button type="submit" className="primary">Crear instalación</button>
        {msg && <p className="error" role="alert">{msg}</p>}
      </form>
      {error && <div className="card error" role="alert">{error}</div>}
      {data && data.length === 0 && <div className="card"><p>No hay instalaciones todavía.</p></div>}
      {data && data.length > 0 && (
        <table className="card">
          <thead><tr><th>Nombre</th><th>Tipo</th><th>Ubicación</th><th /></tr></thead>
          <tbody>{data.map((i) => (
            <tr key={i.id}><td>{i.name}</td><td>{kindLabel(i.kind)}</td><td>{i.location ?? '—'}</td>
              <td><button className="danger" onClick={() => void askDelete(i)}>Eliminar</button></td></tr>
          ))}</tbody>
        </table>
      )}
      {toDelete && (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Confirmar eliminación">
          <div className="card">
            <h2>¿Eliminar «{toDelete.inst.name}»?</h2>
            <p>Se eliminarán de forma permanente: {toDelete.impact.devices} dispositivo(s), {toDelete.impact.interfaces} interfaz(ces), {toDelete.impact.ipAddresses} IP, {toDelete.impact.networks} red(es), {toDelete.impact.connections} enlace(s), {toDelete.impact.groups} grupo(s), {toDelete.impact.diagrams} esquema(s) y {toDelete.impact.validationVersions} versión(es) validada(s). Descargue una copia de seguridad antes si no está seguro.</p>
            <div className="row"><button onClick={() => setToDelete(null)}>Cancelar</button><button className="danger" onClick={() => void confirmDelete()}>Eliminar definitivamente</button></div>
          </div>
        </div>
      )}
    </section>
  );
}
