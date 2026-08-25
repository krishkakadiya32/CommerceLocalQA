import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const detectors = [
  ['private-key', /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['stripe-secret', /sk_(live|test)_[A-Za-z0-9]{20,}/],
  ['stripe-webhook-secret', /whsec_[A-Za-z0-9]{20,}/],
  ['aws-access-key', /AKIA[0-9A-Z]{16}/],
  ['jwt', /eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}/],
];
const allowedMarker = /(replace|example\.invalid|local_only)/i;
const findings = [];

function inspect(label, content) {
  for (const [category, pattern] of detectors) {
    const match = content.match(pattern)?.[0];
    if (match && !allowedMarker.test(match)) findings.push(`${label} [${category}]`);
  }
}

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split(/\r?\n/)
  .filter(Boolean);
for (const file of files) {
  try {
    const body = readFileSync(file);
    if (body.byteLength <= 2_000_000 && !body.includes(0)) inspect(file, body.toString('utf8'));
  } catch {
    // A concurrently removed untracked file is still covered once committed.
  }
}

const revisions = execFileSync('git', ['rev-list', '--all'], { encoding: 'utf8' })
  .split(/\r?\n/)
  .filter(Boolean);
for (const revision of revisions) {
  for (const [category, pattern] of detectors) {
    try {
      const output = execFileSync(
        'git',
        ['grep', '-I', '-n', '-E', pattern.source, revision, '--'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      );
      for (const line of output.split(/\r?\n/).filter(Boolean)) {
        if (!allowedMarker.test(line)) {
          findings.push(`${line.split(':').slice(0, 3).join(':')} [${category}]`);
        }
      }
    } catch {
      // git grep exits 1 when no match exists.
    }
  }
}

if (findings.length > 0) {
  console.error(`Secret scan found ${findings.length} candidate(s):`);
  for (const finding of findings) console.error(finding);
  process.exitCode = 1;
} else {
  console.log(`Secret scan passed (${files.length} files, ${revisions.length} revisions).`);
}
