#!/usr/bin/env node
// Structural check of the QA bridge network security config in a built APK (Stage 1 review finding). Reads
// `aapt2 dump xmltree --file <res/...xml> <apk>` on stdin and passes ONLY the exact config that
// plugins/withQaBridgeCleartext.js writes:
//   <network-security-config>
//     <base-config cleartextTrafficPermitted="false" />                 (exactly one, nothing inside)
//     <domain-config cleartextTrafficPermitted="true">                  (exactly one)
//       <domain includeSubdomains="false">10.0.2.2|localhost|127.0.0.1</domain>   (each exactly once, nothing else)
//     </domain-config>
//   </network-security-config>
// The previous grep check only required the words 'base-config' and 'cleartextTrafficPermitted=false' somewhere in the
// dump, so a base-config with cleartext=true next to any other element with cleartext=false passed, and
// includeSubdomains was never checked. Exit 0 = exact match (prints a one-line summary), 1 = anything else.
import { readFileSync, realpathSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EXPECTED_DOMAINS = ["10.0.2.2", "127.0.0.1", "localhost"];

/** aapt2 xmltree dump -> element tree (indentation gives the nesting; A: attributes and T: text belong to the element above). */
export function parseXmlTree(dump) {
  const root = { name: "#root", attrs: {}, text: [], children: [], depth: -1 };
  const stack = [root];
  for (const raw of dump.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const depth = raw.length - raw.trimStart().length;
    const line = raw.trim();
    const el = /^E: ([^\s]+)(?: \(line=\d+\))?$/.exec(line);
    if (el) {
      while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop();
      const node = { name: el[1], attrs: {}, text: [], children: [], depth };
      stack[stack.length - 1].children.push(node);
      stack.push(node);
      continue;
    }
    const owner = stack[stack.length - 1];
    const at = /^A: (?:[^\s:]+:)?([A-Za-z_][\w-]*)(?:\(0x[0-9a-f]+\))?=(.*)$/.exec(line);
    if (at) {
      let v = at[2].trim();
      const q = /^"(.*)"(?: \(Raw: .*\))?$/.exec(v);
      if (q) v = q[1];
      if (Object.prototype.hasOwnProperty.call(owner.attrs, at[1])) throw new Error(`duplicate attribute ${at[1]} on ${owner.name}`);
      owner.attrs[at[1]] = v;
      continue;
    }
    const tx = /^T: '(.*)'$/.exec(line);
    if (tx) {
      owner.text.push(tx[1]);
      continue;
    }
    if (/^N: /.test(line)) continue; // namespace declarations
    throw new Error(`unrecognised line: ${line}`);
  }
  return root;
}

function attrsExactly(node, expected) {
  const keys = Object.keys(node.attrs).sort();
  const want = Object.keys(expected).sort();
  return keys.length === want.length && keys.every((k, i) => k === want[i] && node.attrs[k] === expected[k]);
}

export function checkQaNetworkSecurity(dump) {
  let tree;
  try {
    tree = parseXmlTree(dump);
  } catch (e) {
    return { ok: false, reason: String(e.message || e) };
  }
  if (tree.children.length !== 1 || tree.children[0].name !== "network-security-config") return { ok: false, reason: "root is not a single network-security-config" };
  const nsc = tree.children[0];
  if (Object.keys(nsc.attrs).length || nsc.text.length) return { ok: false, reason: "network-security-config has attributes or text" };
  const names = nsc.children.map((c) => c.name).sort();
  if (names.join(",") !== "base-config,domain-config") return { ok: false, reason: `expected exactly one base-config and one domain-config, got: ${names.join(", ") || "nothing"}` };
  const base = nsc.children.find((c) => c.name === "base-config");
  if (!attrsExactly(base, { cleartextTrafficPermitted: "false" }) || base.children.length || base.text.length) return { ok: false, reason: "base-config must be exactly cleartextTrafficPermitted=false with nothing inside" };
  const dc = nsc.children.find((c) => c.name === "domain-config");
  if (!attrsExactly(dc, { cleartextTrafficPermitted: "true" }) || dc.text.length) return { ok: false, reason: "domain-config must be exactly cleartextTrafficPermitted=true" };
  const seen = [];
  for (const d of dc.children) {
    if (d.name !== "domain") return { ok: false, reason: `unexpected element in domain-config: ${d.name}` };
    if (!attrsExactly(d, { includeSubdomains: "false" })) return { ok: false, reason: `domain must be exactly includeSubdomains=false (${d.text.join("") || "?"})` };
    if (d.children.length || d.text.length !== 1) return { ok: false, reason: "domain must hold exactly one host name" };
    seen.push(d.text[0]);
  }
  if (seen.slice().sort().join(" ") !== EXPECTED_DOMAINS.join(" ")) return { ok: false, reason: `cleartext domains are '${seen.join(" ")}', expected exactly ${EXPECTED_DOMAINS.join(" ")}` };
  return { ok: true, summary: `base-config cleartext=false; cleartext=true, includeSubdomains=false only for: ${EXPECTED_DOMAINS.join(" ")}` };
}

// CLI entry. Stage 1 round 2 review: the old guard compared import.meta.url (percent-encoded, symlinks resolved) with
// the raw argv path, so from a path with a space, a non-ASCII character or a symlink it was false and the script
// checked nothing and exited 0 (the gate failed open). Compare real file paths; and when this file was clearly named
// as the script to run but the guard still cannot confirm it, stop with an error instead of passing silently.
function realFile(p) {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}
const selfPath = realFile(fileURLToPath(import.meta.url));
const argvPath = process.argv[1] ? realFile(resolve(process.argv[1])) : "";
const isEntry = argvPath !== "" && argvPath === selfPath;
if (!isEntry && process.argv[1] && basename(process.argv[1]) === basename(selfPath)) {
  console.error(`QA network security config check FAILED: could not confirm the entry script (${process.argv[1]})`);
  process.exit(1);
}
if (isEntry) {
  const res = checkQaNetworkSecurity(readFileSync(0, "utf8"));
  if (!res.ok) {
    console.error(`QA network security config check FAILED: ${res.reason}`);
    process.exit(1);
  }
  console.log(res.summary);
}
