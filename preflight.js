#!/usr/bin/env node
/**
 * preflight.js — Validações pré-deploy V7.1
 * 
 * Executa via: npm run check
 * 
 * Verificações:
 * - Node.js 20+
 * - Arquivo .env (produção)
 * - Variáveis obrigatórias
 * - Package.json integridade
 * - Estrutura de diretórios
 * - Arquivos críticos
 */

const fs = require('fs');
const path = require('path');

const RESET = '\x1b[0m';
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const BLUE = '\x1b[36m';

let errors = [];
let warnings = [];
let passes = [];

console.log(`${BLUE}═══════════════════════════════════════${RESET}`);
console.log(`${BLUE}  PREFLIGHT V7.1 — Validações de Deploy${RESET}`);
console.log(`${BLUE}═══════════════════════════════════════${RESET}\n`);

// ============= CHECK 1: Node.js =============
const nodeVersion = process.versions.node;
const majorVersion = parseInt(nodeVersion.split('.')[0], 10);

if (majorVersion >= 20) {
  passes.push(`Node.js ${nodeVersion} ✓`);
} else {
  errors.push(`Node.js 20+ necessário (atual: ${nodeVersion})`);
}

// ============= CHECK 2: Package.json =============
const pkgPath = path.join(__dirname, 'package.json');
if (fs.existsSync(pkgPath)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg.name && pkg.version && pkg.main) {
      passes.push(`package.json válido (v${pkg.version})`);
    } else {
      errors.push('package.json incompleto (faltam campos: name, version, main)');
    }
  } catch (e) {
    errors.push(`package.json inválido: ${e.message}`);
  }
} else {
  errors.push('package.json não encontrado');
}

// ============= CHECK 3: Estrutura de diretórios =============
const dirs = ['public', 'api', 'scripts', 'storage'];
dirs.forEach(dir => {
  const dirPath = path.join(__dirname, dir);
  if (fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory()) {
    passes.push(`Diretório /${dir} ✓`);
  } else {
    errors.push(`Diretório /${dir} ausente`);
  }
});

// ============= CHECK 4: Arquivos críticos =============
const criticalFiles = [
  'server.js',
  'db-adapter.js',
  'package.json',
  'public/index.html',
  'public/dashboard.html',
  'public/script.js'
];

criticalFiles.forEach(file => {
  const filePath = path.join(__dirname, file);
  if (fs.existsSync(filePath)) {
    passes.push(`Arquivo ${file} ✓`);
  } else {
    errors.push(`Arquivo crítico ausente: ${file}`);
  }
});

// ============= CHECK 5: Dependências instaladas =============
const nodeModulesPath = path.join(__dirname, 'node_modules');
if (fs.existsSync(nodeModulesPath)) {
  passes.push(`node_modules encontrado ✓`);
} else {
  warnings.push('node_modules não encontrado — execute: npm install');
}

// ============= CHECK 6: Banco de dados =============
const dbAdapterPath = path.join(__dirname, 'db-adapter.js');
if (fs.existsSync(dbAdapterPath)) {
  const dbContent = fs.readFileSync(dbAdapterPath, 'utf8');
  if (dbContent.includes('sqlite') || dbContent.includes('postgres')) {
    passes.push('Adaptador de banco detectado ✓');
  } else {
    warnings.push('Banco de dados pode não estar configurado corretamente');
  }
}

// ============= CHECK 7: .env em produção =============
const isProd = process.env.NODE_ENV === 'production';
const envPath = path.join(__dirname, '.env');
if (isProd) {
  const requiredEnvVars = [
    'JWT_SECRET',
    'DATABASE_URL',
    'NODE_ENV'
  ];
  
  requiredEnvVars.forEach(varName => {
    if (!process.env[varName]) {
      errors.push(`Variável de ambiente ausente: ${varName}`);
    } else {
      passes.push(`Env var ${varName} ✓`);
    }
  });
} else {
  passes.push('Modo desenvolvimento ✓ (verificação de .env não necessária)');
}

// ============= CHECK 8: Storage =============
const storageIndexPath = path.join(__dirname, 'storage', 'index.js');
if (fs.existsSync(storageIndexPath)) {
  passes.push('Storage abstrato configurado ✓');
} else {
  warnings.push('Storage index não encontrado');
}

// ============= CHECK 9: Integridade de scripts =============
const smokeTestPath = path.join(__dirname, 'scripts', 'smoke-test.js');
if (fs.existsSync(smokeTestPath)) {
  passes.push('Smoke test disponível ✓');
} else {
  warnings.push('Smoke test não encontrado');
}

// ============= RELATÓRIO FINAL =============
console.log(`${GREEN}✓ VALIDAÇÕES PASSARAM${RESET}`);
passes.forEach(msg => console.log(`  ${GREEN}✓${RESET} ${msg}`));

if (warnings.length > 0) {
  console.log(`\n${YELLOW}⚠ AVISOS${RESET}`);
  warnings.forEach(msg => console.log(`  ${YELLOW}⚠${RESET} ${msg}`));
}

if (errors.length > 0) {
  console.log(`\n${RED}✗ ERROS${RESET}`);
  errors.forEach(msg => console.log(`  ${RED}✗${RESET} ${msg}`));
  console.log(`\n${RED}═══════════════════════════════════════${RESET}`);
  console.log(`${RED}PREFLIGHT FALHOU${RESET}`);
  console.log(`${RED}═══════════════════════════════════════${RESET}\n`);
  process.exit(1);
}

console.log(`\n${BLUE}═══════════════════════════════════════${RESET}`);
console.log(`${GREEN}PREFLIGHT OK — PRONTO PARA DEPLOY${RESET}`);
console.log(`${BLUE}═══════════════════════════════════════${RESET}\n`);

process.exit(0);
