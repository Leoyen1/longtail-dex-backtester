import { readFileSync, existsSync } from 'node:fs';
// Load .env without overriding explicit environment variables (Node 18 compatible).
if (existsSync('.env')) for (const line of readFileSync('.env','utf8').split(/\r?\n/)) {
 const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
 if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
}
