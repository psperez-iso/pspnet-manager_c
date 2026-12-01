import { useState } from 'react';
import { inventory } from '../../app/services';
import { useLoad } from '../useLive';
import { DevicesTab } from '../inventory/DevicesTab';
import { NetworksTab } from '../inventory/NetworksTab';

export function Inventario() {
  const { data, error, reload } = useLoad(() => inventory.snapshot());
  const [tab, setTab] = useState<'dispositivos' | 'redes'>('dispositivos');
  if (error) return <div className="card error" role="alert">{error}</div>;
  return (
    <section>
      <h1>Inventario</h1>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'dispositivos'} onClick={() => setTab('dispositivos')}>Dispositivos</button>
        <button role="tab" aria-selected={tab === 'redes'} onClick={() => setTab('redes')}>Redes y VLAN</button>
      </div>
      {!data ? <p>Cargando…</p> : tab === 'dispositivos' ? <DevicesTab data={data} reload={reload} /> : <NetworksTab data={data} reload={reload} />}
    </section>
  );
}
