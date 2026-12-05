import fs from "node:fs";
import path from "node:path";

const SRC_ROOT = path.resolve(process.cwd(), "src");
const ALLOWED_FILE = path.normalize(path.join(SRC_ROOT, "lib", "renderGeometry.ts"));

const PATTERNS = [
  { name: "parseFloat", regex: /\bparseFloat\s*\(/g },
  { name: "Number(", regex: /\bNumber\s*\(/g },
  { name: "Math.", regex: /\bMath\./g },
  { name: ".toFixed(", regex: /\.toFixed\s*\(/g },
];

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const violations = [];
for (const file of walk(SRC_ROOT)) {
  if (path.normalize(file) === ALLOWED_FILE) continue;
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const pat of PATTERNS) {
      if (pat.regex.test(line)) {
        violations.push(`${path.relative(process.cwd(), file)}:${idx + 1}: forbidden ${pat.name}`);
      }
      pat.regex.lastIndex = 0;
    }
  });
}

if (violations.length > 0) {
  console.error("Financial JS arithmetic guard failed:\n" + violations.join("\n"));
  process.exit(1);
}
console.log("Static financial guard passed: 0 violations outside renderGeometry.ts.");
