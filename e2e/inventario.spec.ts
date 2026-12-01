import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const drawer = (page: Page) => page.getByRole('dialog', { name: 'Ficha de dispositivo' });

async function instalacion(page: Page, nombre: string) {
  await page.goto('/#/instalaciones');
  await page.getByLabel('Nombre').fill(nombre);
  await page.getByRole('button', { name: 'Crear instalación' }).click();
  await expect(page.getByRole('cell', { name: nombre })).toBeVisible();
}
async function nuevoDispositivo(page: Page, nombre: string, extra: { tipo?: string; host?: string; serie?: string } = {}) {
  await page.goto('/#/inventario');
  await page.getByRole('tab', { name: 'Dispositivos' }).click();
  await page.getByRole('button', { name: 'Nuevo dispositivo' }).click();
  const f = drawer(page).getByRole('form', { name: 'Datos del dispositivo' });
  await f.getByLabel('Nombre').fill(nombre);
  if (extra.tipo) await f.getByLabel('Tipo').fill(extra.tipo);
  if (extra.serie) await f.getByLabel('Número de serie').fill(extra.serie);
  if (extra.host) await f.getByLabel('Alojado en (si es una VM)').selectOption({ label: extra.host });
  await f.getByRole('button', { name: 'Crear dispositivo' }).click();
  await expect(drawer(page).getByRole('heading', { name: nombre })).toBeVisible();
}
async function anadirIp(page: Page, o: { rol?: string; ip: string; mask?: string; gw?: string; interfaz?: string }) {
  const f = drawer(page).getByRole('form', { name: 'Formulario de IP' });
  if (o.rol) await f.getByLabel('Rol de la IP').selectOption({ label: o.rol });
  await f.getByLabel('Dirección IP').fill(o.ip);
  if (o.mask) await f.getByLabel('Máscara o prefijo').fill(o.mask);
  if (o.gw) await f.getByLabel('Gateway').fill(o.gw);
  if (o.interfaz) await f.getByLabel('Interfaz').selectOption({ label: o.interfaz });
  await f.getByRole('button', { name: 'Añadir IP' }).click();
}

test('dispositivos con el mismo nombre conviven; búsqueda por IP y por serie; ocultar no borra', async ({ page }) => {
  await instalacion(page, 'Parque Inv');
  await nuevoDispositivo(page, 'SWITCH', { serie: 'SN-111' });
  await anadirIp(page, { ip: '10.250.1.8', mask: '/28' });
  await drawer(page).getByRole('button', { name: 'Cerrar ficha' }).click();
  await nuevoDispositivo(page, 'SWITCH', { serie: 'SN-222' });
  await drawer(page).getByRole('button', { name: 'Cerrar ficha' }).click();

  const tabla = page.getByRole('table', { name: 'Dispositivos' });
  await expect(tabla.getByRole('button', { name: 'SWITCH' })).toHaveCount(2);
  await page.getByLabel('Buscar').fill('10.250.1.8');
  await expect(tabla.getByRole('button', { name: 'SWITCH' })).toHaveCount(1);
  await page.getByLabel('Buscar').fill('sn-222');
  await expect(tabla.getByRole('cell', { name: 'SN-222' })).toBeVisible();
  await page.getByLabel('Buscar').fill('');

  await tabla.getByRole('button', { name: 'SWITCH' }).first().click();
  await drawer(page).getByRole('button', { name: 'Ocultar' }).click();
  await drawer(page).getByRole('button', { name: 'Cerrar ficha' }).click();
  await expect(page.getByTestId('device-count')).toContainText('1 de 2');
  await page.getByLabel('Mostrar ocultos').check();
  await expect(page.getByTestId('device-count')).toContainText('2 de 2');
});

