import { inventory, repo } from '../../app/services';
import { analyze } from '../../domain/diagnostics';
import { Link } from 'react-router-dom';
import { useLoad } from '../useLive';

export function Inicio() {
  const { data, error } = useLoad(async () => ({ counts: await repo.counts(), warnings: analyze(await inventory.snapshot()).length }));
  if (error) return <div className="card error" role="alert">{error}</div>;
  const c = data?.counts;
  const kpis: [string, number | undefined][] = [
    ['Instalaciones', c?.['installations']], ['Dispositivos', c?.['devices']], ['Direcciones IP', c?.['ipAddresses']],
    ['Redes / VLAN', c?.['networks']], ['Enlaces', c?.['connections']],
  ];
  return (
    <section>
      <h1>Inicio</h1>
      <div className="kpis">
        {kpis.map(([k, v]) => <div className="card kpi" key={k}><span className="kpi-n" data-testid={`kpi-${k}`}>{v ?? '…'}</span><span>{k}</span></div>)}
      </div>
      {data && <div className="card"><p data-testid="kpi-avisos">Avisos de coherencia: <strong>{data.warnings}</strong>. {data.warnings > 0 ? <>Revíselos en <Link to="/inventario">Inventario</Link> (filtro «Solo con avisos»).</> : 'Ninguno.'} Son informativos y no bloquean nada.</p></div>}
      {c && c['installations'] === 0 && <div className="card"><p>Aún no hay datos. Cree su primera instalación en «Instalaciones» o restaure una copia en «Administración».</p></div>}
      <div className="card"><p className="muted">Los datos viven solo en este navegador. Descargue copias de seguridad desde Administración con regularidad.</p></div>
    </section>
  );
}
