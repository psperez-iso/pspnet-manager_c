import { repo } from '../../app/services';
import { useLoad } from '../useLive';

export function Inventario() {
  const { data, error } = useLoad(async () => ({ devices: await repo.listDevices(), installations: await repo.listInstallations() }));
  if (error) return <div className="card error" role="alert">{error}</div>;
  const name = (id: string) => data?.installations.find((i) => i.id === id)?.name ?? '—';
  return (
    <section>
      <h1>Inventario</h1>
      {data && data.devices.length === 0 && <div className="card"><p>No hay dispositivos. El alta y edición de dispositivos llegará en la Fase 2; también se pueden recuperar con una copia de seguridad.</p></div>}
      {data && data.devices.length > 0 && (
        <table className="card">
          <thead><tr><th>Nombre</th><th>Tipo</th><th>Instalación</th><th>Serie</th><th>Estado</th></tr></thead>
          <tbody>{data.devices.map((d) => (
            <tr key={d.id}><td>{d.name}</td><td>{d.type}</td><td>{name(d.installationId)}</td><td>{d.serial ?? '—'}</td><td>{d.hidden ? 'Oculto' : 'Visible'}</td></tr>
          ))}</tbody>
        </table>
      )}
    </section>
  );
}
