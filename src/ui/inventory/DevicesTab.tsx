import { useMemo, useState } from 'react';
import { analyze } from '../../domain/diagnostics';
import type { BackupData } from '../../domain/types';
import { DeviceDrawer } from './DeviceDrawer';
import { norm } from './common';

export function DevicesTab({ data, reload }: { data: BackupData; reload: () => void }) {
  const [q, setQ] = useState('');
  const [inst, setInst] = useState('');
  const [type, setType] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [onlyWarn, setOnlyWarn] = useState(false);
  const [open, setOpen] = useState<{ id: string | null } | null>(null);

  const findings = useMemo(() => analyze(data), [data]);
  const warnDevices = useMemo(() => new Set(findings.map((f) => f.deviceId)), [findings]);
  const types = useMemo(() => [...new Set(data.devices.map((d) => d.type))].sort(), [data.devices]);
  const rows = useMemo(() => {
    const nq = norm(q.trim());
    return data.devices.filter((d) => {
      if (!showHidden && d.hidden) return false;
      if (inst && d.installationId !== inst) return false;
      if (type && d.type !== type) return false;
      if (onlyWarn && !warnDevices.has(d.id)) return false;
      if (!nq) return true;
      const ips = data.ipAddresses.filter((i) => i.deviceId === d.id).map((i) => i.address);
      return norm([d.name, d.vendor, d.type, d.serial, d.location, ...ips].filter(Boolean).join(' ')).includes(nq);
    }).sort((a, b) => a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id));
  }, [data, q, inst, type, showHidden, onlyWarn, warnDevices]);

  const instName = (id: string) => data.installations.find((i) => i.id === id)?.name ?? '—';
  const newInst = inst || data.installations[0]?.id || '';

  if (data.installations.length === 0) return <div className="card"><p>Primero cree una instalación en «Instalaciones»: cada dispositivo pertenece a una.</p></div>;
  return (
    <div>
      <div className="card toolbar">
        <label>Buscar<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="nombre, IP, serie, proveedor…" /></label>
        <label>Instalación<select value={inst} onChange={(e) => setInst(e.target.value)}><option value="">Todas</option>{data.installations.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
        <label>Tipo<select value={type} onChange={(e) => setType(e.target.value)}><option value="">Todos</option>{types.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label><input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> Mostrar ocultos</label>
        <label><input type="checkbox" checked={onlyWarn} onChange={(e) => setOnlyWarn(e.target.checked)} /> Solo con avisos</label>
        <button className="primary" onClick={() => setOpen({ id: null })}>Nuevo dispositivo</button>
      </div>
      <p className="muted" data-testid="device-count">{rows.length} de {data.devices.length} dispositivo(s). {findings.length} aviso(s) de coherencia en total (no bloquean nada).</p>
      {rows.length === 0 ? <div className="card"><p>{data.devices.length === 0 ? 'No hay dispositivos todavía. Use «Nuevo dispositivo».' : 'Ningún dispositivo coincide con los filtros.'}</p></div> : (
        <table className="card" aria-label="Dispositivos">
          <thead><tr><th>Nombre</th><th>Tipo</th><th>Instalación</th><th>Proveedor</th><th>IP</th><th>Serie</th><th>Estado</th></tr></thead>
          <tbody>{rows.map((d) => {
            const ips = data.ipAddresses.filter((i) => i.deviceId === d.id).map((i) => i.address);
            const host = d.hostDeviceId ? data.devices.find((x) => x.id === d.hostDeviceId)?.name : undefined;
            return (
              <tr key={d.id} className={d.hidden ? 'dim' : ''}>
                <td><button className="link" onClick={() => setOpen({ id: d.id })}>{d.name}</button>{host && <span className="muted"> · VM de {host}</span>}</td>
                <td>{d.type}</td><td>{instName(d.installationId)}</td><td>{d.vendor ?? '—'}</td>
                <td>{ips.length === 0 ? '—' : ips.slice(0, 3).join(', ') + (ips.length > 3 ? ` +${ips.length - 3}` : '')}</td><td>{d.serial ?? '—'}</td>
                <td>{d.hidden ? 'Oculto' : 'Visible'}{warnDevices.has(d.id) ? ' · ⚠ avisos' : ''}</td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
      {open && <DeviceDrawer data={data} deviceId={open.id} installationId={newInst} onClose={() => setOpen(null)} onSelect={(id) => setOpen({ id })} reload={reload} />}
    </div>
  );
}