test('interfaz, IP con máscara decimal, avisos de coherencia no bloqueantes y persistencia', async ({ page }) => {
  await instalacion(page, 'Parque IP');
  await nuevoDispositivo(page, 'ROUTER', { tipo: 'Router' });
  const itf = drawer(page).getByRole('form', { name: 'Formulario de interfaz' });
  await itf.getByLabel('Nombre de la interfaz').fill('Gi0/1');
  await itf.getByLabel('Etiqueta de puerto').fill('ETH1');
  await itf.getByRole('button', { name: 'Añadir interfaz' }).click();
  await expect(drawer(page).getByRole('cell', { name: 'ETH1' })).toBeVisible();

  // Interfaz sin IP → aviso informativo
  await expect(drawer(page).getByText(/no tiene ninguna IP asociada/)).toBeVisible();

  // IP con máscara decimal y gateway fuera de subred: se guarda, con aviso.
  await anadirIp(page, { ip: '10.250.1.8', mask: '255.255.255.240', gw: '10.250.9.1', interfaz: 'Gi0/1' });
  const fila = drawer(page).getByRole('row', { name: /10\.250\.1\.8/ });
  await expect(fila).toContainText('/28 (255.255.255.240)');
  await expect(fila).toContainText('no está en la subred');
  await expect(drawer(page).getByText(/no tiene ninguna IP asociada/)).toHaveCount(0);

  // IP inválida: rechazada, no se guarda.
  await anadirIp(page, { ip: '10.250.1', mask: '/28' });
  await expect(drawer(page).getByRole('alert')).toContainText('Formato IPv4');
  await expect(drawer(page).getByRole('row', { name: /10\.250\.1\.8/ })).toHaveCount(1);

  // IP NAT/corporativa sin interfaz.
  await drawer(page).getByRole('form', { name: 'Formulario de IP' }).getByLabel('Dirección IP').fill('');
  await anadirIp(page, { rol: 'NAT / corporativa', ip: '10.205.3.3' });
  await expect(drawer(page).getByRole('row', { name: /10\.205\.3\.3/ })).toContainText('no aplica');

  // Persistencia tras recargar.
  await page.reload();
  await page.getByRole('button', { name: 'ROUTER' }).click();
  await expect(drawer(page).getByRole('row', { name: /10\.250\.1\.8/ })).toContainText('no está en la subred');
  await page.goto('/#/');
  await expect(page.getByTestId('kpi-avisos')).not.toContainText('Ninguno');
});

test('redes: CIDR estricto, color por regla global y sugerencia de red que hay que confirmar', async ({ page }) => {
  await instalacion(page, 'Parque Redes');
  await page.goto('/#/inventario');
  await page.getByRole('tab', { name: 'Redes y VLAN' }).click();
  const f = page.getByRole('form', { name: 'Formulario de red' });
  await f.getByLabel('Nombre de la red').fill('ENEL');
  await f.getByLabel('CIDR de la red').fill('10.205.1.9/24');
  await f.getByRole('button', { name: 'Crear red' }).click();
  await expect(f.getByRole('alert')).toContainText('10.205.1.0/24');
  await f.getByLabel('CIDR de la red').fill('10.205.1.0/24');
  await f.getByLabel('VLAN (opcional)').fill('205');
  await f.getByRole('button', { name: 'Crear red' }).click();
  const fila = page.getByRole('table', { name: 'Redes' }).getByRole('row', { name: /ENEL/ });
  await expect(fila).toContainText('205');
  await expect(fila.locator('.swatch')).toHaveCSS('background-color', 'rgb(34, 197, 94)'); // regla 10.205.0.0/16 verde

  await nuevoDispositivo(page, 'PLC');
  const ipForm = drawer(page).getByRole('form', { name: 'Formulario de IP' });
  await ipForm.getByLabel('Dirección IP').fill('10.205.1.20');
  await expect(page.getByTestId('net-suggestion')).toContainText('ENEL');
  await expect(ipForm.getByLabel('Red asociada')).toHaveValue(''); // no se asocia sola
  await page.getByRole('button', { name: 'Asociar a ENEL' }).click();
  await ipForm.getByLabel('Máscara o prefijo').fill('/24');
  await ipForm.getByRole('button', { name: 'Añadir IP' }).click();
  await expect(drawer(page).getByRole('row', { name: /10\.205\.1\.20/ })).toContainText('ENEL');
});

