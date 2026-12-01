import { useMemo, useState } from 'react';
import { inventory } from '../../app/services';
import { analyze } from '../../domain/diagnostics';
import { prefixToDotted } from '../../domain/ipv4';
import { suggestNetworks } from '../../domain/suggest';
import { NeedsDecisionError } from '../../persistence/inventory';
import type { DeviceImpact } from '../../persistence/inventory';
import type { BackupData, CustomFields, Device, DeviceInterface, InterfaceKind, IpAddress, IpRole } from '../../domain/types';
import { COMMON_TYPES, Decision, Field, ROLE_LABEL, errMsg } from './common';

interface Props { data: BackupData; deviceId: string | null; installationId: string; onClose: () => void; onSelect: (id: string) => void; reload: () => void }

export function DeviceDrawer({ data, deviceId, installationId, onClose, onSelect, reload }: Props) {
  const device = deviceId ? data.devices.find((d) => d.id === deviceId) : undefined;
  const inst = data.installations.find((i) => i.id === (device?.installationId ?? installationId));
  return (
    <aside className="drawer" role="dialog" aria-label="Ficha de dispositivo">
      <div className="row between"><h2>{device ? device.name : 'Nuevo dispositivo'}</h2><button onClick={onClose} aria-label="Cerrar ficha">Cerrar</button></div>
      {inst && <p className="muted">Instalación: {inst.name}</p>}
      <DeviceForm key={device?.id ?? 'new'} data={data} device={device} installationId={installationId} onSaved={(d) => { onSelect(d.id); reload(); }} onDeleted={() => { onClose(); reload(); }} reload={reload} />
      {device && <><Interfaces data={data} device={device} reload={reload} /><Ips data={data} device={device} reload={reload} /><Findings data={data} device={device} /></>}
    </aside>
  );
}

