import fs from 'node:fs';
import path from 'node:path';

const [sourcePath, outputPath] = process.argv.slice(2);
if (!sourcePath || !outputPath) throw new Error('Usage: node scripts/build-etl-columns.mjs <metadata.tsv> <output.csv>');

function parseTsv(text) {
  const rows = [], row = [];
  let field = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { field += char; i += 1; }
      else quoted = !quoted;
    } else if (char === '\t' && !quoted) { row.push(field); field = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); rows.push(row.splice(0)); field = '';
    } else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function extractColumns(mergeSql) {
  const insert = mergeSql.match(/WHEN\s+NOT\s+MATCHED\s+THEN\s+INSERT\s*\(([\s\S]*?)\)\s*VALUES/i);
  if (!insert) return [];
  return [...insert[1].matchAll(/`([^`]+)`|\b([A-Za-z_][A-Za-z0-9_$#]*)\b/g)]
    .map((match) => match[1] || match[2])
    .filter((column) => !/^(insert|into|values)$/i.test(column));
}

const rows = parseTsv(fs.readFileSync(sourcePath, 'utf8'));
const output = ['table_name,column_name,ordinal,source_mapping'];
let tableCount = 0;
for (const row of rows) {
  const [layer, mapping, , , table, , , mergeSql] = row;
  if (layer !== 'SILVER_2_GOLD' || !/^S2G_[FD]_/.test(mapping || '') || !table || !mergeSql) continue;
  const columns = extractColumns(mergeSql);
  if (!columns.length) continue;
  tableCount += 1;
  [...new Set(columns)].forEach((column, index) => {
    const csv = [table, column, index + 1, mapping].map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',');
    output.push(csv);
  });
}
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${output.join('\n')}\n`, 'utf8');
console.log(`Wrote ${output.length - 1} columns for ${tableCount} gold tables to ${outputPath}`);
