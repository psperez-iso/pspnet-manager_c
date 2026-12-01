export function Proximamente({ titulo, fase, texto }: { titulo: string; fase?: string; texto: string }) {
  return (
    <section>
      <h1>{titulo}</h1>
      <div className="card"><p>{texto}</p>{fase && <p className="muted">Prevista en la {fase}. Esta sección aún no tiene funciones.</p>}</div>
    </section>
  );
}
