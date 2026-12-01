import { test, expect, chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const exe = process.env['PW_CHROMIUM_PATH'];
const launchArgs = exe ? ['--no-sandbox', '--disable-gpu'] : [];

async function crearInstalacion(page: Page, nombre: string) {
  await page.goto('/#/instalaciones');
  await page.getByLabel('Nombre').fill(nombre);
  await page.getByRole('button', { name: 'Crear instalación' }).click();
  await expect(page.getByRole('cell', { name: nombre })).toBeVisible();
}

test('navegación completa en español, sin errores de consola ni violaciones de CSP', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' || /content security policy/i.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto('/');
  for (const n of ['Inicio', 'Instalaciones', 'Inventario', 'Esquemas', 'Importaciones', 'Asistente técnico', 'Administración']) {
    await page.getByRole('navigation').getByRole('link', { name: n }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(n);
  }
  expect(problems).toEqual([]);
});

test('ninguna petición sale del origen de la aplicación (sin recursos externos)', async ({ page, baseURL }) => {
  const external: string[] = [];
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(baseURL!) && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });
  await page.goto('/');
  await crearInstalacion(page, 'Parque Sin Red');
  await page.goto('/#/administracion');
  await expect(page.getByTestId('storage-usage')).toBeVisible();
  expect(external).toEqual([]);
});

test('CSP presente en el HTML servido', async ({ request }) => {
  const html = await (await request.get('/')).text();
  expect(html).toContain('Content-Security-Policy');
  expect(html).toContain("connect-src &#39;none&#39;");
});

test('un registro creado persiste tras recargar y tras cerrar y reabrir el navegador', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pspnet-profile-'));
  const open = () => chromium.launchPersistentContext(dir, { ...(exe ? { executablePath: exe } : {}), args: launchArgs, baseURL: 'http://localhost:4173' });

  let ctx = await open();
  let page = await ctx.newPage();
  await crearInstalacion(page, 'Parque Persistente E2E');
  await page.reload();
  await expect(page.getByRole('cell', { name: 'Parque Persistente E2E' })).toBeVisible();
  await ctx.close(); // cierre del navegador

  ctx = await open();
  page = await ctx.newPage();
  await page.goto('/#/instalaciones');
  await expect(page.getByRole('cell', { name: 'Parque Persistente E2E' })).toBeVisible();
  await page.goto('/#/');
  await expect(page.getByTestId('kpi-Instalaciones')).toHaveText('1');
  await ctx.close();
});

test('los nombres repetidos de instalación conviven (ID interno, no el nombre)', async ({ page }) => {
  await crearInstalacion(page, 'Repetida');
  await page.getByLabel('Nombre').fill('Repetida');
  await page.getByRole('button', { name: 'Crear instalación' }).click();
  await expect(page.getByRole('cell', { name: 'Repetida' })).toHaveCount(2);
});

test('copia de seguridad: exportar, borrar, restaurar y recuperar; copia previa obligatoria', async ({ page }) => {
  await crearInstalacion(page, 'Parque Backup');
  await page.goto('/#/administracion');

  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar copia de seguridad' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^PSPnet_Backup_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}\.json$/);
  const path = join(mkdtempSync(join(tmpdir(), 'bk-')), dl.suggestedFilename());
  await dl.saveAs(path);
  const json = JSON.parse(readFileSync(path, 'utf8'));
  expect(json.format).toBe('pspnet-manager-backup');
  expect(json.manifest.counts.installations).toBe(1);
  await expect(page.getByTestId('backup-info')).toContainText('3 registro(s)');

  // Borrar la instalación (con confirmación de impacto).
  await page.goto('/#/instalaciones');
  await page.getByRole('button', { name: 'Eliminar' }).click();
  await expect(page.getByRole('dialog')).toContainText('Se eliminarán de forma permanente');
  await page.getByRole('button', { name: 'Eliminar definitivamente' }).click();
  await expect(page.getByText('No hay instalaciones todavía.')).toBeVisible();

  // Restaurar: sin confirmar la copia previa no se escribe nada.
  await page.goto('/#/administracion');
  await page.getByLabel('Archivo de copia').setInputFiles(path);
  await expect(page.getByTestId('restore-summary')).toContainText('1 instalación');
  const restoreBtn = page.getByRole('button', { name: 'Restaurar y reemplazar' });
  await expect(restoreBtn).toBeDisabled();
  await page.getByLabel('Entiendo que se reemplazarán todos los datos actuales').check();

  const [pre] = await Promise.all([page.waitForEvent('download'), restoreBtn.click()]);
  expect(pre.suggestedFilename()).toMatch(/^PREVIA_PSPnet_Backup_/);
  await page.getByRole('button', { name: 'Cancelar restauración' }).click();
  await expect(page.getByTestId('restore-result')).toContainText('copia_previa');
  await page.goto('/#/instalaciones');
  await expect(page.getByText('No hay instalaciones todavía.')).toBeVisible();

  // Restaurar confirmando la copia previa.
  await page.goto('/#/administracion');
  await page.getByLabel('Archivo de copia').setInputFiles(path);
  await page.getByLabel('Entiendo que se reemplazarán todos los datos actuales').check();
  await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Restaurar y reemplazar' }).click()]);
  await page.getByRole('button', { name: 'He guardado la copia previa' }).click();
  await expect(page.getByTestId('restore-result')).toContainText('Restauración completada');
  await page.goto('/#/instalaciones');
  await expect(page.getByRole('cell', { name: 'Parque Backup' })).toBeVisible();
});

test('un backup manipulado se rechaza sin tocar los datos', async ({ page }) => {
  await crearInstalacion(page, 'Parque Intacto');
  await page.goto('/#/administracion');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar copia de seguridad' }).click()]);
  const p = join(mkdtempSync(join(tmpdir(), 'bk-')), 'manipulado.json');
  await dl.saveAs(p);
  const j = JSON.parse(readFileSync(p, 'utf8'));
  j.data.installations[0].name = 'MANIPULADO';
  writeFileSync(p, JSON.stringify(j));

  await page.getByLabel('Archivo de copia').setInputFiles(p);
  await expect(page.getByTestId('restore-error')).toContainText('suma de comprobación');
  await expect(page.getByRole('button', { name: 'Restaurar y reemplazar' })).toHaveCount(0);

  const txt = join(mkdtempSync(join(tmpdir(), 'bk-')), 'no.txt');
  writeFileSync(txt, 'hola');
  await page.getByLabel('Archivo de copia').setInputFiles(txt);
  await expect(page.getByTestId('restore-error')).toContainText('.json');

  await page.goto('/#/instalaciones');
  await expect(page.getByRole('cell', { name: 'Parque Intacto' })).toBeVisible();
});

test('el tema claro/oscuro se aplica y persiste', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Tema').selectOption('oscuro');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'oscuro');
  // Esperar a que la escritura asíncrona en IndexedDB haya terminado antes de recargar.
  await page.waitForFunction(() => new Promise<boolean>((resolve) => {
    const open = indexedDB.open('pspnet-manager');
    open.onsuccess = () => {
      const get = open.result.transaction('settings').objectStore('settings').get('app');
      get.onsuccess = () => { resolve(get.result?.theme === 'oscuro'); open.result.close(); };
    };
  }));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'oscuro');
});
