import { repo } from '../../app/services';
import { useLoad } from '../useLive';

export function Inicio() {
  const { data, error } = useLoad(() => repo.counts());
  if (error) return <div className="card error" role="alert">{error}</div>;
  const c = data;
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
      {c && c['installations'] === 0 && <div className="card"><p>Aún no hay datos. Cree su primera instalación en «Instalaciones» o restaure una copia en «Administración».</p></div>}
      <div className="card"><p className="muted">Los datos viven solo en este navegador. Descargue copias de seguridad desde Administración con regularidad.</p></div>
    </section>
  );
}