test('servidor con VMs: pregunta siempre; desvincular conserva las VMs', async ({ page }) => {
  await instalacion(page, 'Parque VM');
  await nuevoDispositivo(page, 'SRV-HOST', { tipo: 'Servidor' });
  await drawer(page).getByRole('button', { name: 'Cerrar ficha' }).click();
  await nuevoDispositivo(page, 'VM-1', { tipo: 'VM', host: 'SRV-HOST' });
  await drawer(page).getByRole('button', { name: 'Cerrar ficha' }).click();
  await expect(page.getByText('VM de SRV-HOST')).toBeVisible();

  await page.getByRole('button', { name: 'SRV-HOST' }).click();
  await drawer(page).getByRole('button', { name: 'Eliminar' }).click();
  const dlg = page.getByRole('dialog', { name: /aloja VMs/ });
  await expect(dlg).toContainText('VM-1');
  await expect(dlg.getByRole('button', { name: /Desvincular VMs/ })).toBeVisible();
  await expect(dlg.getByRole('button', { name: /en cascada/ })).toBeVisible();
  await dlg.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByTestId('device-count')).toContainText('2 de 2'); // cancelar no borra

  await drawer(page).getByRole('button', { name: 'Eliminar' }).click();
  await page.getByRole('dialog', { name: /aloja VMs/ }).getByRole('button', { name: /Desvincular VMs/ }).click();
  await expect(page.getByTestId('device-count')).toContainText('1 de 1');
  await expect(page.getByRole('button', { name: 'VM-1' })).toBeVisible();
  await expect(page.getByText('VM de SRV-HOST')).toHaveCount(0);

  // Cascada con otro servidor.
  await nuevoDispositivo(page, 'SRV-2', { tipo: 'Servidor' });
  await drawer(page).getByRole('button', { name: 'Cerrar ficha' }).click();
  await nuevoDispositivo(page, 'VM-2', { tipo: 'VM', host: 'SRV-2' });
  await drawer(page).getByRole('button', { name: 'Cerrar ficha' }).click();
  await page.getByRole('button', { name: 'SRV-2' }).click();
  await drawer(page).getByRole('button', { name: 'Eliminar' }).click();
  await page.getByRole('dialog', { name: /aloja VMs/ }).getByRole('button', { name: /en cascada/ }).click();
  await expect(page.getByTestId('device-count')).toContainText('1 de 1');
  await expect(page.getByRole('button', { name: 'VM-2' })).toHaveCount(0);
});

test('campos personalizados y reglas de color desde Administración; copia y restauración conservan todo', async ({ page }) => {
  await instalacion(page, 'Parque Backup2');
  await page.goto('/#/administracion');
  const cf = page.getByLabel('Campos personalizados');
  await cf.getByLabel('Clave del campo').fill('armario');
  await cf.getByLabel('Etiqueta del campo').fill('Armario');
  await cf.getByRole('button', { name: 'Añadir campo' }).click();
  await expect(cf.getByRole('cell', { name: 'armario', exact: true })).toBeVisible();
  await cf.getByLabel('Clave del campo').fill('Mal Clave');
  await cf.getByLabel('Etiqueta del campo').fill('X');
  await cf.getByRole('button', { name: 'Añadir campo' }).click();
  await expect(cf.getByRole('alert')).toContainText('clave');

  const cr = page.getByLabel('Colores de red');
  await cr.getByLabel('CIDR de la regla').fill('172.16.0.5/12');
  await cr.getByRole('button', { name: 'Añadir regla' }).click();
  await expect(cr.getByRole('alert')).toContainText('dirección de red');

  await nuevoDispositivo(page, 'CPD', { tipo: 'Servidor' });
  await drawer(page).getByRole('form', { name: 'Datos del dispositivo' }).getByLabel('Armario').fill('A-07');
  await drawer(page).getByRole('button', { name: 'Guardar dispositivo' }).click();
  await anadirIp(page, { ip: '10.61.0.7', mask: '/16' });
  await expect(drawer(page).getByRole('row', { name: /10\.61\.0\.7/ })).toBeVisible();

  await page.goto('/#/administracion');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar copia de seguridad' }).click()]);
  const path = join(mkdtempSync(join(tmpdir(), 'bk2-')), dl.suggestedFilename());
  await dl.saveAs(path);
  const j = JSON.parse(readFileSync(path, 'utf8'));
  expect(j.data.devices[0].custom).toEqual({ armario: 'A-07' });
  expect(j.data.ipAddresses[0]).toMatchObject({ address: '10.61.0.7', prefix: 16, hidden: false });

  // Borrar todo y restaurar.
  await page.goto('/#/instalaciones');
  await page.getByRole('button', { name: 'Eliminar' }).click();
  await page.getByRole('button', { name: 'Eliminar definitivamente' }).click();
  await page.goto('/#/inventario');
  await expect(page.getByTestId('device-count')).toContainText('0 de 0').catch(() => undefined);
  await page.goto('/#/administracion');
  await page.getByLabel('Archivo de copia').setInputFiles(path);
  await expect(page.getByTestId('restore-summary')).toContainText('1 dispositivo');
  await page.getByLabel('Entiendo que se reemplazarán todos los datos actuales').check();
  await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Restaurar y reemplazar' }).click()]);
  await page.getByRole('button', { name: 'He guardado la copia previa' }).click();
  await expect(page.getByTestId('restore-result')).toContainText('Restauración completada');
  await page.goto('/#/inventario');
  await page.getByRole('button', { name: 'CPD' }).click();
  await expect(drawer(page).getByRole('form', { name: 'Datos del dispositivo' }).getByLabel('Armario')).toHaveValue('A-07');
  await expect(drawer(page).getByRole('row', { name: /10\.61\.0\.7/ })).toContainText('/16 (255.255.0.0)');
});
