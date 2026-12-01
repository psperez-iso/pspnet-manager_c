import type { TransactionalStore } from '../ports';
import { buildBackup, dataChecksum } from './format';
import type { BackupFile } from './format';
import { validateBackupText } from './validate';
import type { BackupProblem, ValidateOptions } from './validate';

export interface RestoreDeps {
  store: TransactionalStore;
  appVersion: string;
  /**
   * Entrega la copia previa al usuario (descarga de archivo). Debe resolver `true` SOLO si
   * la descarga se ha realizado. Es obligatoria: la copia interna no la sustituye.
   */
  deliverPreBackup: (file: BackupFile) => Promise<boolean>;
  /** Copia interna adicional (otra base IndexedDB). No sustituye a la descarga. */
  saveInternalSafetyCopy?: (file: BackupFile) => Promise<void>;
  validateOptions?: ValidateOptions;
}

export interface RestoreRequest {
  text: string;
  /** Confirmación explícita de la persona usuaria de que se reemplazarán TODOS los datos actuales. */
  confirmReplaceAll: boolean;
}

export type RestoreResult =
  | { ok: true; restoredCounts: Record<string, number> }
  | {
      ok: false;
      stage: 'validacion' | 'confirmacion' | 'copia_previa' | 'escritura' | 'verificacion';
      errors: BackupProblem[];
      /** true si se intentó y consiguió volver al estado anterior tras un fallo de escritura/verificación. */
      rolledBack?: boolean;
    };

const problem = (code: BackupProblem['code'], message: string): BackupProblem => ({ code, message });

export async function restoreReplaceAll(deps: RestoreDeps, req: RestoreRequest): Promise<RestoreResult> {
  // 1. Validar sin escribir nada.
  const v = await validateBackupText(req.text, deps.validateOptions);
  if (!v.ok) return { ok: false, stage: 'validacion', errors: v.errors };

  // 2. Confirmación explícita.
  if (req.confirmReplaceAll !== true) {
    return { ok: false, stage: 'confirmacion', errors: [problem('STRUCTURE_INVALID', 'Falta la confirmación explícita de reemplazo.')] };
  }

  // 3. Copia previa obligatoria: entregada al usuario; la interna es adicional.
  const previous = await deps.store.readAll();
  const preBackup = await buildBackup(previous, { appVersion: deps.appVersion });
  let delivered = false;
  try { delivered = await deps.deliverPreBackup(preBackup); } catch { delivered = false; }
  if (!delivered) {
    return { ok: false, stage: 'copia_previa', errors: [problem('STRUCTURE_INVALID', 'No se confirmó la descarga de la copia previa; no se ha modificado ningún dato.')] };
  }
  try { await deps.saveInternalSafetyCopy?.(preBackup); } catch { /* adicional: su fallo no bloquea, la descarga ya existe */ }

  // 4. Escritura transaccional.
  try {
    await deps.store.replaceAll(v.file.data);
  } catch (e) {
    return { ok: false, stage: 'escritura', rolledBack: true, errors: [problem('STRUCTURE_INVALID', `La escritura falló y se conservaron los datos anteriores: ${(e as Error).message}`)] };
  }

  // 5. Verificación posterior (releer y comparar con el checksum del backup).
  const after = await deps.store.readAll();
  if ((await dataChecksum(after)) !== v.file.manifest.checksum.value) {
    let rolledBack = false;
    try { await deps.store.replaceAll(previous); rolledBack = true; } catch { rolledBack = false; }
    return { ok: false, stage: 'verificacion', rolledBack, errors: [problem('CHECKSUM_MISMATCH', 'La verificación posterior a la restauración no coincide con la copia.')] };
  }
  return { ok: true, restoredCounts: { ...v.file.manifest.counts } };
}
