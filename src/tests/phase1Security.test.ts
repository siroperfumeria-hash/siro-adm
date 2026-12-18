import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import net from 'net';
import { spawn, spawnSync, type ChildProcess } from 'child_process';
import {
  setUsersDataDir,
  loadUsersFromDisk,
  hasAdminUser,
  validateStrongPassword,
  ensureOptionalEnvBootstrapAdmin,
  checkBruteForceLockout,
  recordFailedAttempt,
  resetFailedAttempts,
  clearAllBruteForceState
} from '../services/userService';
import { assertServerSecretConfigured, assertEncryptionKeyConfigured } from '../middleware/auth';
import { encryptField } from '../lib/crypto';
import { assertDatabaseConfigConfigured } from '../db/index';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

async function getFreePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServerHealth(baseUrl: string, timeoutMs = 15000): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return true;
    } catch {
      // retry until ready
    }
    await new Promise(r => setTimeout(r, 200));
  }
  return false;
}

function extractSetCookies(res: Response): string[] {
  const headersAny = res.headers as any;
  if (typeof headersAny.getSetCookie === 'function') {
    return headersAny.getSetCookie();
  }
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

function parseCookieMap(setCookieHeaders: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of setCookieHeaders) {
    const firstPart = raw.split(';')[0] || '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      out[firstPart.slice(0, eqIdx).trim()] = firstPart.slice(eqIdx + 1).trim();
    }
  }
  return out;
}

