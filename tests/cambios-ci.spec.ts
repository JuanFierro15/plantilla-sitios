import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { archivosDelPr, decidir } from '../scripts/cambios-ci.mjs';

const REPO = path.resolve('test-results', 'cambios-ci');
const SCRIPT = path.resolve('scripts', 'cambios-ci.mjs');
const TODAS = ['mysql:8.0', 'mariadb:10.6'];
const UNA = ['mysql:8.0'];
// Un sitio sin formulario deja solo la última: README, "Quitar el formulario".
const PAQUETE = existsSync(path.resolve('src', 'components', 'formulario'))
  ? ['mysql', 'mariadb', 'sin-formulario']
  : ['sin-formulario'];

test.afterEach(() => rmSync(REPO, { recursive: true, force: true }));

function git(...argumentos: string[]): void {
  const { status, stderr } = spawnSync(
    'git',
    ['-c', 'user.name=Prueba', '-c', 'user.email=prueba@ejemplo.com', ...argumentos],
    { cwd: REPO, encoding: 'utf8' },
  );
  expect(status, `git ${argumentos.join(' ')}\n${stderr}`).toBe(0);
}

function escribir(archivo: string, contenido: string): void {
  mkdirSync(path.dirname(path.join(REPO, archivo)), { recursive: true });
  writeFileSync(path.join(REPO, archivo), contenido);
}

/** Un repositorio con la base y una rama `cambio`, como lo recibe el CI. */
function crearRepo(): void {
  rmSync(REPO, { recursive: true, force: true });
  mkdirSync(REPO, { recursive: true });
  git('init', '--quiet', '--initial-branch=base');
  escribir('README.md', 'uno');
  escribir('servidor/privado/migrar.php', 'contenido que se reconoce al moverlo\n'.repeat(5));
  git('add', '-A');
  git('commit', '--quiet', '-m', 'base');
  git('switch', '--quiet', '-c', 'cambio');
}

function confirmar(): void {
  git('add', '-A');
  git('commit', '--quiet', '-m', 'cambio');
}

/** La fusión que GitHub prueba: HEAD^1 es la base y HEAD^2 el PR. */
function fusionar(): void {
  git('switch', '--quiet', '-c', 'fusion', 'base');
  git('merge', '--quiet', '--no-ff', '--no-edit', 'cambio');
}

function salidas(evento: string): { bases: string[]; paquete: string[] } {
  const salida = path.join(REPO, 'salida.txt');
  const resultado = spawnSync(process.execPath, [SCRIPT], {
    cwd: REPO,
    env: { ...process.env, GITHUB_EVENT_NAME: evento, GITHUB_OUTPUT: salida },
    encoding: 'utf8',
  });
  expect(resultado.status, resultado.stderr).toBe(0);
  const lineas = /^bases=(.*)\npaquete=(.*)\n$/.exec(readFileSync(salida, 'utf8'));
  return {
    bases: JSON.parse(lineas?.[1] ?? 'null') as string[],
    paquete: JSON.parse(lineas?.[2] ?? 'null') as string[],
  };
}

function bases(evento: string): string[] {
  return salidas(evento).bases;
}

test('CI1. La segunda base de datos corre solo si cambia algo que la afecta', () => {
  for (const archivo of [
    'servidor/migraciones/003_nueva.sql',
    'servidor/docker/compose.yaml',
    'tests/servidor/TitularTest.php',
    'scripts/probar-servidor.mjs',
    'scripts/cambios-ci.mjs',
    '.github/workflows/ci.yml',
    '.gitattributes',
    'docs/operacion.md',
  ]) {
    expect(decidir(['README.md', archivo]).bases, archivo).toEqual(TODAS);
  }
  for (const archivo of [
    'src/pages/index.astro',
    'docs/servidor/nota.md',
    'servidor.md',
    'scripts/probar-servidor.mjs.txt',
  ]) {
    expect(decidir([archivo]).bases, archivo).toEqual(UNA);
  }
});