function DeviceForm({ data, device, installationId, onSaved, onDeleted, reload }: { data: BackupData; device: Device | undefined; installationId: string; onSaved: (d: Device) => void; onDeleted: () => void; reload: () => void }) {
  const defs = data.fieldDefinitions.filter((f) => f.entityType === 'device');
  const [f, setF] = useState({ name: device?.name ?? '', type: device?.type ?? 'Switch', vendor: device?.vendor ?? '', serial: device?.serial ?? '', location: device?.location ?? '', notes: device?.notes ?? '', host: device?.hostDeviceId ?? '' });
  const [custom, setCustom] = useState<CustomFields>(device?.custom ?? {});
  const [msg, setMsg] = useState<string | null>(null);
  const [impact, setImpact] = useState<DeviceImpact | null>(null);
  const instId = device?.installationId ?? installationId;
  const hosts = data.devices.filter((d) => d.installationId === instId && d.id !== device?.id);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault(); setMsg(null);
    const body = { name: f.name, type: f.type, vendor: f.vendor, serial: f.serial, location: f.location, notes: f.notes, ...(f.host ? { hostDeviceId: f.host } : {}), custom };
    try { onSaved(device ? await inventory.updateDevice(device.id, body) : await inventory.createDevice({ ...body, installationId: instId })); }
    catch (err) { setMsg(errMsg(err)); }
  };
  const askDelete = async () => { if (device) setImpact(await inventory.deviceDeleteImpact(device.id)); };
  const del = async (mode?: 'desvincular' | 'cascada') => {
    if (!device) return;
    try { await inventory.deleteDevice(device.id, mode); setImpact(null); onDeleted(); } catch (err) { setImpact(null); setMsg(errMsg(err)); }
  };

  return (
    <>
      <form className="form" onSubmit={(e) => void submit(e)} aria-label="Datos del dispositivo">
        <Field label="Nombre"><input value={f.name} onChange={(e) => set('name', e.target.value)} required /></Field>
        <Field label="Tipo"><input list="tipos" value={f.type} onChange={(e) => set('type', e.target.value)} required /><datalist id="tipos">{COMMON_TYPES.map((t) => <option key={t} value={t} />)}</datalist></Field>
        <Field label="Proveedor"><input value={f.vendor} onChange={(e) => set('vendor', e.target.value)} /></Field>
        <Field label="Número de serie"><input value={f.serial} onChange={(e) => set('serial', e.target.value)} /></Field>
        <Field label="Ubicación"><input value={f.location} onChange={(e) => set('location', e.target.value)} /></Field>
        <Field label="Alojado en (si es una VM)"><select value={f.host} onChange={(e) => set('host', e.target.value)}><option value="">— dispositivo físico / independiente —</option>{hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></Field>
        <Field label="Observaciones"><textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} rows={2} /></Field>
        {defs.map((d) => (
          <Field key={d.id} label={d.label}>
            {d.valueType === 'booleano'
              ? <input type="checkbox" checked={custom[d.key] === true} onChange={(e) => setCustom({ ...custom, [d.key]: e.target.checked })} />
              : d.valueType === 'lista'
                ? <select value={String(custom[d.key] ?? '')} onChange={(e) => setCustom({ ...custom, [d.key]: e.target.value })}><option value="" />{(d.options ?? []).map((o) => <option key={o}>{o}</option>)}</select>
                : <input type={d.valueType === 'numero' ? 'number' : 'text'} value={String(custom[d.key] ?? '')} onChange={(e) => setCustom({ ...custom, [d.key]: d.valueType === 'numero' && e.target.value !== '' ? Number(e.target.value) : e.target.value })} />}
          </Field>
        ))}
        <div className="row">
          <button type="submit" className="primary">{device ? 'Guardar dispositivo' : 'Crear dispositivo'}</button>
          {device && <button type="button" onClick={() => void (async () => { await inventory.setDeviceHidden(device.id, !device.hidden); reload(); })()}>{device.hidden ? 'Mostrar' : 'Ocultar'}</button>}
          {device && <button type="button" className="danger" onClick={() => void askDelete()}>Eliminar</button>}
        </div>
        {msg && <p className="error" role="alert">{msg}</p>}
      </form>
      {impact && device && (impact.directVms.length === 0
        ? <Decision title={`Eliminar «${device.name}»`} onCancel={() => setImpact(null)} text={<p>Se eliminarán también sus {impact.own.interfaces} interfaz(ces), {impact.own.ipAddresses} IP, {impact.own.connections} enlace(s) y {impact.own.diagramNodes} nodo(s) de esquema.</p>} options={[{ label: 'Eliminar definitivamente', kind: 'danger', onClick: () => void del() }]} />
        : <Decision title={`«${device.name}» aloja VMs`} onCancel={() => setImpact(null)}
            text={<><p>VMs alojadas: <strong>{impact.allVms.map((v) => v.name).join(', ')}</strong>. ¿Qué hacer con ellas?</p>
              <p><strong>Desvincular:</strong> se elimina solo «{device.name}» ({impact.own.interfaces} interfaz(ces), {impact.own.ipAddresses} IP, {impact.own.connections} enlace(s)); las VMs se conservan como dispositivos independientes.</p>
              <p><strong>Borrar en cascada:</strong> se eliminan {impact.cascade.devices} dispositivos, {impact.cascade.interfaces} interfaz(ces), {impact.cascade.ipAddresses} IP, {impact.cascade.connections} enlace(s) y {impact.cascade.diagramNodes} nodo(s) de esquema.</p></>}
            options={[{ label: 'Desvincular VMs y eliminar servidor', onClick: () => void del('desvincular') }, { label: 'Borrar servidor y VMs en cascada', kind: 'danger', onClick: () => void del('cascada') }]} />)}
    </>
  );
}

