import { useEffect, useState } from 'react';
import { HashRouter, NavLink, Route, Routes } from 'react-router-dom';
import { repo } from './services';
import { Inicio } from '../ui/pages/Inicio';
import { Instalaciones } from '../ui/pages/Instalaciones';
import { Inventario } from '../ui/pages/Inventario';
import { Proximamente } from '../ui/pages/Proximamente';
import { Administracion } from '../ui/pages/Administracion';
import type { AppSettings } from '../domain/types';

const NAV = [
  { to: '/', label: 'Inicio', end: true },
  { to: '/instalaciones', label: 'Instalaciones' },
  { to: '/inventario', label: 'Inventario' },
  { to: '/esquemas', label: 'Esquemas' },
  { to: '/importaciones', label: 'Importaciones' },
  { to: '/asistente', label: 'Asistente técnico' },
  { to: '/administracion', label: 'Administración' },
];

function applyTheme(theme: AppSettings['theme']) {
  const dark = theme === 'oscuro' || (theme === 'sistema' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset['theme'] = dark ? 'oscuro' : 'claro';
}

export function App() {
  const [theme, setTheme] = useState<AppSettings['theme']>('sistema');
  const [ready, setReady] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);

  useEffect(() => {
    repo.ensureSettings().then((s) => { setTheme(s.theme); setReady(true); })
      .catch((e: Error) => setFatal(`No se pudo abrir el almacenamiento local (IndexedDB): ${e.message}. Si usa una ventana privada, los datos no se conservarán.`));
  }, []);
  useEffect(() => applyTheme(theme), [theme]);

  const changeTheme = async (t: AppSettings['theme']) => { setTheme(t); await repo.updateSettings({ theme: t }); };

  if (fatal) return <main className="center"><div className="card error" role="alert">{fatal}</div></main>;
  if (!ready) return <main className="center"><p>Abriendo almacenamiento local…</p></main>;

  return (
    <HashRouter>
      <div className="shell">
        <aside className="sidebar" aria-label="Navegación principal">
          <div className="brand"><span className="logo" aria-hidden="true">◐</span> PSPnet Manager</div>
          <nav>{NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end ?? false}>{n.label}</NavLink>)}</nav>
          <label className="theme">Tema
            <select value={theme} onChange={(e) => void changeTheme(e.target.value as AppSettings['theme'])} aria-label="Tema">
              <option value="sistema">Sistema</option><option value="claro">Claro</option><option value="oscuro">Oscuro</option>
            </select>
          </label>
        </aside>
        <main className="content">
          <Routes>
            <Route path="/" element={<Inicio />} />
            <Route path="/instalaciones" element={<Instalaciones />} />
            <Route path="/inventario" element={<Inventario />} />
            <Route path="/esquemas" element={<Proximamente titulo="Esquemas" fase="Fase 4" texto="El editor visual de topologías llegará en la Fase 4." />} />
            <Route path="/importaciones" element={<Proximamente titulo="Importaciones" fase="Fase 3" texto="La importación de Excel y CSV llegará en la Fase 3." />} />
            <Route path="/asistente" element={<Proximamente titulo="Asistente técnico" fase="Fase 6" texto="El asistente local de consultas y diagnóstico llegará en la Fase 6." />} />
            <Route path="/administracion" element={<Administracion />} />
            <Route path="*" element={<Proximamente titulo="Página no encontrada" texto="Use el menú lateral." />} />
          </Routes>
        </main>
      </div>
    </HashRouter>
  );
}