test('CI2. Si no se sabe qué cambió, corre todo', () => {
  expect(decidir(null).bases).toEqual(TODAS);
  expect(decidir([]).bases).toEqual(TODAS);
});

test('CI3. En un PR cuenta todo lo que cambia el PR, no solo su último commit', () => {
  crearRepo();
  escribir('servidor/privado/migrar.php', 'otro');
  confirmar();
  escribir('README.md', 'dos');
  confirmar();
  fusionar();
  expect(bases('pull_request')).toEqual(TODAS);
});

test('CI4. Lo que cambió la base mientras tanto no cuenta como cambio del PR', () => {
  crearRepo();
  escribir('README.md', 'dos');
  confirmar();
  git('switch', '--quiet', 'base');
  escribir('servidor/privado/migrar.php', 'otro');
  confirmar();
  fusionar();
  expect(bases('pull_request')).toEqual(UNA);
});

test('CI5. Sacar un archivo de servidor/ cuenta como cambio del servidor', () => {
  crearRepo();
  renameSync(path.join(REPO, 'servidor/privado/migrar.php'), path.join(REPO, 'migrar.php'));
  confirmar();
  fusionar();
  expect(bases('pull_request')).toEqual(TODAS);
});

test('CI6. En main, y si HEAD no es la fusión de un PR, corre todo', () => {
  crearRepo();
  escribir('README.md', 'dos');
  confirmar();
  expect(bases('pull_request')).toEqual(TODAS);
  fusionar();
  rmSync(path.join(REPO, 'salida.txt'));
  expect(bases('push')).toEqual(TODAS);
});