function Interfaces({ data, device, reload }: { data: BackupData; device: Device; reload: () => void }) {
  const list = data.interfaces.filter((i) => i.deviceId === device.id);
  const isVm = device.hostDeviceId !== undefined;
  const blank = { name: '', kind: (isVm ? 'virtual' : 'fisica') as InterfaceKind, portLabel: '', notes: '' };
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<DeviceInterface | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [ask, setAsk] = useState<DeviceInterface | null>(null);
  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault(); setMsg(null);
    try {
      if (editing) await inventory.updateInterface(editing.id, f); else await inventory.createInterface({ deviceId: device.id, ...f });
      setF(blank); setEditing(null); reload();
    } catch (err) { setMsg(errMsg(err)); }
  };
  const del = async (i: DeviceInterface, mode?: 'desvincular' | 'borrar') => {
    setMsg(null);
    try { await inventory.deleteInterface(i.id, mode); setAsk(null); reload(); }
    catch (err) { if (err instanceof NeedsDecisionError) setAsk(i); else { setAsk(null); setMsg(errMsg(err)); } }
  };
  const ipsOf = (id: string) => data.ipAddresses.filter((x) => x.interfaceId === id).length;
  return (
    <section aria-label="Interfaces">
      <h3>Interfaces</h3>
      {isVm && <p className="muted">Dispositivo lógico (VM): sus interfaces son virtuales y distintas de las físicas del anfitrión.</p>}
      {list.length === 0 ? <p className="muted">Sin interfaces.</p> : (
        <table><thead><tr><th>Nombre</th><th>Tipo</th><th>Puerto</th><th>IP</th><th /></tr></thead>
          <tbody>{list.map((i) => <tr key={i.id}><td>{i.name}</td><td>{i.kind === 'fisica' ? 'Física' : 'Virtual'}</td><td>{i.portLabel ?? '—'}</td><td>{ipsOf(i.id)}</td>
            <td className="row"><button onClick={() => { setEditing(i); setF({ name: i.name, kind: i.kind, portLabel: i.portLabel ?? '', notes: i.notes ?? '' }); }}>Editar</button><button className="danger" onClick={() => void del(i)}>Eliminar</button></td></tr>)}</tbody></table>
      )}
      <form className="form" onSubmit={(e) => void submit(e)} aria-label="Formulario de interfaz">
        <Field label="Nombre de la interfaz"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
        <Field label="Tipo de interfaz"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as InterfaceKind })}><option value="fisica">Física</option><option value="virtual">Virtual</option></select></Field>
        <Field label="Etiqueta de puerto"><input value={f.portLabel} onChange={(e) => setF({ ...f, portLabel: e.target.value })} placeholder="ETH1" /></Field>
        <div className="row"><button type="submit">{editing ? 'Guardar interfaz' : 'Añadir interfaz'}</button>{editing && <button type="button" onClick={() => { setEditing(null); setF(blank); }}>Cancelar edición</button>}</div>
        {msg && <p className="error" role="alert">{msg}</p>}
      </form>
      {ask && <Decision title={`Eliminar la interfaz «${ask.name}»`} onCancel={() => setAsk(null)} text={<p>Tiene {ipsOf(ask.id)} IP asociada(s). ¿Se desvinculan (las IP se conservan en el dispositivo) o se borran con la interfaz?</p>}
        options={[{ label: 'Desvincular IP y eliminar interfaz', onClick: () => void del(ask, 'desvincular') }, { label: 'Borrar interfaz e IP', kind: 'danger', onClick: () => void del(ask, 'borrar') }]} />}
    </section>
  );
}

