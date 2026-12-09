#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import {
  extractVerification,
  parseTotpInput,
  generateTotpCode,
  checkPhishingRisk,
  unwrapLink
} from '../lib/index.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function printHelp() {
  console.log(`codesnap-otp v${pkg.version} — Contextual email OTP, activation link, TOTP & phishing guard CLI

Usage:
  codesnap-otp extract [--file <path>] [--origin <url>] [--from <email>] [--subject <text>] [--json]
  codesnap-otp totp <otpauth-uri-or-base32> [--json]
  codesnap-otp phishing <origin-or-url> [--json]
  codesnap-otp unwrap [<url>] [--json]
  codesnap-otp --version | --help

Examples:
  echo "Your login code is 482913" | codesnap-otp extract
  codesnap-otp extract --file email.txt --origin https://github.com --json
  codesnap-otp totp "otpauth://totp/GitHub:dev@example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub"
  codesnap-otp phishing https://xn--githb-4ve.com --json
  codesnap-otp unwrap "https://www.google.com/url?q=https://github.com/session"`);
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json' || arg === '--help' || arg === '-h' || arg === '--version' || arg === '-v') {
      flags[arg] = true;
    } else if (arg.startsWith('--') && i + 1 < argv.length) {
      flags[arg.slice(2)] = argv[++i];
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  if (flags['--version'] || flags['-v']) {
    console.log(pkg.version);
    return;
  }
  const command = positional[0];
  if (!command || flags['--help'] || flags['-h']) {
    printHelp();
    return;
  }

  if (command === 'extract') {
    const body = flags.file ? readFileSync(flags.file, 'utf8') : await readStdin();
    if (!body.trim()) {
      console.error('Error: provide email text via stdin or --file <path>.');
      process.exitCode = 1;
      return;
    }
    const result = extractVerification(
      {
        from: flags.from ?? '',
        subject: flags.subject ?? '',
        body
      },
      { origin: flags.origin ?? '' }
    );
    if (flags['--json']) {
      console.log(JSON.stringify({ code: result.code, codes: result.codes, link: result.link, links: result.links }, null, 2));
    } else if (result.code) {
      console.log(result.code);
    } else if (result.link?.url) {
      console.log(result.link.url);
    } else {
      process.exitCode = 2;
    }
    return;
  }

  if (command === 'totp') {
    const input = positional[1] || (await readStdin()).trim();
    if (!input) {
      console.error('Error: provide an otpauth:// URI or Base32 secret.');
      process.exitCode = 1;
      return;
    }
    const entry = parseTotpInput(input);
    const result = await generateTotpCode(entry);
    if (flags['--json']) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(result.code);
    }
    return;
  }

  if (command === 'phishing') {
    const target = positional[1];
    if (!target) {
      console.error('Error: provide an origin or URL to inspect.');
      process.exitCode = 1;
      return;
    }
    const result = checkPhishingRisk(target);
    if (flags['--json']) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(result.suspicious ? `SUSPICIOUS: ${result.reason ?? 'lookalike domain'}` : 'OK');
      if (result.suspicious) process.exitCode = 2;
    }
    return;
  }

  if (command === 'unwrap') {
    const input = positional[1] || (await readStdin()).trim();
    if (!input) {
      console.error('Error: provide a URL to unwrap as an argument or via stdin.');
      process.exitCode = 1;
      return;
    }
    const url = unwrapLink(input);
    if (flags['--json']) {
      console.log(JSON.stringify({ input, url }, null, 2));
    } else if (url) {
      console.log(url);
    }
    if (!url) {
      if (!flags['--json']) console.error('Error: not a safe https:// URL after unwrapping.');
      process.exitCode = 2;
    }
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exitCode = 1;
}

main().catch(err => {
  console.error(err?.message ?? String(err));
  process.exitCode = 1;
});
