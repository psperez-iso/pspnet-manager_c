import type { ReactNode } from 'react';

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label>{label}{children}</label>;
}

export interface DecisionOption { label: string; onClick: () => void; kind?: 'danger' | 'primary' }
/** Diálogo de decisión explícita: siempre incluye «Cancelar». */
export function Decision({ title, text, options, onCancel }: { title: string; text: ReactNode; options: DecisionOption[]; onCancel: () => void }) {
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
      <div className="card">
        <h2>{title}</h2>
        <div>{text}</div>
        <div className="row">
          <button onClick={onCancel}>Cancelar</button>
          {options.map((o) => <button key={o.label} className={o.kind ?? ''} onClick={o.onClick}>{o.label}</button>)}
        </div>
      </div>
    </div>
  );
}

export const ROLE_LABEL: Record<string, string> = { local: 'Local', adicional: 'Adicional', nat_corporativa: 'NAT / corporativa', gestion: 'Gestión' };
export const COMMON_TYPES = ['Switch', 'Router', 'Firewall', 'Servidor', 'VM', 'PLC', 'RTU', 'Cámara', 'Convertidor', 'Inversor', 'Aerogenerador', 'Otro'];
