import { useState } from 'react';
import { inventory, repo } from '../../app/services';
import { useLoad } from '../useLive';
import { errMsg } from '../inventory/common';
import type { FieldDefinition } from '../../domain/types';

export function ColorRules() {
  const { data, reload } = useLoad(() => repo.ensureSettings());
  const [cidr, setCidr] = useState('');
  const [color, setColor] = useState('#22c55e');
  const [msg, setMsg] = useState<string | null>(null);
  if (!data) return null;
  const save = async (rules: { cidr: string; color: string }[]) => { setMsg(null); try { await repo.setColorRules(rules); reload(); return true; } catch (e) { setMsg(errMsg(e)); return false; } };
  return (
    <div className="card" aria-label="Colores de red">
      <h2>Colores de red</h2>
      <p className="muted">Se aplican a las redes cuyo CIDR queda dentro de la regla; si varias coinciden, gana la más específica. Una red con color propio lo conserva.</p>
      <table><thead><tr><th>Color</th><th>CIDR</th><th /></tr></thead><tbody>
        {data.networkColorRules.map((r) => (
          <tr key={r.cidr}><td><span className="swatch" style={{ background: r.color }} /> {r.color}</td><td>{r.cidr}</td>
            <td><button className="danger" onClick={() => void save(data.networkColorRules.filter((x) => x.cidr !== r.cidr))}>Quitar</button></td></tr>
        ))}
      </tbody></table>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save([...data.networkColorRules, { cidr, color }]).then((ok) => { if (ok) setCidr(''); }); }}>
        <label>CIDR de la regla<input value={cidr} onChange={(e) => setCidr(e.target.value)} placeholder="172.16.0.0/12" required /></label>
        <label>Color de la regla<input type="color" value={color} onChange={(e) => setColor(e.target.value)} /></label>
        <button type="submit">Añadir regla</button>
        {msg && <p className="error" role="alert">{msg}</p>}
      </form>
    </div>
  );
}

const TYPES: [FieldDefinition['entityType'], string][] = [['device', 'Dispositivo'], ['installation', 'Instalación'], ['interface', 'Interfaz'], ['ipAddress', 'Dirección IP']];
const VALUE: [FieldDefinition['valueType'], string][] = [['texto', 'Texto'], ['numero', 'Número'], ['booleano', 'Sí/No'], ['lista', 'Lista']];

export function CustomFields() {
  const { data, reload } = useLoad(() => inventory.listFieldDefinitions());
  const [f, setF] = useState({ entityType: 'device' as FieldDefinition['entityType'], key: '', label: '', valueType: 'texto' as FieldDefinition['valueType'], options: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const add = async (e: React.SyntheticEvent) => {
    e.preventDefault(); setMsg(null);
    try {
      const options = f.options.split(',').map((o) => o.trim()).filter(Boolean);
      await inventory.createFieldDefinition({ entityType: f.entityType, key: f.key, label: f.label, valueType: f.valueType, ...(f.valueType === 'lista' ? { options } : {}) });
      setF({ ...f, key: '', label: '', options: '' }); reload();
    } catch (err) { setMsg(errMsg(err)); }
  };
  return (
    <div className="card" aria-label="Campos personalizados">
      <h2>Campos personalizados</h2>
      <p className="muted">Los campos de «Dispositivo» aparecen en la ficha del dispositivo. Quitar un campo elimina su definición, no los valores ya guardados.</p>
      {data && data.length > 0 && <table><thead><tr><th>Entidad</th><th>Clave</th><th>Etiqueta</th><th>Tipo</th><th /></tr></thead><tbody>
        {data.map((d) => <tr key={d.id}><td>{TYPES.find((t) => t[0] === d.entityType)?.[1]}</td><td>{d.key}</td><td>{d.label}</td><td>{VALUE.find((t) => t[0] === d.valueType)?.[1]}</td>
          <td><button className="danger" onClick={() => void inventory.deleteFieldDefinition(d.id).then(reload)}>Quitar</button></td></tr>)}
      </tbody></table>}
      <form className="form" onSubmit={(e) => void add(e)}>
        <label>Entidad<select value={f.entityType} onChange={(e) => setF({ ...f, entityType: e.target.value as FieldDefinition['entityType'] })}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>Clave del campo<input value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} placeholder="armario" required /></label>
        <label>Etiqueta del campo<input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} required /></label>
        <label>Tipo de valor<select value={f.valueType} onChange={(e) => setF({ ...f, valueType: e.target.value as FieldDefinition['valueType'] })}>{VALUE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {f.valueType === 'lista' && <label>Opciones (separadas por comas)<input value={f.options} onChange={(e) => setF({ ...f, options: e.target.value })} /></label>}
        <button type="submit">Añadir campo</button>
        {msg && <p className="error" role="alert">{msg}</p>}
      </form>
    </div>
  );
}
