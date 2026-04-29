#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const CHAT_ENV_KEYS = [
  'ANTHROPIC_PROVIDER_NAME',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_API_BASE_URL',
  'ANTHROPIC_API_FORMAT',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_REASONER_MODEL',
];

const DEFAULT_TARGETS = ['preview', 'production'];
const VALID_TARGETS = new Set(['development', 'preview', 'production']);

const options = parseArgs(process.argv.slice(2));

if (options.help) {
  printHelp();
  process.exit(0);
}

const cwd = process.cwd();
const envFilePath = resolve(cwd, options.envFile);
const vercelProjectPath = resolve(cwd, '.vercel', 'project.json');

if (!existsSync(envFilePath)) {
  fail(`Environment file not found: ${envFilePath}`);
}

if (!options.dryRun && !existsSync(vercelProjectPath)) {
  fail('This folder is not linked to a Vercel project yet. Run "npx vercel link" first.');
}

const envMap = parseEnvFile(readFileSync(envFilePath, 'utf8'));
const missingKeys = CHAT_ENV_KEYS.filter((key) => !envMap.get(key));

if (missingKeys.length > 0) {
  fail(
    `Missing required chat env vars in ${envFilePath}:\n- ${missingKeys.join('\n- ')}`,
  );
}

const cliCommand = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const sharedCliArgs = ['vercel'];

if (options.token) {
  sharedCliArgs.push('--token', options.token);
}

if (options.scope) {
  sharedCliArgs.push('--scope', options.scope);
}

console.log(`Using env file: ${envFilePath}`);
console.log(`Targets: ${options.targets.join(', ')}`);

for (const target of options.targets) {
  console.log(`\n==> Syncing chat env vars to Vercel ${target}`);

  for (const key of CHAT_ENV_KEYS) {
    const value = envMap.get(key);
    const isSensitive = key === 'ANTHROPIC_API_KEY';

    if (options.dryRun) {
      console.log(`DRY RUN  ${target.padEnd(10)} ${key}=${maskValue(key, value)}`);
      continue;
    }

    const args = [
      ...sharedCliArgs,
      'env',
      'add',
      key,
      target,
      '--force',
      ...(isSensitive ? ['--sensitive'] : []),
    ];

    console.log(`SET      ${target.padEnd(10)} ${key}`);

    const result = spawnSync(cliCommand, args, {
      cwd,
      encoding: 'utf8',
      input: `${value}\n`,
      stdio: ['pipe', 'inherit', 'inherit'],
    });

    if (result.status !== 0) {
      fail(`Failed while syncing ${key} to ${target}.`);
    }
  }
}

if (options.dryRun) {
  console.log('\nDry run complete. No Vercel settings were changed.');
} else {
  console.log('\nDone. Re-deploy on Vercel so the new chat env vars take effect.');
}

function parseArgs(args) {
  const parsed = {
    dryRun: false,
    envFile: '.env.local',
    help: false,
    scope: '',
    targets: [],
    token: '',
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === '--dry-run') {
      parsed.dryRun = true;
      continue;
    }

    if (arg === '--help' || arg === '-h') {
      parsed.help = true;
      continue;
    }

    if (arg === '--from') {
      parsed.envFile = args[index + 1] || parsed.envFile;
      index += 1;
      continue;
    }

    if (arg === '--token') {
      parsed.token = args[index + 1] || '';
      index += 1;
      continue;
    }

    if (arg === '--scope') {
      parsed.scope = args[index + 1] || '';
      index += 1;
      continue;
    }

    if (!VALID_TARGETS.has(arg)) {
      fail(`Unsupported target "${arg}". Use development, preview, or production.`);
    }

    parsed.targets.push(arg);
  }

  if (parsed.targets.length === 0) {
    parsed.targets = [...DEFAULT_TARGETS];
  }

  return parsed;
}

function parseEnvFile(source) {
  const map = new Map();
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line || line.startsWith('#')) {
      continue;
    }

    const separatorIndex = line.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex).trim();
    let value = line.slice(separatorIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    map.set(key, value);
  }

  return map;
}

function maskValue(key, value) {
  if (key !== 'ANTHROPIC_API_KEY') {
    return value;
  }

  if (!value) {
    return '';
  }

  if (value.length <= 10) {
    return '***';
  }

  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function printHelp() {
  console.log(`
Sync Aurora chat env vars from a local env file into the linked Vercel project.

Usage:
  node scripts/sync-vercel-chat-env.mjs [preview] [production] [development] [options]

Examples:
  node scripts/sync-vercel-chat-env.mjs --dry-run
  node scripts/sync-vercel-chat-env.mjs production
  node scripts/sync-vercel-chat-env.mjs preview production --from .env.local
  node scripts/sync-vercel-chat-env.mjs production --token YOUR_VERCEL_TOKEN

Options:
  --from <file>     Read values from a specific env file. Default: .env.local
  --dry-run         Print what would be synced without calling Vercel
  --token <token>   Pass a Vercel token to the CLI
  --scope <scope>   Pass a Vercel scope/team slug to the CLI
  --help, -h        Show this help
`);
}

function fail(message) {
  console.error(`\n[vercel-chat-env] ${message}`);
  process.exit(1);
}
