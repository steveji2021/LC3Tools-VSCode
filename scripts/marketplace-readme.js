const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const outputPath = process.argv[2];
if (!outputPath) {
  throw new Error('Usage: node scripts/marketplace-readme.js <output-path>');
}

const readme = readFileSync(join(__dirname, '..', 'README.md'), 'utf8');
const githubIcon = /^<!-- github-icon:start -->\r?\n[\s\S]*?^<!-- github-icon:end -->\r?\n(?:\r?\n)?/m;
if (!githubIcon.test(readme)) {
  throw new Error('README.md is missing the GitHub icon block.');
}

writeFileSync(outputPath, readme.replace(githubIcon, ''), 'utf8');
