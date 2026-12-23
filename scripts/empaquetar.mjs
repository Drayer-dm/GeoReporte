/**
 * Arma el .zip de entrega con la regla de empaquetado limpio del examen:
 *  - solo entran los archivos que git no ignora, así que quedan fuera node_modules/, .angular/,
 *    www/, dist/, .gradle/, android/app/build/ y demás compilados;
 *  - se añade .env (claves públicas de cliente), que no está en git, para que el proyecto
 *    se ejecute sin configurar nada.
 * No necesita programas externos aparte de git: funciona igual en Windows, macOS y Linux.
 *
 * Uso: npm run empaquetar                    → ../EX_PROYECTO_DURAN_DRAYER.zip
 *      npm run empaquetar -- OTRO_NOMBRE
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const FORBIDDEN = /^(node_modules|\.angular|www|dist|\.gradle|android\/\.gradle|android\/app\/build)\//;
const MAX_MB = 5;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const name = process.argv[2] ?? 'EX_PROYECTO_DURAN_DRAYER';
const target = resolve(root, '..', `${name}.zip`);

function fail(msg) {
  console.error(`\n[empaquetar] ${msg}\n`);
  process.exit(1);
}

const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);

/** Rutas del proyecto con sus permisos: gradlew debe seguir siendo ejecutable al descomprimir. */
function listFiles() {
  const files = new Map();
  for (const line of git('ls-files', '--stage', '-z')) {
    const [meta, path] = line.split('\t');
    files.set(path, meta.startsWith('100755') ? 0o100755 : 0o100644);
  }
  for (const path of git('ls-files', '--others', '--exclude-standard', '-z')) {
    files.set(path, 0o100644);
  }
  files.set('.env', 0o100644);
  // Un archivo borrado pero aún sin commit sigue en la lista de git: se omite.
  return [...files].filter(([path]) => statSync(resolve(root, path), { throwIfNoEntry: false })?.isFile());
}

/** Fecha y hora en el formato de 16 + 16 bits que usa ZIP. */
function dosDateTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

function buildZip(files, folder) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const [path, mode] of files) {
    const full = resolve(root, path);
    const data = readFileSync(full);
    const packed = deflateRawSync(data, { level: 9 });
    const entryName = Buffer.from(`${folder}/${path}`, 'utf8');
    const { time, date } = dosDateTime(statSync(full).mtime);

    // Campos comunes a la cabecera local y a la del directorio central.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // versión necesaria: 2.0
    common.writeUInt16LE(0x0800, 2); // nombres en UTF-8
    common.writeUInt16LE(8, 4); // deflate
    common.writeUInt16LE(time, 6);
    common.writeUInt16LE(date, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(entryName.length, 22);

    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), common, entryName, packed]);
    parts.push(local);

    const tail = Buffer.alloc(14);
    tail.writeUInt32LE((mode << 16) >>> 0, 6); // permisos Unix
    tail.writeUInt32LE(offset, 10);
    const madeByUnix = Buffer.from([20, 3]);
    directory.push(Buffer.concat([Buffer.from('PK\x01\x02', 'latin1'), madeByUnix, common, tail, entryName]));
    offset += local.length;
  }
  const central = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, central, end]);
}

// Comprueba que .env exista, esté completo y no lleve una clave secreta.
try {
  execFileSync(process.execPath, [resolve(root, 'scripts/generar-env.mjs')], { stdio: ['ignore', 'ignore', 'inherit'] });
} catch {
  fail('Corrige .env antes de empaquetar.');
}

const files = listFiles();
const bad = files.filter(([path]) => FORBIDDEN.test(path));
if (bad.length) {
  fail(`Hay archivos de carpetas prohibidas: ${bad.slice(0, 5).map(([path]) => path).join(', ')}`);
}

const zip = buildZip(files, basename(root));
const mb = zip.length / 1024 / 1024;
if (mb > MAX_MB) {
  fail(`El .zip pesaría ${mb.toFixed(1)} MB y el máximo recomendado es ${MAX_MB} MB.`);
}
writeFileSync(target, zip);
console.log(`Listo: ${target} (${mb.toFixed(2)} MB, ${files.length} archivos)`);