function Ips({ data, device, reload }: { data: BackupData; device: Device; reload: () => void }) {
  const ips = data.ipAddresses.filter((i) => i.deviceId === device.id);
  const itfs = data.interfaces.filter((i) => i.deviceId === device.id);
  const nets = data.networks.filter((n) => n.installationId === undefined || n.installationId === device.installationId);
  const findings = useMemo(() => analyze(data, device.installationId).filter((x) => x.recordType === 'ipAddress'), [data, device.installationId]);
  const blank = { role: 'local' as IpRole, address: '', mask: '', gateway: '', interfaceId: '', networkId: '', vlan: '', destiny: '', notes: '' };
  const [f, setF] = useState(blank);
  const [editing, setEditing] = useState<IpAddress | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof typeof blank, v: string) => setF((x) => ({ ...x, [k]: v }));
  const sugg = suggestNetworks(f.address, data.networks, device.installationId);
  const body = () => ({ role: f.role, address: f.address, mask: f.mask, gateway: f.gateway, destiny: f.destiny, notes: f.notes, ...(f.interfaceId ? { interfaceId: f.interfaceId } : {}), ...(f.networkId ? { networkId: f.networkId } : {}), ...(f.vlan.trim() !== '' ? { vlanId: Number(f.vlan) } : {}) });
  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault(); setMsg(null);
    try { if (editing) await inventory.updateIp(editing.id, body()); else await inventory.createIp({ deviceId: device.id, ...body() }); setF(blank); setEditing(null); reload(); }
    catch (err) { setMsg(errMsg(err)); }
  };
  const edit = (i: IpAddress) => { setEditing(i); setF({ role: i.role, address: i.address, mask: i.prefix !== undefined ? `/${i.prefix}` : '', gateway: i.gateway ?? '', interfaceId: i.interfaceId ?? '', networkId: i.networkId ?? '', vlan: i.vlanId?.toString() ?? '', destiny: i.destiny ?? '', notes: i.notes ?? '' }); };
  const del = async (i: IpAddress) => { await inventory.deleteIp(i.id); reload(); };
  return (
    <section aria-label="Direcciones IP">
      <h3>Direcciones IP</h3>
      {ips.length === 0 ? <p className="muted">Sin direcciones IP.</p> : (
        <table><thead><tr><th>Rol</th><th>IP</th><th>Gateway</th><th>Interfaz</th><th>Red</th><th>Avisos</th><th /></tr></thead>
          <tbody>{ips.map((i) => {
            const fs = findings.filter((x) => x.recordId === i.id);
            return <tr key={i.id}><td>{ROLE_LABEL[i.role]}{i.destiny ? ` → ${i.destiny}` : ''}</td>
              <td>{i.address}{i.prefix !== undefined ? `/${i.prefix}` : ''}{i.prefix !== undefined && <span className="muted"> ({prefixToDotted(i.prefix)})</span>}</td>
              <td>{i.gateway ?? '—'}</td><td>{itfs.find((x) => x.id === i.interfaceId)?.name ?? (i.role === 'nat_corporativa' ? 'no aplica' : '—')}</td>
              <td>{data.networks.find((n) => n.id === i.networkId)?.name ?? '—'}{i.vlanId !== undefined ? ` · VLAN ${i.vlanId}` : ''}</td>
              <td>{fs.length === 0 ? '—' : <ul className="warn tight">{fs.map((x) => <li key={x.code + x.message}>{x.message}</li>)}</ul>}</td>
              <td className="row"><button onClick={() => edit(i)}>Editar</button><button className="danger" onClick={() => void del(i)}>Eliminar</button></td></tr>;
          })}</tbody></table>
      )}
      <form className="form" onSubmit={(e) => void submit(e)} aria-label="Formulario de IP">
        <Field label="Rol de la IP"><select value={f.role} onChange={(e) => set('role', e.target.value)}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Dirección IP"><input value={f.address} onChange={(e) => set('address', e.target.value)} placeholder="10.250.1.8" required /></Field>
        <Field label="Máscara o prefijo"><input value={f.mask} onChange={(e) => set('mask', e.target.value)} placeholder="/28 o 255.255.255.240" /></Field>
        <Field label="Gateway"><input value={f.gateway} onChange={(e) => set('gateway', e.target.value)} /></Field>
        <Field label="Interfaz"><select value={f.interfaceId} onChange={(e) => set('interfaceId', e.target.value)}><option value="">{f.role === 'nat_corporativa' ? 'Sin interfaz (NAT/corporativa)' : '— sin interfaz —'}</option>{itfs.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
        <Field label="Red asociada"><select value={f.networkId} onChange={(e) => set('networkId', e.target.value)}><option value="">— sin red —</option>{nets.map((n) => <option key={n.id} value={n.id}>{n.name} ({n.cidr})</option>)}</select></Field>
        <Field label="VLAN de la IP"><input type="number" min={0} max={4095} value={f.vlan} onChange={(e) => set('vlan', e.target.value)} /></Field>
        <Field label="Destino (p. ej. EXP, TSO)"><input value={f.destiny} onChange={(e) => set('destiny', e.target.value)} /></Field>
        <Field label="Notas de la IP"><input value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        {f.networkId === '' && sugg.length === 1 && <p role="status" data-testid="net-suggestion">Red sugerida por el CIDR: <strong>{sugg[0]!.name}</strong> ({sugg[0]!.cidr}). Es solo una sugerencia. <button type="button" onClick={() => set('networkId', sugg[0]!.id)}>Asociar a {sugg[0]!.name}</button></p>}
        {f.networkId === '' && sugg.length > 1 && <p role="status" className="warn">Varias redes encajan ({sugg.map((s) => s.name).join(', ')}): elija una manualmente.</p>}
        <div className="row"><button type="submit">{editing ? 'Guardar IP' : 'Añadir IP'}</button>{editing && <button type="button" onClick={() => { setEditing(null); setF(blank); }}>Cancelar edición</button>}</div>
        {msg && <p className="error" role="alert">{msg}</p>}
      </form>
    </section>
  );
}

function Findings({ data, device }: { data: BackupData; device: Device }) {
  const fs = useMemo(() => analyze(data, device.installationId).filter((x) => x.deviceId === device.id && x.recordType === 'interface'), [data, device]);
  const vms = data.devices.filter((d) => d.hostDeviceId === device.id);
  return (
    <section aria-label="Avisos y VMs">
      {fs.length > 0 && <><h3>Avisos de coherencia</h3><ul className="warn">{fs.map((x) => <li key={x.recordId}>{x.message}</li>)}</ul></>}
      {vms.length > 0 && <><h3>VMs alojadas</h3><ul>{vms.map((v) => <li key={v.id}>{v.name}</li>)}</ul></>}
    </section>
  );
}
