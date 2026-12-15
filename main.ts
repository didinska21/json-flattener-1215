import { readFileSync, writeFileSync, readdirSync } from "node:fs";

// Fastest nested JSON flattener to dotted CSV.
// One hand-rolled scan of the input text (no JSON.parse object graph):
// keys are interned in a path trie, rows are stored as sparse
// [columnIndex, cell] pairs, columns are sorted once (JS default order),
// and each row is emitted as comma-runs plus its cells, so sparse rows
// over many columns cost O(cells), not O(columns).
// Input guarantees (kit RULES): valid JSON array of objects, <= 4 MiB,
// depth <= 32, numbers already in JSON.stringify form, and an array's
// text minus inter-token whitespace equals JSON.stringify(array).

const NEED_QUOTE = /[",\n\r]/;
const COMMAS = ",".repeat(8192);

function esc(s) {
  return NEED_QUOTE.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}

function solve(s) {
  const colIndex = new Map();
  const colNames = [];
  const outRows = [];
  const root = { kids: new Map(), idx: -1, path: "" };
  const n = s.length;
  let i = 0;

  function decodeEscaped(start, end) {
    // s[start..end): string content containing at least one escape
    let out = "", seg = start, j = start;
    while (j < end) {
      if (s.charCodeAt(j) === 92) { // backslash
        if (j > seg) out += s.slice(seg, j);
        const e = s.charCodeAt(j + 1);
        if (e === 117) { // \uXXXX (surrogate pairs arrive as two units)
          let code = 0;
          for (let k = j + 2; k < j + 6; k++) {
            const h = s.charCodeAt(k);
            code = (code << 4) | (h <= 57 ? h - 48 : (h | 32) - 87);
          }
          out += String.fromCharCode(code);
          j += 6;
        } else {
          out += e === 110 ? "\n" : e === 116 ? "\t" : e === 114 ? "\r"
               : e === 98 ? "\b" : e === 102 ? "\f" : s[j + 1];
          j += 2;
        }
        seg = j;
      } else j++;
    }
    if (end > seg) out += s.slice(seg, end);
    return out;
  }

  function parseString() {
    // s[i] is the opening quote; returns the decoded string
    const start = i + 1;
    const end = s.indexOf('"', start);
    const bs = s.indexOf("\\", start);
    if (bs === -1 || bs > end) {
      i = end + 1;
      return s.slice(start, end);
    }
    let j = start;
    while (j < n) {
      const c = s.charCodeAt(j);
      if (c === 92) { j += 2; continue; }
      if (c === 34) break;
      j++;
    }
    i = j + 1;
    return decodeEscaped(start, j);
  }

  function parseArrayRaw() {
    // s[i] is '['; returns compact JSON text of the array
    const start = i;
    let depth = 0, hasWs = false, hasEsc = false;
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c === 34) { // string inside array: skip it whole
        i++;
        while (i < n) {
          const d = s.charCodeAt(i);
          if (d === 92) { hasEsc = true; i += 2; continue; }
          i++;
          if (d === 34) break;
        }
        continue;
      }
      if (c === 91 || c === 123) depth++;
      else if (c === 93 || c === 125) {
        depth--; i++;
        if (depth === 0) break;
        continue;
      } else if (c <= 32) hasWs = true;
      i++;
    }
    const raw = s.slice(start, i);
    // kit guarantees array text is already canonical; if escapes appear
    // anyway, canonicalize through JSON.parse/stringify
    if (hasEsc) return JSON.stringify(JSON.parse(raw));
    if (!hasWs) return raw;
    let out = "", j = 0;
    while (j < raw.length) {
      const c = raw.charCodeAt(j);
      if (c === 34) {
        const st = j;
        j++;
        while (j < raw.length) {
          const d = raw.charCodeAt(j);
          if (d === 92) { j += 2; continue; }
          j++;
          if (d === 34) break;
        }
        out += raw.slice(st, j);
        continue;
      }
      if (c > 32) out += raw[j];
      j++;
    }
    return out;
  }

  function parseObject(node, pairs) {
    i++; // {
    while (s.charCodeAt(i) <= 32) i++;
    if (s.charCodeAt(i) === 125) { i++; return; } // }
    while (true) {
      while (s.charCodeAt(i) <= 32) i++;
      const key = parseString();
      while (s.charCodeAt(i) <= 32) i++;
      i++; // :
      while (s.charCodeAt(i) <= 32) i++;
      let kid = node.kids.get(key);
      if (kid === undefined) {
        kid = { kids: new Map(), idx: -1, path: node.path ? node.path + "." + key : key };
        node.kids.set(key, kid);
      }
      const c = s.charCodeAt(i);
      if (c === 123) { // nested object: flatten
        parseObject(kid, pairs);
      } else {
        let idx = kid.idx;
        if (idx < 0) {
          // a dotted key and a nested path can name the same column
          idx = colIndex.get(kid.path);
          if (idx === undefined) {
            idx = colNames.length;
            colIndex.set(kid.path, idx);
            colNames.push(kid.path);
          }
          kid.idx = idx;
        }
        if (c === 34) pairs.push(idx, esc(parseString()));
        else if (c === 91) pairs.push(idx, esc(parseArrayRaw()));
        else if (c === 116) { i += 4; pairs.push(idx, "true"); }
        else if (c === 102) { i += 5; pairs.push(idx, "false"); }
        else if (c === 110) { i += 4; } // null: column named, cell empty
        else { // number: input form is already JSON.stringify form
          const st = i;
          while (i < n) {
            const d = s.charCodeAt(i);
            if (d === 44 || d === 125 || d <= 32) break;
            i++;
          }
          const tok = s.slice(st, i);
          pairs.push(idx, tok === "-0" ? "0" : tok);
        }
      }
      while (s.charCodeAt(i) <= 32) i++;
      if (s.charCodeAt(i) === 44) { i++; continue; } // ,
      i++; // }
      return;
    }
  }

  while (s.charCodeAt(i) <= 32) i++;
  i++; // [
  while (s.charCodeAt(i) <= 32) i++;
  if (s.charCodeAt(i) !== 93) { // not ]
    while (true) {
      while (s.charCodeAt(i) <= 32) i++;
      const pairs = [];
      parseObject(root, pairs);
      outRows.push(pairs);
      while (s.charCodeAt(i) <= 32) i++;
      if (s.charCodeAt(i) === 44) { i++; continue; }
      break;
    }
  }

  const sorted = colNames.slice().sort(); // JS default: UTF-16 code units
  const finalPos = new Int32Array(colNames.length);
  for (let k = 0; k < sorted.length; k++) finalPos[colIndex.get(sorted[k])] = k;
  const ncols = sorted.length;
  const parts = [sorted.map(esc).join(",") + "\n"];
  for (const pairs of outRows) {
    for (let k = 0; k < pairs.length; k += 2) pairs[k] = finalPos[pairs[k]];
    // insertion sort: rows hold few cells
    for (let a = 2; a < pairs.length; a += 2) {
      const p = pairs[a], cell = pairs[a + 1];
      let b = a - 2;
      while (b >= 0 && pairs[b] > p) {
        pairs[b + 2] = pairs[b];
        pairs[b + 3] = pairs[b + 1];
        b -= 2;
      }
      pairs[b + 2] = p;
      pairs[b + 3] = cell;
    }
    let line = "", pos = 0;
    for (let k = 0; k < pairs.length; k += 2) {
      const gap = pairs[k] - pos;
      if (gap) line += gap <= 8192 ? COMMAS.slice(0, gap) : ",".repeat(gap);
      line += pairs[k + 1];
      pos = pairs[k];
    }
    const tail = ncols - 1 - pos;
    if (tail > 0) line += tail <= 8192 ? COMMAS.slice(0, tail) : ",".repeat(tail);
    parts.push(line + "\n");
  }
  return parts.join("");
}

try {
  const name = readdirSync("/input")[0];
  const text = readFileSync("/input/" + name, "utf8");
  const outName = name.endsWith(".in") ? name.slice(0, -3) + ".out" : name + ".out";
  writeFileSync("/output/" + outName, solve(text));
} catch {
  const chunks = [];
  process.stdin.on("data", (c) => chunks.push(c));
  process.stdin.on("end", () =>
    process.stdout.write(solve(Buffer.concat(chunks).toString("utf8"))));
}
