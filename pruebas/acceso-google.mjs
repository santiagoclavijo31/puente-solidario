// Devuelve un token de acceso de Google para las pruebas que consultan el
// proyecto (simulador de reglas, limpieza de datos de prueba…).
//
// Reutiliza la sesión que ya guarda la herramienta oficial de Firebase en tu
// computador. Si está caducada, ejecuta un comando cualquiera de firebase-tools
// para que ella misma la renueve. Así este repositorio no guarda NINGUNA
// credencial: ni claves, ni secretos de cliente, ni tokens.
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const RUTA = os.homedir() + '/.config/configstore/firebase-tools.json';

function guardados() {
  try { return JSON.parse(fs.readFileSync(RUTA, 'utf8')).tokens || null; }
  catch { return null; }
}

export async function accesoGoogle() {
  let t = guardados();
  const vigente = t && t.access_token && t.expires_at > Date.now() + 60_000;

  if (!vigente) {
    if (!t || !t.refresh_token) {
      throw new Error('No hay sesión de Firebase en este computador. Ejecuta: npx firebase-tools login');
    }
    console.log('  (renovando la sesión de Firebase…)');
    // En Windows hay que pasar por cmd: Node ya no permite lanzar .cmd directamente.
    const [prog, args] = process.platform === 'win32'
      ? ['cmd.exe', ['/c', 'npx', '-y', 'firebase-tools@latest', 'projects:list']]
      : ['npx', ['-y', 'firebase-tools@latest', 'projects:list']];
    execFileSync(prog, args, { stdio: 'ignore', timeout: 300_000 });
    t = guardados();
  }

  if (!t || !t.access_token) throw new Error('No se pudo obtener el acceso. Ejecuta: npx firebase-tools login');
  return t.access_token;
}