async function runTests() {
  console.log('===================================================================');
  console.log('  FASE 1 - PRUEBAS AUTOMATIZADAS DE SEGURIDAD CRÍTICA (SIGMA ERP)  ');
  console.log('===================================================================\n');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sigma-erp-phase1-'));
  setUsersDataDir(tmpDir);

  try {
    // -----------------------------------------------------------------------
    // CRITERIO (a): Producción sin SESSION_SECRET o ENCRYPTION_KEY falla cerrado
    // -----------------------------------------------------------------------
    console.log('--- 1. Criterio (a): Arranque fail-closed en producción ---');

    const savedEnv = {
      NODE_ENV: process.env.NODE_ENV,
      SESSION_SECRET: process.env.SESSION_SECRET,
      ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,
      SQL_HOST: process.env.SQL_HOST,
      SQL_DB_NAME: process.env.SQL_DB_NAME,
      SQL_USER: process.env.SQL_USER,
      SQL_PASSWORD: process.env.SQL_PASSWORD,
      DATABASE_URL: process.env.DATABASE_URL
    };

    try {
      process.env.NODE_ENV = 'production';
      delete process.env.SESSION_SECRET;
      delete process.env.ENCRYPTION_KEY;

      let threwMissingEnc = false;
      try {
        assertEncryptionKeyConfigured();
      } catch (e: any) {
        threwMissingEnc = /ENCRYPTION_KEY/i.test(String(e?.message || ''));
      }
      assert(threwMissingEnc, 'assertEncryptionKeyConfigured() lanza error claro sin ENCRYPTION_KEY en producción');

      let threwEncrypt = false;
      try {
        encryptField('dato-fiscal-sensible');
      } catch {
        threwEncrypt = true;
      }
      assert(threwEncrypt, 'encryptField() lanza error y NUNCA devuelve texto sin cifrar si falta ENCRYPTION_KEY en producción');

      process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
      let threwMissingSession = false;
      try {
        assertServerSecretConfigured();
      } catch (e: any) {
        threwMissingSession = /SESSION_SECRET/i.test(String(e?.message || ''));
      }
      assert(threwMissingSession, 'assertServerSecretConfigured() lanza error claro sin SESSION_SECRET en producción');

      process.env.SESSION_SECRET = 'short-secret-123';
      let threwShortSession = false;
      try {
        assertServerSecretConfigured();
      } catch (e: any) {
        threwShortSession = /32 caracteres/i.test(String(e?.message || ''));
      }
      assert(threwShortSession, 'assertServerSecretConfigured() rechaza SESSION_SECRET menor a 32 caracteres en producción');

      delete process.env.DATABASE_URL;
      delete process.env.SQL_HOST;
      delete process.env.SQL_DB_NAME;
      delete process.env.SQL_USER;
      delete process.env.SQL_PASSWORD;
      let threwMissingSql = false;
      try {
        assertDatabaseConfigConfigured();
      } catch (e: any) {
        threwMissingSql = /SQL_HOST|SQL_DB_NAME|SQL_USER|SQL_PASSWORD/i.test(String(e?.message || ''));
      }
      assert(threwMissingSql, 'assertDatabaseConfigConfigured() falla con mensaje claro si faltan variables SQL_* en producción');
    } finally {
      Object.entries(savedEnv).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }

    // Prueba real de arranque del servidor server.ts en NODE_ENV=production sin secretos
    const spawnNoSecrets = spawnSync(
      process.execPath,
      [path.join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'), 'server.ts'],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          SESSION_SECRET: '',
          ENCRYPTION_KEY: '',
          SIGMA_DATA_DIR: tmpDir,
          PORT: String(await getFreePort())
        },
        encoding: 'utf8',
        timeout: 15000
      }
    );
    assert(spawnNoSecrets.status !== 0, 'Proceso real server.ts en NODE_ENV=production sin secretos sale con código distinto de 0');
    assert(
      /ENCRYPTION_KEY|SESSION_SECRET/i.test(`${spawnNoSecrets.stderr || ''}\n${spawnNoSecrets.stdout || ''}`),
      'Proceso real server.ts emite mensaje claro indicando el secreto faltante'
    );

    // -----------------------------------------------------------------------
    // CRITERIO (b): Arranque sin usuarios y validación de contraseñas
    // -----------------------------------------------------------------------
    console.log('\n--- 2. Criterio (b): Arranque con 0 usuarios y política de contraseñas ---');
    delete process.env.ADMIN_INITIAL_PASSWORD;
    ensureOptionalEnvBootstrapAdmin();
    assert(loadUsersFromDisk().length === 0, 'Instalación nueva sin ADMIN_INITIAL_PASSWORD arranca con 0 usuarios');
    assert(hasAdminUser() === false, 'hasAdminUser() es false en instalación nueva');
    assert(validateStrongPassword('Admin12345!').valid === false, 'Política rechaza contraseña de 11 caracteres (< 12)');
    assert(validateStrongPassword('admin12345678').valid === false, 'Política rechaza contraseña presente en lista débil');
    assert(validateStrongPassword('aaaaaaaaaaaa').valid === false, 'Política rechaza contraseña con baja variedad de caracteres');
    assert(validateStrongPassword('K9#SigmaNica!2026').valid === true, 'Política acepta contraseña robusta >= 12 caracteres');

    // Prueba unitaria de fuerza bruta por usuario + IP
    clearAllBruteForceState();
    recordFailedAttempt('cajero@test.local', '10.0.0.10', 'login');
    recordFailedAttempt('cajero@test.local', '10.0.0.10', 'login');
    const thirdFail = recordFailedAttempt('cajero@test.local', '10.0.0.10', 'login');
    assert(thirdFail.locked === true && thirdFail.remainingSeconds >= 10, 'Fuerza bruta usuario+IP activa espera creciente al 3er intento');
    const pinScopeStatus = checkBruteForceLockout('cajero@test.local', '10.0.0.10', 'pin');
    assert(pinScopeStatus.locked === false, 'El límite de PIN es independiente del límite de login');
    resetFailedAttempts('cajero@test.local', '10.0.0.10', 'login');

    // -----------------------------------------------------------------------
    // PRUEBAS EN VIVO CONTRA SERVIDOR REAL (Criterios b, d, e, CSRF, Cabeceras, CORS)
    // -----------------------------------------------------------------------
    console.log('\n--- 3. Integración HTTP real: Setup con SETUP_TOKEN, Login solo contraseña, Cookie HttpOnly, CSRF, PIN, Cabeceras y CORS ---');

    const liveTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sigma-erp-live-'));
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const testSessionSecret = crypto.randomBytes(32).toString('hex');
    const testEncryptionKey = crypto.randomBytes(32).toString('hex');
    const testSetupToken = crypto.randomBytes(24).toString('hex');
    const allowedCorsOrigin = 'https://erp-autorizado.ejemplo.com';

    let serverChild: ChildProcess | null = null;
    try {
      serverChild = spawn(
        process.execPath,
        [path.join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'), 'server.ts'],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            NODE_ENV: 'production',
            FORCE_HTTPS: 'false',
            PORT: String(port),
            SIGMA_DATA_DIR: liveTmpDir,
            SESSION_SECRET: testSessionSecret,
            ENCRYPTION_KEY: testEncryptionKey,
            SETUP_TOKEN: testSetupToken,
            ALLOWED_ORIGINS: allowedCorsOrigin,
            ADMIN_INITIAL_PASSWORD: ''
          },
          stdio: ['ignore', 'pipe', 'pipe']
        }
      );

      let serverLogs = '';
      serverChild.stdout?.on('data', chunk => { serverLogs += String(chunk); });
      serverChild.stderr?.on('data', chunk => { serverLogs += String(chunk); });

      const healthy = await waitForServerHealth(baseUrl);
      assert(healthy, 'Servidor en modo producción con secretos válidos arranca correctamente');

      // Verificar cabeceras defensivas + CSP sin 'unsafe-inline' en script-src + X-Frame-Options
      const healthRes = await fetch(`${baseUrl}/api/health`);
      const csp = healthRes.headers.get('content-security-policy') || '';
      const scriptSrcPart = csp.split(';').map(s => s.trim()).find(s => s.startsWith('script-src')) || '';
      assert(scriptSrcPart.includes("'self'") && !scriptSrcPart.includes("'unsafe-inline'"), `CSP script-src no contiene 'unsafe-inline' (${scriptSrcPart})`);
      assert(healthRes.headers.get('x-frame-options') === 'DENY', 'Cabecera X-Frame-Options: DENY presente en producción');
      assert(healthRes.headers.get('x-content-type-options') === 'nosniff', 'Cabecera X-Content-Type-Options: nosniff presente');

      // Verificar CORS explícito
      const badCorsRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://sitio-malicioso.ejemplo.net' }
      });
      assert(badCorsRes.status === 403, 'CORS rechaza origen no autorizado con HTTP 403');

      const okCorsRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: allowedCorsOrigin }
      });
      assert(
        okCorsRes.status === 200 && okCorsRes.headers.get('access-control-allow-origin') === allowedCorsOrigin,
        'CORS permite únicamente orígenes explícitos en ALLOWED_ORIGINS'
      );

      // Criterio (b): setup-status debe indicar needsSetup: true
      const statusBeforeRes = await fetch(`${baseUrl}/api/auth/setup-status`);
      const statusBefore = await statusBeforeRes.json();
      assert(statusBefore?.needsSetup === true, 'GET /api/auth/setup-status indica needsSetup: true cuando hay 0 usuarios');

      // setup-initial-admin sin X-Setup-Token rechazado (403)
      const setupNoTokenRes = await fetch(`${baseUrl}/api/auth/setup-initial-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'superadmin',
          name: 'Admin Inicial',
          email: 'admin.prueba@ejemplo.com',
          password: 'ClaveSegura#2026!Nica',
          pin: '4829'
        })
      });
      assert(setupNoTokenRes.status === 403, 'POST /api/auth/setup-initial-admin sin X-Setup-Token es rechazado (403)');

      // setup-initial-admin con token incorrecto rechazado (403)
      const setupWrongTokenRes = await fetch(`${baseUrl}/api/auth/setup-initial-admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Setup-Token': 'token-incorrecto-de-prueba-123456'
        },
        body: JSON.stringify({
          username: 'superadmin',
          name: 'Admin Inicial',
          email: 'admin.prueba@ejemplo.com',
          password: 'ClaveSegura#2026!Nica',
          pin: '4829'
        })
      });
      assert(setupWrongTokenRes.status === 403, 'POST /api/auth/setup-initial-admin con X-Setup-Token inválido es rechazado (403)');

      // Los 2 intentos inválidos previos acumulan strikes anti-bot (cooldown real de 3s por IP);
      // esperar el cooldown natural sin debilitar botProtectionMiddleware.
      await new Promise(r => setTimeout(r, 3200));

      // setup-initial-admin con contraseña corta (< 12) rechazado (400)
      const setupWeakPassRes = await fetch(`${baseUrl}/api/auth/setup-initial-admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Setup-Token': testSetupToken
        },
        body: JSON.stringify({
          username: 'superadmin',
          name: 'Admin Inicial',
          email: 'admin.prueba@ejemplo.com',
          password: 'Corta123!',
          pin: '4829'
        })
      });
      assert(setupWeakPassRes.status === 400, 'POST /api/auth/setup-initial-admin con contraseña < 12 caracteres es rechazado (400)');

      // setup-initial-admin válido con SETUP_TOKEN + contraseña >= 12 caracteres -> 201
      const adminPassword = 'ClaveSegura#2026!Nica';
      const setupOkRes = await fetch(`${baseUrl}/api/auth/setup-initial-admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Setup-Token': testSetupToken
        },
        body: JSON.stringify({
          username: 'superadmin',
          name: 'Admin Inicial',
          email: 'admin.prueba@ejemplo.com',
          password: adminPassword,
          pin: '4829'
        })
      });
      assert(setupOkRes.status === 201, 'POST /api/auth/setup-initial-admin con X-Setup-Token válido crea el administrador (201)');

      // Confirmar que NO creó ningún archivo .flag
      const flagFiles = fs.readdirSync(liveTmpDir).filter(f => f.endsWith('.flag'));
      assert(flagFiles.length === 0, 'Setup inicial no crea ni depende de archivos .flag');

      // Confirmar que registró intentos en logsAuditoria y nunca registró la contraseña ni el token
      const auditPath = path.join(liveTmpDir, 'logsAuditoria.json');
      const auditRaw = fs.existsSync(auditPath) ? fs.readFileSync(auditPath, 'utf8') : '';
      assert(
        auditRaw.includes('SETUP_INITIAL_ADMIN_DENIED') && auditRaw.includes('SETUP_INITIAL_ADMIN_SUCCESS'),
        'Intentos fallidos y exitoso de setup-initial-admin quedan registrados en logsAuditoria'
      );
      assert(
        !auditRaw.includes(adminPassword) && !auditRaw.includes(testSetupToken) && !serverLogs.includes(adminPassword),
        'Ni los logs del servidor ni la auditoría contienen contraseñas o SETUP_TOKEN en texto plano'
      );

      // Segundo intento de setup-initial-admin rechazado porque ya existe un ADMINISTRADOR
      const setupSecondRes = await fetch(`${baseUrl}/api/auth/setup-initial-admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Setup-Token': testSetupToken
        },
        body: JSON.stringify({
          username: 'otroadmin',
          name: 'Otro Admin',
          email: 'otro@ejemplo.com',
          password: 'OtraClaveSegura#2026!'
        })
      });
      assert(setupSecondRes.status === 403, 'Segundo llamado a /api/auth/setup-initial-admin es bloqueado (403) al existir ADMINISTRADOR');

      // Criterio (e): PIN solo NO permite iniciar sesión
      const pinLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'superadmin',
          pin: '4829'
        })
      });
      assert(pinLoginRes.status === 400, 'POST /api/auth/login con PIN es rechazado (400): PIN no sirve para iniciar sesión');

      // /api/auth/verify-pin sin sesión autenticada es rechazado (401)
      const unauthPinRes = await fetch(`${baseUrl}/api/auth/verify-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: '4829' })
      });
      assert(unauthPinRes.status === 401, 'POST /api/auth/verify-pin sin sesión activa es rechazado (401)');

      // Login válido con contraseña emite cookies HttpOnly + SameSite=Strict + CSRF, y NO devuelve token en JSON
      const loginOkRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'superadmin',
          password: adminPassword
        })
      });
      const loginBody = await loginOkRes.json();
      const setCookies = extractSetCookies(loginOkRes);
      const cookieMap = parseCookieMap(setCookies);
      const sessionSetCookie = setCookies.find(c => c.startsWith('sigma_erp_session=')) || '';
      const csrfSetCookie = setCookies.find(c => c.startsWith('sigma_erp_csrf=')) || '';

      assert(loginOkRes.status === 200 && loginBody?.success === true, 'Login con usuario y contraseña válidos responde 200');
      assert(!('token' in loginBody), 'POST /api/auth/login NO expone el JWT en el cuerpo JSON (solo cookie HttpOnly)');
      assert(
        /HttpOnly/i.test(sessionSetCookie) && /SameSite=Strict/i.test(sessionSetCookie),
        'Cookie sigma_erp_session tiene atributos HttpOnly y SameSite=Strict'
      );
      assert(
        Boolean(cookieMap.sigma_erp_csrf) && /SameSite=Strict/i.test(csrfSetCookie),
        'Cookie CSRF sigma_erp_csrf emitida con SameSite=Strict'
      );

      const cookieHeader = `sigma_erp_session=${cookieMap.sigma_erp_session}; sigma_erp_csrf=${cookieMap.sigma_erp_csrf}`;

      // GET /api/auth/me con cookie HttpOnly funciona sin header Authorization
      const meRes = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: cookieHeader }
      });
      assert(meRes.status === 200, 'GET /api/auth/me autentica correctamente solo con cookie HttpOnly');

      // Mutación con cookie PERO sin X-CSRF-Token debe bloquearse con 403
      const csrfBlockedRes = await fetch(`${baseUrl}/api/auth/verify-pin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader
        },
        body: JSON.stringify({ pin: '4829' })
      });
      assert(csrfBlockedRes.status === 403, 'POST /api/auth/verify-pin con cookie de sesión pero sin X-CSRF-Token es bloqueado (403 CSRF)');

      // Mutación con cookie + X-CSRF-Token válido funciona (desbloqueo por PIN de sesión ya autenticada)
      const pinOkRes = await fetch(`${baseUrl}/api/auth/verify-pin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          'X-CSRF-Token': cookieMap.sigma_erp_csrf
        },
        body: JSON.stringify({ pin: '4829' })
      });
      const pinOkBody = await pinOkRes.json();
      assert(pinOkRes.status === 200 && pinOkBody?.valid === true, 'POST /api/auth/verify-pin con sesión activa + X-CSRF-Token desbloquea correctamente');

      // -----------------------------------------------------------------------
      // Integridad de creación de usuarios, aislamiento de credenciales, PIN fijo de 4 dígitos y RBAC
      // -----------------------------------------------------------------------
      const adminAuthHeaders = {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': cookieMap.sigma_erp_csrf
      };

      // 1) Rechazar PIN débil o distinto de 4 dígitos al crear usuario
      const weakPinUserRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: adminAuthHeaders,
        body: JSON.stringify({
          username: 'cajero_pin_malo',
          name: 'Cajero PIN Débil',
          email: 'cajero.pinmalo@ejemplo.com',
          role: 'Vendedor / Cajero',
          status: 'Activo',
          password: 'CajeroClave#2026!Ok',
          pin: '1234'
        })
      });
      assert(weakPinUserRes.status === 400, 'POST /api/users rechaza PIN predecible 1234 (400)');

      const fiveDigitPinRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: adminAuthHeaders,
        body: JSON.stringify({
          username: 'cajero_pin_5',
          name: 'Cajero PIN 5',
          email: 'cajero.pin5@ejemplo.com',
          role: 'Vendedor / Cajero',
          status: 'Activo',
          password: 'CajeroClave#2026!Ok',
          pin: '48291'
        })
      });
      assert(fiveDigitPinRes.status === 400, 'POST /api/users rechaza PIN de 5 dígitos (solo se permite 4 dígitos fijos)');

      // 2) Crear nuevo usuario con su propia contraseña y PIN fijo de 4 dígitos
      const cajeroPassword = 'CajeroSeguro#2026!Nica';
      const cajeroPin = '5937';
      const createCajeroRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: adminAuthHeaders,
        body: JSON.stringify({
          username: 'cajero1',
          name: 'Cajero Turno Mañana',
          email: 'cajero1@ejemplo.com',
          role: 'Vendedor / Cajero',
          status: 'Activo',
          password: cajeroPassword,
          pin: cajeroPin
        })
      });
      const cajeroCreated = await createCajeroRes.json();
      assert(
        createCajeroRes.status === 201 && cajeroCreated?.username === 'cajero1' && cajeroCreated?.hasPin === true,
        'POST /api/users crea nuevo usuario independiente con su propio PIN fijo de 4 dígitos (201)'
      );

      // 3) Intentar crear otro usuario con el mismo username o email de admin -> 409 y NO sobreescribe admin
      const dupAdminRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: adminAuthHeaders,
        body: JSON.stringify({
          username: 'superadmin',
          name: 'Intento Sobreescritura',
          email: 'otro.intento@ejemplo.com',
          role: 'Vendedor / Cajero',
          status: 'Activo',
          password: 'IntentoInvalido#2026!X',
          pin: '7391'
        })
      });
      assert(dupAdminRes.status === 409, 'POST /api/users con username duplicado del admin responde 409 sin tocar la cuenta admin');

      // 4) Verificar que admin SIGUE iniciando sesión con SU contraseña original y NO con la del cajero
      const adminReloginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'superadmin', password: adminPassword })
      });
      assert(adminReloginRes.status === 200, 'Admin conserva intacta su contraseña original después de crear nuevos usuarios');

      const adminWrongWithCajeroPassRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'superadmin', password: cajeroPassword })
      });
      assert(adminWrongWithCajeroPassRes.status === 401, 'Admin NUNCA acepta la contraseña del nuevo usuario creado');

      // 5) Verificar que el nuevo cajero inicia sesión con SU contraseña y desbloquea con SU PIN fijo
      const cajeroLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'cajero1', password: cajeroPassword })
      });
      const cajeroCookies = parseCookieMap(extractSetCookies(cajeroLoginRes));
      const cajeroCookieHeader = `sigma_erp_session=${cajeroCookies.sigma_erp_session}; sigma_erp_csrf=${cajeroCookies.sigma_erp_csrf}`;
      assert(cajeroLoginRes.status === 200, 'Nuevo usuario cajero1 inicia sesión correctamente con su contraseña');

      const cajeroPinOkRes = await fetch(`${baseUrl}/api/auth/verify-pin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cajeroCookieHeader,
          'X-CSRF-Token': cajeroCookies.sigma_erp_csrf
        },
        body: JSON.stringify({ pin: cajeroPin })
      });
      assert(cajeroPinOkRes.status === 200, 'Nuevo usuario cajero1 desbloquea correctamente con su PIN fijo de 4 dígitos');

      // 6) Editar nombre de cajero1 SIN enviar password ni pin -> preserva ambos permanentemente
      const editCajeroRes = await fetch(`${baseUrl}/api/users/${encodeURIComponent(cajeroCreated.id)}`, {
        method: 'PUT',
        headers: adminAuthHeaders,
        body: JSON.stringify({ name: 'Cajero Turno Tarde' })
      });
      const editedCajero = await editCajeroRes.json();
      assert(
        editCajeroRes.status === 200 && editedCajero?.hasPin === true,
        'PUT /api/users/:id sin password/pin preserva hasPin=true y credenciales del usuario'
      );

      const cajeroLoginAfterEdit = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'cajero1', password: cajeroPassword })
      });
      assert(cajeroLoginAfterEdit.status === 200, 'Tras editar perfil sin contraseña, cajero1 conserva intacta su contraseña');

      // 6b) Capa de validación anti-sobrescritura: rechazar ID o hashes inyectados en POST /api/users y PUT /api/users/:id
      const listBeforeRes = await fetch(`${baseUrl}/api/users`, {
        headers: { Cookie: cookieHeader }
      });
      const usersBeforeList = await listBeforeRes.json();
      const adminRowForCheck = Array.isArray(usersBeforeList) ? usersBeforeList.find((u: any) => u.username === 'superadmin') : null;
      assert(
        Boolean(adminRowForCheck?.id) && adminRowForCheck.id !== cajeroCreated.id,
        'Admin y cajero1 poseen IDs únicos e independientes generados por el servidor'
      );

      const injectedIdCreateRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: adminAuthHeaders,
        body: JSON.stringify({
          id: adminRowForCheck.id,
          username: 'usuario_inyectado',
          name: 'Intento ID Inyectado',
          email: 'inyectado@ejemplo.com',
          role: 'Vendedor / Cajero',
          status: 'Activo',
          password: 'ClaveInyectada#2026!Ok',
          pin: '7492'
        })
      });
      const injectedIdBody = await injectedIdCreateRes.json();
      assert(
        injectedIdCreateRes.status === 400 && injectedIdBody?.code === 'FORBIDDEN_CREDENTIAL_FIELDS',
        'POST /api/users rechaza (400) envío de campo id para impedir sobrescritura de admin u otros registros'
      );

      const injectedHashCreateRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: adminAuthHeaders,
        body: JSON.stringify({
          username: 'usuario_hash',
          name: 'Intento Hash',
          email: 'hash@ejemplo.com',
          role: 'Vendedor / Cajero',
          status: 'Activo',
          password: 'ClaveHashTest#2026!Ok',
          passwordHash: '$2b$12$fakehash'
        })
      });
      assert(
        injectedHashCreateRes.status === 400,
        'POST /api/users rechaza (400) inyección de campos internos de hash/salt'
      );

      // 6c) Unicidad global del PIN de 4 dígitos: ningún usuario nuevo o editado puede duplicar el PIN de admin o de otro usuario
      const dupAdminPinCreateRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: adminAuthHeaders,
        body: JSON.stringify({
          username: 'cajero_pin_admin',
          name: 'Cajero PIN Duplicado',
          email: 'cajero.pinadmin@ejemplo.com',
          role: 'Vendedor / Cajero',
          status: 'Activo',
          password: 'CajeroDupPin#2026!Ok',
          pin: '4829' // mismo PIN que superadmin
        })
      });
      const dupAdminPinBody = await dupAdminPinCreateRes.json();
      assert(
        dupAdminPinCreateRes.status === 409 && dupAdminPinBody?.code === 'USER_PIN_CONFLICT',
        'POST /api/users rechaza (409) crear usuario con el mismo PIN de 4 dígitos que ya usa admin'
      );

      const dupPinUpdateRes = await fetch(`${baseUrl}/api/users/${encodeURIComponent(cajeroCreated.id)}`, {
        method: 'PUT',
        headers: adminAuthHeaders,
        body: JSON.stringify({ pin: '4829' }) // intentar asignar a cajero1 el PIN de admin
      });
      const dupPinUpdateBody = await dupPinUpdateRes.json();
      assert(
        dupPinUpdateRes.status === 409 && dupPinUpdateBody?.code === 'USER_PIN_CONFLICT',
        'PUT /api/users/:id rechaza (409) asignar un PIN de 4 dígitos que ya pertenece a otro usuario'
      );

      const keepOwnPinUpdateRes = await fetch(`${baseUrl}/api/users/${encodeURIComponent(cajeroCreated.id)}`, {
        method: 'PUT',
        headers: adminAuthHeaders,
        body: JSON.stringify({ pin: cajeroPin })
      });
      assert(
        keepOwnPinUpdateRes.status === 200,
        'PUT /api/users/:id permite mantener/reconfirmar el propio PIN único del mismo usuario (200)'
      );

      const mutateIdUpdateRes = await fetch(`${baseUrl}/api/users/${encodeURIComponent(cajeroCreated.id)}`, {
        method: 'PUT',
        headers: adminAuthHeaders,
        body: JSON.stringify({ id: adminRowForCheck.id, name: 'Intento Reasignar ID' })
      });
      assert(
        mutateIdUpdateRes.status === 400,
        'PUT /api/users/:id rechaza (400) reasignar el ID inmutable de un usuario'
      );

      // Confirmar nuevamente que admin sigue con su contraseña y PIN intactos tras todos los intentos bloqueados
      const adminPinStillValidRes = await fetch(`${baseUrl}/api/auth/verify-pin`, {
        method: 'POST',
        headers: adminAuthHeaders,
        body: JSON.stringify({ pin: '4829' })
      });
      assert(
        adminPinStillValidRes.status === 200,
        'Admin conserva intacto su PIN único de 4 dígitos tras múltiples creaciones e intentos de colisión'
      );

      // 7) Bloquear desactivación o degradación del último ADMINISTRADOR activo
      const listUsersRes = await fetch(`${baseUrl}/api/users`, {
        headers: { Cookie: cookieHeader }
      });
      const usersList = await listUsersRes.json();
      const adminRecord = Array.isArray(usersList) ? usersList.find((u: any) => u.username === 'superadmin') : null;
      assert(Boolean(adminRecord?.id), 'GET /api/users devuelve listado con superadmin');

      const demoteLastAdminRes = await fetch(`${baseUrl}/api/users/${encodeURIComponent(adminRecord.id)}`, {
        method: 'PUT',
        headers: adminAuthHeaders,
        body: JSON.stringify({ role: 'Contador' })
      });
      assert(demoteLastAdminRes.status === 400, 'PUT /api/users/:id bloquea degradar al último ADMINISTRADOR activo (400)');

      const deactivateSelfAdminRes = await fetch(`${baseUrl}/api/users/${encodeURIComponent(adminRecord.id)}`, {
        method: 'PUT',
        headers: adminAuthHeaders,
        body: JSON.stringify({ status: 'Inactivo' })
      });
      assert(deactivateSelfAdminRes.status === 400, 'PUT /api/users/:id bloquea desactivar al propio/último ADMINISTRADOR activo (400)');

      // 8) Seguridad RBAC: usuario no-admin con permiso sistema.usuarios NO puede escalar privilegios ni tocar al admin
      const gestorPassword = 'GestorSeguro#2026!Nica';
      const createGestorRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: adminAuthHeaders,
        body: JSON.stringify({
          username: 'gestor_rrhh',
          name: 'Gestor Limitado',
          email: 'gestor@ejemplo.com',
          role: 'Contador',
          status: 'Activo',
          password: gestorPassword,
          functionPermissions: {
            'sistema.usuarios': true,
            'ventas.ver': true
          }
        })
      });
      assert(createGestorRes.status === 201, 'Admin crea usuario no-admin con permiso delegado sistema.usuarios');

      const gestorLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'gestor_rrhh', password: gestorPassword })
      });
      const gestorCookies = parseCookieMap(extractSetCookies(gestorLoginRes));
      const gestorHeaders = {
        'Content-Type': 'application/json',
        Cookie: `sigma_erp_session=${gestorCookies.sigma_erp_session}; sigma_erp_csrf=${gestorCookies.sigma_erp_csrf}`,
        'X-CSRF-Token': gestorCookies.sigma_erp_csrf
      };

      const escalateAdminRoleRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: gestorHeaders,
        body: JSON.stringify({
          username: 'falso_admin',
          name: 'Intento Escalada',
          email: 'falso.admin@ejemplo.com',
          role: 'Administrador',
          status: 'Activo',
          password: 'EscaladaClave#2026!X'
        })
      });
      assert(escalateAdminRoleRes.status === 403, 'RBAC bloquea que no-admin cree un usuario con rol Administrador (403)');

      const escalatePermRes = await fetch(`${baseUrl}/api/users/${encodeURIComponent(cajeroCreated.id)}`, {
        method: 'PUT',
        headers: gestorHeaders,
        body: JSON.stringify({
          functionPermissions: { 'sistema.restaurar': true }
        })
      });
      assert(escalatePermRes.status === 403, 'RBAC bloquea escalamiento de permisos restringidos (sistema.restaurar -> 403)');

      const modifyAdminByNonAdminRes = await fetch(`${baseUrl}/api/users/${encodeURIComponent(adminRecord.id)}`, {
        method: 'PUT',
        headers: gestorHeaders,
        body: JSON.stringify({ password: 'HackPassword#2026!X' })
      });
      assert(modifyAdminByNonAdminRes.status === 403, 'RBAC bloquea que un no-admin modifique la contraseña de un Administrador (403)');

      // Fuerza bruta en login HTTP real (3 intentos fallidos seguidos -> 429 con Retry-After)
      let got429 = false;
      let hasRetryAfter = false;
      for (let i = 0; i < 4; i++) {
        const failRes = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: 'superadmin',
            password: 'PasswordIncorrecta#999'
          })
        });
        if (failRes.status === 429) {
          got429 = true;
          hasRetryAfter = Boolean(failRes.headers.get('retry-after'));
          break;
        }
      }
      assert(got429 && hasRetryAfter, 'Intentos fallidos repetidos en /api/auth/login activan bloqueo HTTP 429 con Retry-After');
    } finally {
      if (serverChild && !serverChild.killed) {
        serverChild.kill('SIGTERM');
      }
      try {
        fs.rmSync(liveTmpDir, { recursive: true, force: true });
      } catch {}
    }
  } finally {
    setUsersDataDir(null);
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }

  console.log('\n===================================================================');
  console.log(`  FASE 1 RESULTADO: ${passed} PASARON, ${failed} FALLARON`);
  console.log('===================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error('Error fatal en suite de Fase 1:', err);
  process.exit(1);
});
