import { useState } from 'react';
import { inventory } from '../../app/services';
import { resolveNetworkColor } from '../../domain/colors';
import { NeedsDecisionError } from '../../persistence/inventory';
import type { BackupData, Network } from '../../domain/types';
import { Decision, Field, errMsg } from './common';

interface Props { data: BackupData; reload: () => void }
const EMPTY = { installationId: '', name: '', cidr: '', vlan: '', color: '', notes: '' };

export function NetworksTab({ data, reload }: Props) {
  const [f, setF] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [del, setDel] = useState<Network | null>(null);
  const rules = data.settings[0]?.networkColorRules ?? [];
  const set = (k: keyof typeof EMPTY, v: string) => setF((x) => ({ ...x, [k]: v }));

  const toInput = () => ({
    ...(f.installationId ? { installationId: f.installationId } : {}), name: f.name, cidr: f.cidr,
    ...(f.vlan.trim() !== '' ? { vlanId: Number(f.vlan) } : {}), ...(f.color.trim() ? { color: f.color } : {}), ...(f.notes.trim() ? { notes: f.notes } : {}),
  });
  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault(); setMsg(null);
    try {
      if (editing) { const cur = data.networks.find((n) => n.id === editing); await inventory.updateNetwork(editing, { ...toInput(), hidden: cur?.hidden ?? false }); }
      else await inventory.createNetwork(toInput());
      setF(EMPTY); setEditing(null); reload();
    } catch (err) { setMsg(errMsg(err)); }
  };
  const edit = (n: Network) => { setEditing(n.id); setF({ installationId: n.installationId ?? '', name: n.name, cidr: n.cidr, vlan: n.vlanId?.toString() ?? '', color: n.color ?? '', notes: n.notes ?? '' }); };
  const toggleHidden = async (n: Network) => { await inventory.updateNetwork(n.id, { ...(n.installationId ? { installationId: n.installationId } : {}), name: n.name, cidr: n.cidr, ...(n.vlanId !== undefined ? { vlanId: n.vlanId } : {}), ...(n.color ? { color: n.color } : {}), ...(n.notes ? { notes: n.notes } : {}), hidden: !n.hidden }); reload(); };
  const doDelete = async (n: Network, unlink?: boolean) => {
    setMsg(null);
    try { await inventory.deleteNetwork(n.id, unlink); setDel(null); reload(); }
    catch (err) { if (err instanceof NeedsDecisionError) setDel(n); else { setDel(null); setMsg(errMsg(err)); } }
  };
  const ipCount = (id: string) => data.ipAddresses.filter((i) => i.networkId === id).length;
  const instName = (id?: string) => (id ? data.installations.find((i) => i.id === id)?.name ?? '—' : 'Global');

  return (
    <div>
      <form className="card form" onSubmit={(e) => void submit(e)} aria-label="Formulario de red">
        <Field label="Instalación"><select value={f.installationId} onChange={(e) => set('installationId', e.target.value)}><option value="">Global (todas)</option>{data.installations.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
        <Field label="Nombre de la red"><input value={f.name} onChange={(e) => set('name', e.target.value)} required /></Field>
        <Field label="CIDR de la red"><input value={f.cidr} onChange={(e) => set('cidr', e.target.value)} placeholder="10.250.1.0/28" required /></Field>
        <Field label="VLAN (opcional)"><input type="number" min={0} max={4095} value={f.vlan} onChange={(e) => set('vlan', e.target.value)} /></Field>
        <Field label="Color propio (opcional)"><input value={f.color} onChange={(e) => set('color', e.target.value)} placeholder="#RRGGBB" /></Field>
        <Field label="Notas de la red"><input value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        <div className="row"><button type="submit" className="primary">{editing ? 'Guardar red' : 'Crear red'}</button>{editing && <button type="button" onClick={() => { setEditing(null); setF(EMPTY); }}>Cancelar edición</button>}</div>
        {msg && <p className="error" role="alert">{msg}</p>}
      </form>
      {data.networks.length === 0 ? <div className="card"><p>No hay redes. Cree una con su CIDR; la VLAN es opcional. Las reglas de color globales se editan en Administración.</p></div> : (
        <table className="card" aria-label="Redes">
          <thead><tr><th>Color</th><th>Nombre</th><th>CIDR</th><th>VLAN</th><th>Instalación</th><th>IP</th><th>Estado</th><th /></tr></thead>
          <tbody>{data.networks.map((n) => {
            const color = resolveNetworkColor(n, rules);
            return (
              <tr key={n.id}>
                <td><span className="swatch" style={{ background: color ?? 'transparent' }} title={color ? (n.color ? 'Color propio' : 'Regla global') : 'Sin color'} /></td>
                <td>{n.name}</td><td>{n.cidr}</td><td>{n.vlanId ?? '—'}</td><td>{instName(n.installationId)}</td><td>{ipCount(n.id)}</td><td>{n.hidden ? 'Oculta' : 'Visible'}</td>
                <td className="row"><button onClick={() => edit(n)}>Editar</button><button onClick={() => void toggleHidden(n)}>{n.hidden ? 'Mostrar' : 'Ocultar'}</button><button className="danger" onClick={() => void doDelete(n)}>Eliminar</button></td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
      {del && <Decision title={`Eliminar la red «${del.name}»`} onCancel={() => setDel(null)}
        text={<p>La red tiene {ipCount(del.id)} IP asociada(s). Si continúa, las IP <strong>se conservan</strong> pero quedan sin red asociada.</p>}
        options={[{ label: 'Desvincular IP y eliminar red', kind: 'danger', onClick: () => void doDelete(del, true) }]} />}
    </div>
  );
}