test('CI6b. Si git falla al comparar, corre todo', () => {
  crearRepo();
  escribir('README.md', 'dos');
  confirmar();
  fusionar();
  // HEAD^2 sigue existiendo, pero el árbol de la base ya no se puede leer.
  const arbol = spawnSync('git', ['rev-parse', 'HEAD^1^{tree}'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  expect(arbol).toMatch(/^[0-9a-f]{40}$/);
  expect(bases('pull_request')).toEqual(UNA);
  rmSync(path.join(REPO, 'salida.txt'));
  rmSync(path.join(REPO, '.git', 'objects', arbol.slice(0, 2), arbol.slice(2)), { force: true });
  expect(archivosDelPr('pull_request', REPO)).toBeNull();
  expect(bases('pull_request')).toEqual(TODAS);
});

test('CI7. Si falla el trabajo que decide, el del servidor y el del paquete corren igual y completos', () => {
  const ruta = path.join('.github', 'workflows', 'ci.yml');
  expect(existsSync(ruta)).toBe(true);
  const flujo = readFileSync(ruta, 'utf8').replaceAll('\r\n', '\n');
  const trabajo = (nombre: string): string =>
    new RegExp(`\\n {2}${nombre}:\\n([\\s\\S]*?)(?=\\n {2}\\S|$)`).exec(flujo)?.[1] ?? '';
  const servidor = trabajo('servidor');
  expect(servidor).toContain('needs: cambios');
  expect(servidor).toContain('if: ${{ !cancelled() }}');
  expect(servidor).toContain(
    `base: \${{ fromJSON(needs.cambios.outputs.bases || '${JSON.stringify(TODAS)}') }}`,
  );
  const paquete = trabajo('paquete');
  expect(paquete).toContain('needs: cambios\n');
  expect(paquete).toContain(
    "if: ${{ !cancelled() && needs.cambios.outputs.paquete != '[]' }}\n",
  );
  expect(paquete).toContain(
    `variante: \${{ fromJSON(needs.cambios.outputs.paquete || '${JSON.stringify(PAQUETE)}') }}\n`,
  );
  expect(paquete).toContain('npm run test:paquete -- ${{ matrix.variante }}\n');
  expect(trabajo('cambios')).toContain('paquete: ${{ steps.decidir.outputs.paquete }}\n');
});

test('CI8. El paquete corre completo salvo que todo lo cambiado sean documentos u otras pruebas', () => {
  for (const archivo of [
    '.gitattributes',
    '.github/dependabot.yml',
    '.github/workflows/otro.yml',
    'astro.config.mjs',
    'docs/publicar.md',
    'package.json',
    'package-lock.json',
    'playwright.cuenta.config.ts',
    'playwright.paquete.config.ts',
    'public/robots.txt',
    'scripts/vigentes.mjs',
    'servidor/privado/migrar.php',
    'src/components/base/Pie.astro',
    'src/components/formulario/Formulario.astro',
    'src/components/legal/PaginaLegal.astro',
    'src/content.config.ts',
    'src/content/legal/terminos/v1.md',
    'src/layouts/Base.astro',
    'src/lib/negocio.ts',
    'src/pages/index.astro',
    'src/styles/global.css',
    'tests/ayudas/sitio-temporal.ts',
    'tests/cuenta/cuenta.e2e.ts',
    'tests/paquete/ayudas.ts',
    'tsconfig.json',
    // Los que nadie ha previsto.
    'archivo-nuevo.txt',
    'carpeta-nueva/x.ts',
    'tests/carpeta-nueva/x.spec.ts',
    // Parecidos a los que no lo afectan.
    'public/README.md',
    'README.md.ts',
    'src/docs/publicar.md',
    'src/pruebas/x.astro',
    'src/tests/seo.spec.ts',
    'tests/ayudas.ts',
    'playwright.config.ts.txt',
  ]) {
    expect(decidir([archivo]).paquete, archivo).toEqual(PAQUETE);
    // De segundo y de último: uno solo basta.
    expect(decidir(['README.md', archivo]).paquete, archivo).toEqual(PAQUETE);
    expect(decidir([archivo, 'README.md']).paquete, archivo).toEqual(PAQUETE);
  }
  const ajenos = [
    'README.md',
    'servidor/README.md',
    'docs/operacion.md',
    'docs/imagenes/panel.png',
    'playwright.config.ts',
    'playwright.formulario.config.ts',
    'pruebas/prueba-seo.astro',
    'tests/fixtures/legal/terminos/v1.md',
    'tests/formulario/formulario.e2e.ts',
    'tests/seo.spec.ts',
    'tests/servidor/TitularTest.php',
  ];
  for (const archivo of ajenos) expect(decidir([archivo]).paquete, archivo).toEqual([]);
  expect(decidir(ajenos).paquete).toEqual([]);
});

test('CI9. Si no se sabe qué cambió, el paquete corre completo', () => {
  expect(decidir(null).paquete).toEqual(PAQUETE);
  expect(decidir([]).paquete).toEqual(PAQUETE);
});

test('CI10. El script entrega la lista del paquete: vacía en un PR ajeno y completa en main', () => {
  crearRepo();
  escribir('README.md', 'dos');
  confirmar();
  fusionar();
  expect(salidas('pull_request')).toEqual({ bases: UNA, paquete: [] });
  rmSync(path.join(REPO, 'salida.txt'));
  expect(salidas('push')).toEqual({ bases: TODAS, paquete: PAQUETE });
});

test('CI11. El de varios sitios en una cuenta corre con el del paquete, y solo en la plantilla', () => {
  const flujo = readFileSync(path.join('.github', 'workflows', 'ci.yml'), 'utf8').replaceAll(
    '\r\n',
    '\n',
  );
  const trabajo = /\n {2}cuenta:\n([\s\S]*?)(?=\n {2}\S|$)/.exec(flujo)?.[1] ?? '';
  expect(trabajo).toContain('    needs: cambios\n');
  // Si `cambios` falla no hay lista, que es distinta de '[]': corre. La
  // condición va en el trabajo y no en el flujo: así queda omitido y no pendiente.
  expect(trabajo).toContain(
    "    if: ${{ !cancelled() && github.repository == 'JuanFierro15/plantilla-sitios' && needs.cambios.outputs.paquete != '[]' }}\n",
  );
  expect(trabajo).toContain('      - run: npm run test:cuenta\n');
  expect(flujo).not.toMatch(/^\s+paths(?:-ignore)?:/m);
});
