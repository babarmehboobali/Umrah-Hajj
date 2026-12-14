/**
 * ISL fix r4 (B-R4-1, CR-2 and the four automated security notes): the static scan of the app config and of every
 * local config plugin, with a real parser (the TypeScript compiler API already in node_modules) and ALLOWLISTS.
 *
 * Code in app.config.ts and in local config plugins runs inside the Expo CLI / Metro process before metro.config.js.
 * This scan accepts only code it fully understands; anything else is a violation (fail closed):
 * - the file must parse with no syntax error;
 * - every identifier that is not declared in the file must be on the global allowlist below, used in the allowed form
 *   (`process` only as a plain read `process.env.NAME`; `Object`, `JSON`, `Math`, `Array`, `Number` only through an
 *   allowlisted member; `String`, `Error`, `Set`, ... only called); so `arguments`, `exports`, `module`, `require`,
 *   `this`, `__filename`, `__dirname`, `globalThis`, `global`, `eval`, `Function`, `Reflect`, `Proxy` and every other
 *   global are refused;
 * - a file may not declare a name that is a global (no shadowing of `process`, `require`, `Object`, ...);
 * - every property name (`a.name`, `a['name']` with an identifier-like key, destructuring keys) must be on the property
 *   allowlist (no `constructor`, `prototype`, `__proto__`, `call`, `apply`, `bind`, `getOwnPropertyDescriptor`, ...);
 *   a computed key that is not a literal is refused; nothing may be assigned to a property of a global;
 * - only a call whose callee is a name or an allowlisted member is accepted (no `f()()`, no `x[k]()`, no tagged
 *   templates), and classes, `with`, dynamic `import()`, `import.meta`, `new.target`, decorators, namespaces, enums and
 *   `import x = require()` are refused;
 * - app.config: only `import type` and default/named imports of a local file that Node resolves to a real regular .json
 *   file (symlinks followed) are accepted; `plugins` must be an array literal of string or no-substitution template
 *   literals (or [literal, options]); every local plugin is resolved the way Node resolves it (any directory, `.js`,
 *   `index.js`, `package.json` main, `app.plugin.js`) and scanned with the module rules;
 * - a local config plugin (and every local file it requires, recursively): CommonJS only through the exact forms
 *   `const x = require('<literal>')` / `const { withX } = require('<literal>')` / `require('<literal>');` at top level
 *   and `module.exports = ...` / `module.exports.NAME = ...` at top level. A package require is accepted only for
 *   `@expo/config-plugins` / `expo/config-plugins`, destructured into `with...` mod functions; a local require is
 *   resolved like Node and scanned the same way; a `.json` require must resolve to a real regular .json file.
 * The scan reads files only. It is used by scripts/checkContentChannel.js, which runs it in a fresh process.
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

let tsLib = null;
function ts() {
  if (!tsLib) tsLib = require('typescript');
  return tsLib;
}

/** Globals that are plain values. */
const VALUE_GLOBALS = new Set(['undefined', 'NaN', 'Infinity']);
/** Globals that may only be called or constructed (`String(x)`, `new Error(m)`). */
const CALLABLE_GLOBALS = new Set(['String', 'Number', 'Boolean', 'Error', 'TypeError', 'RangeError', 'Set', 'Map', 'RegExp', 'parseInt', 'parseFloat', 'isNaN', 'isFinite']);
/** Globals that may only be used through one of the listed members (`Object.entries(x)`). */
const MEMBER_GLOBALS = {
  Object: new Set(['entries', 'keys', 'values', 'freeze', 'assign']),
  Array: new Set(['isArray', 'from']),
  Number: new Set(['isFinite', 'isInteger', 'parseInt', 'parseFloat']),
  Math: new Set(['abs', 'ceil', 'floor', 'max', 'min', 'round']),
  JSON: new Set(['stringify']),
};
/** Names that are named in a violation message when used (all of them are refused by the allowlist anyway). */
const NAMED_FORBIDDEN = new Set(['arguments', 'exports', 'module', 'require', '__filename', '__dirname', 'globalThis', 'global', 'eval', 'Function', 'Reflect', 'Proxy', 'process']);
/** Every name the scan treats as global or special: a file may not declare (shadow) any of them. */
const RESERVED = new Set([...VALUE_GLOBALS, ...CALLABLE_GLOBALS, ...Object.keys(MEMBER_GLOBALS), ...NAMED_FORBIDDEN]);

/** Property names that may be read, called, assigned or destructured. Anything else is refused. */
const PROPERTY_ALLOWLIST = new Set([
  // array / string / regexp / Map / Set methods and lengths
  'length', 'push', 'pop', 'shift', 'unshift', 'slice', 'splice', 'concat', 'join', 'map', 'filter', 'find', 'findIndex',
  'some', 'every', 'includes', 'indexOf', 'lastIndexOf', 'forEach', 'reduce', 'sort', 'reverse', 'flat', 'flatMap', 'at',
  'split', 'trim', 'trimStart', 'trimEnd', 'startsWith', 'endsWith', 'replace', 'replaceAll', 'toLowerCase',
  'toUpperCase', 'padStart', 'padEnd', 'repeat', 'charAt', 'substring', 'test', 'exec', 'match', 'matchAll', 'has',
  'get', 'set', 'add', 'delete', 'size', 'keys', 'values', 'entries', 'toFixed',
  // data keys of the Expo config and of the plugin mod results
  'env', 'config', 'android', 'ios', 'appId', 'splash', 'modResults', 'contents', 'manifest', '$',
]);
/** Never accepted as a property name, a module.exports.NAME or an object key. */
const DANGEROUS_KEYS = new Set(['constructor', 'prototype', '__proto__', 'caller', 'callee', 'arguments', 'call', 'apply', 'bind', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']);
/** Packages a local config plugin may require (destructured into `with...` mod functions only). */
const PLUGIN_PACKAGES = new Set(['@expo/config-plugins', 'expo/config-plugins']);
/**
 * ISL fix r5 (B-R5-D2, security note 5): the EXPLICIT allowlist of @expo/config-plugins mod functions a local plugin may
 * take. Each edits one native file through a callback that is itself scanned. Every helper that loads or resolves another
 * plugin (withPlugins, withStaticPlugin, withRunOnce, createRunOncePlugin, ...) and the generic withMod / withBaseMod /
 * withDangerousMod are not on it, so they are refused.
 */
const ALLOWED_MOD_FUNCTIONS = new Set([
  'withAppBuildGradle', 'withProjectBuildGradle', 'withSettingsGradle', 'withGradleProperties', 'withAndroidManifest',
  'withStringsXml', 'withAndroidColors', 'withAndroidStyles', 'withMainActivity', 'withMainApplication', 'withInfoPlist',
  'withEntitlementsPlist', 'withExpoPlist', 'withPodfile', 'withPodfileProperties', 'withAppDelegate',
]);
/** Named in the refusal message: helpers that load another plugin by name or run one (never accepted). */
const PLUGIN_LOADING_HELPERS = new Set(['withPlugins', 'withStaticPlugin', 'withRunOnce', 'createRunOncePlugin', 'withSdkVersion', 'withMod', 'withBaseMod', 'withDangerousMod']);
const CODE_EXTENSIONS = new Set(['.js', '.cjs', '.ts']);
const IDENTIFIER_LIKE = /^[A-Za-z_$][\w$]*$/;
const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;

function isLocalSpecifier(spec) {
  return spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/') || spec === '.' || spec === '..';
}

/**
 * Node's resolution of `spec` from `fromFile`, symlinks followed; null when it does not resolve. A relative or absolute
 * specifier is resolved with Node's own algorithm written out here (LOAD_AS_FILE: X, X.js, X.json, X.node; then
 * LOAD_AS_DIRECTORY: package.json "main", then index.js / index.json / index.node), so the result does not depend on a
 * module loader that a test runner or a preload may have replaced. A package name uses Module.createRequire.
 */
function nodeResolve(spec, fromFile) {
  const isFile = (f) => {
    try {
      return fs.statSync(f).isFile();
    } catch {
      return false;
    }
  };
  const isDir = (f) => {
    try {
      return fs.statSync(f).isDirectory();
    } catch {
      return false;
    }
  };
  const real = (f) => {
    try {
      return fs.realpathSync(f);
    } catch {
      return null;
    }
  };
  const asFile = (x) => [x, `${x}.js`, `${x}.json`, `${x}.node`].find(isFile) || null;
  const asIndex = (x) => [path.join(x, 'index.js'), path.join(x, 'index.json'), path.join(x, 'index.node')].find(isFile) || null;
  const asDir = (x) => {
    if (!isDir(x)) return null;
    const pj = path.join(x, 'package.json');
    if (isFile(pj)) {
      let main;
      try {
        main = JSON.parse(fs.readFileSync(pj, 'utf8')).main;
      } catch {
        main = undefined;
      }
      if (typeof main === 'string' && main) {
        const m = path.resolve(x, main);
        const hit = asFile(m) || asIndex(m);
        if (hit) return hit;
      }
    }
    return asIndex(x);
  };
  if (isLocalSpecifier(spec)) {
    const x = path.resolve(path.dirname(fromFile), spec);
    const hit = (spec.endsWith('/') ? null : asFile(x)) || asDir(x);
    return hit ? real(hit) : null;
  }
  try {
    return real(Module.createRequire(fromFile).resolve(spec));
  } catch {
    return null;
  }
}

/**
 * Security note 4: a JSON import is accepted only when Node resolves the specifier to a real regular `.json` file that
 * parses as JSON (a directory named x.json, x.json.js, or a symlink to a .js file is refused).
 */
function jsonImportViolation(spec, fromFile, label) {
  const resolved = nodeResolve(spec, fromFile);
  if (!resolved) return `${label} imports "${spec}", which does not resolve to a file (refused)`;
  let st;
  try {
    st = fs.lstatSync(resolved);
  } catch {
    return `${label} imports "${spec}", which cannot be read (refused)`;
  }
  if (!st.isFile() || path.extname(resolved).toLowerCase() !== '.json') {
    return `${label} imports "${spec}", which Node resolves to ${path.basename(resolved)}, not a regular .json file (refused)`;
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch {
    return `${label} imports "${spec}", which is not valid JSON (refused)`;
  }
  const hasPluginsKey = (v) => v && typeof v === 'object' && (Object.prototype.hasOwnProperty.call(v, 'plugins') || Object.values(v).some(hasPluginsKey));
  if (hasPluginsKey(data)) return `${label} imports "${spec}", a JSON file with a "plugins" key (refused: plugins must be listed in the app config)`;
  return null;
}

function stringValue(node) {
  const t = ts();
  if (t.isStringLiteral(node) || t.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

function propertyNameText(name) {
  const t = ts();
  if (t.isIdentifier(name) || t.isPrivateIdentifier(name)) return name.text;
  if (t.isStringLiteral(name) || t.isNumericLiteral(name) || t.isNoSubstitutionTemplateLiteral(name)) return name.text;
  return null;
}

/** A property name that is accepted: on the allowlist, or a literal key that cannot name a built-in (e.g. 'android:name'). */
function propertyOk(text, literal) {
  if (text === null || DANGEROUS_KEYS.has(text)) return false;
  if (PROPERTY_ALLOWLIST.has(text)) return true;
  return literal && !IDENTIFIER_LIKE.test(text);
}

function isAssignmentOperator(kind) {
  const t = ts();
  return kind >= t.SyntaxKind.FirstAssignment && kind <= t.SyntaxKind.LastAssignment;
}

/** The left-most expression of a member chain, through parentheses, `as`, `satisfies` and `!`. */
function chainRoot(expr) {
  const t = ts();
  let e = expr;
  for (;;) {
    if (t.isParenthesizedExpression(e) || t.isAsExpression(e) || t.isNonNullExpression(e) || (t.isSatisfiesExpression && t.isSatisfiesExpression(e)) || t.isTypeAssertionExpression(e)) e = e.expression;
    else if (t.isPropertyAccessExpression(e) || t.isElementAccessExpression(e)) e = e.expression;
    else return e;
  }
}

/** Is `node` (an expression) written to: assignment target, delete, ++/--, destructuring target, for-in/of head? */
function isWriteTarget(node) {
  const t = ts();
  const p = node.parent;
  if (!p) return false;
  if (t.isBinaryExpression(p) && p.left === node && isAssignmentOperator(p.operatorToken.kind)) return true;
  if (t.isDeleteExpression(p)) return true;
  if ((t.isPrefixUnaryExpression(p) || t.isPostfixUnaryExpression(p)) && (p.operator === t.SyntaxKind.PlusPlusToken || p.operator === t.SyntaxKind.MinusMinusToken)) return true;
  if ((t.isForInStatement(p) || t.isForOfStatement(p)) && p.initializer === node) return true;
  return false;
}

/**
 * Scan one source file. kind: 'app-config' (ES module syntax, JSON imports only) or 'module' (a local config plugin or a
 * file it requires: CommonJS forms above). Returns { violations, plugins: [{ spec, node }], requires: [spec] }.
 */
function scanSource(src, { fileName, kind, label }) {
  const t = ts();
  const out = [];
  const plugins = [];
  const requires = [];
  const jsonBindings = new Set();
  const isTs = /\.tsx?$/i.test(fileName);
  let sf;
  try {
    sf = t.createSourceFile(fileName, String(src), t.ScriptTarget.Latest, true, isTs ? t.ScriptKind.TS : t.ScriptKind.JS);
  } catch (e) {
    return { violations: [`${label} cannot be parsed (${e && e.message}) (refused)`], plugins, requires };
  }
  const diags = sf.parseDiagnostics || [];
  if (diags.length) {
    const d = diags[0];
    const msg = typeof d.messageText === 'string' ? d.messageText : d.messageText && d.messageText.messageText;
    return { violations: [`${label} has a syntax error the scan cannot accept (${msg}) (refused)`], plugins, requires };
  }

  // Pass 1: every name declared anywhere in the file (scope-insensitive: a global name may not be declared at all).
  const declared = new Set();
  const declare = (nameNode) => {
    if (!nameNode) return;
    if (t.isIdentifier(nameNode)) {
      if (RESERVED.has(nameNode.text)) out.push(`${label} declares "${nameNode.text}", a reserved global name (refused)`);
      declared.add(nameNode.text);
      return;
    }
    if (t.isObjectBindingPattern(nameNode) || t.isArrayBindingPattern(nameNode)) {
      for (const el of nameNode.elements) if (!t.isOmittedExpression(el)) declare(el.name);
    }
  };
  (function collect(n) {
    if (t.isVariableDeclaration(n) || t.isParameter(n) || t.isBindingElement(n)) {
      if (!t.isBindingElement(n)) declare(n.name);
    } else if ((t.isFunctionDeclaration(n) || t.isFunctionExpression(n)) && n.name) {
      declare(n.name);
    } else if (t.isImportClause(n) && n.name) {
      declare(n.name);
    } else if (t.isImportSpecifier(n) || t.isNamespaceImport(n)) {
      declare(n.name);
    } else if (t.isCatchClause(n) && n.variableDeclaration) {
      // declared through VariableDeclaration
    }
    t.forEachChild(n, collect);
  })(sf);

  const topLevel = (stmt) => stmt.parent === sf;

  // Pass 2: the allowlist walk.
  const visit = (node) => {
    // ISL fix r5 (B-R5-D1): `(expr)<T>` is an instantiation expression. TypeScript classes ExpressionWithTypeArguments as
    // a type node, but its expression runs. Refused outright (outside a heritage clause, where classes and interfaces
    // are refused or skipped anyway).
    if (t.isExpressionWithTypeArguments(node) && !(node.parent && t.isHeritageClause(node.parent))) {
      return void out.push(`${label} uses a TypeScript instantiation expression (refused)`);
    }
    // Type-only syntax runs no code: skip it.
    if (t.isTypeNode(node) || t.isInterfaceDeclaration(node) || t.isTypeAliasDeclaration(node) || t.isTypeParameterDeclaration(node)) return;
    if (t.isImportDeclaration(node)) return visitImport(node);
    if (t.isExportDeclaration(node)) {
      if (node.isTypeOnly) return;
      if (node.moduleSpecifier) out.push(`${label} re-exports from a module (refused)`);
      return;
    }
    if (t.isExportAssignment(node)) {
      if (node.isExportEquals) out.push(`${label} uses export = (refused)`);
      return visit(node.expression);
    }
    if (t.isImportEqualsDeclaration(node)) return void out.push(`${label} uses import = require() (refused)`);
    if (t.isClassDeclaration(node) || t.isClassExpression(node)) return void out.push(`${label} declares a class (refused)`);
    if (t.isWithStatement(node)) return void out.push(`${label} uses with (refused)`);
    if (t.isModuleDeclaration(node) || t.isEnumDeclaration(node)) return void out.push(`${label} declares a namespace or enum (refused)`);
    if (t.isMetaProperty(node)) return void out.push(`${label} uses import.meta / new.target (refused)`);
    if (t.isDecorator(node)) return void out.push(`${label} uses a decorator (refused)`);
    if (t.isTaggedTemplateExpression(node)) return void out.push(`${label} uses a tagged template (refused)`);
    if (node.kind === t.SyntaxKind.ThisKeyword) return void out.push(`${label} uses this (refused)`);
    if (node.kind === t.SyntaxKind.SuperKeyword) return void out.push(`${label} uses super (refused)`);
    if (t.isCallExpression(node) && node.expression.kind === t.SyntaxKind.ImportKeyword) return void out.push(`${label} uses a dynamic import() (refused)`);

    if (t.isVariableStatement(node) && kind === 'module') {
      const decls = node.declarationList.declarations;
      const req = decls.length === 1 && decls[0].initializer && requireCallSpec(decls[0].initializer);
      if (req !== null && req !== false && req !== undefined) {
        if (!topLevel(node)) return void out.push(`${label} requires "${req}" below the top level (refused)`);
        return visitRequire(req, decls[0].name);
      }
    }
    if (t.isExpressionStatement(node) && kind === 'module') {
      const req = requireCallSpec(node.expression);
      if (req) {
        if (!topLevel(node)) return void out.push(`${label} requires "${req}" below the top level (refused)`);
        return visitRequire(req, null);
      }
      if (isModuleExportsAssignment(node.expression)) {
        if (!topLevel(node)) return void out.push(`${label} assigns module.exports below the top level (refused)`);
        return visit(node.expression.right);
      }
    }

    if (t.isPropertyAccessExpression(node)) return visitPropertyAccess(node);
    if (t.isElementAccessExpression(node)) return visitElementAccess(node);
    if (t.isCallExpression(node) || t.isNewExpression(node)) return visitCall(node);
    if (t.isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) return visitAssignment(node);
    if (t.isPropertyAssignment(node)) return visitPropertyAssignment(node);
    if (t.isShorthandPropertyAssignment(node)) {
      if (node.name.text === 'plugins') out.push(`${label} gives plugins in shorthand form (refused: plugins must be an array literal)`);
      if (node.objectAssignmentInitializer) visit(node.objectAssignmentInitializer);
      return visitReference(node.name);
    }
    if (t.isMethodDeclaration(node) || t.isGetAccessorDeclaration(node) || t.isSetAccessorDeclaration(node)) {
      checkKey(node.name);
      for (const p of node.parameters) visit(p);
      if (node.body) visit(node.body);
      return;
    }
    if (t.isBindingElement(node)) {
      const inObject = t.isObjectBindingPattern(node.parent);
      const key = inObject ? node.propertyName || (t.isIdentifier(node.name) ? node.name : null) : null;
      if (node.dotDotDotToken && inObject) out.push(`${label} uses a rest element in object destructuring (refused)`);
      if (key) {
        const text = propertyNameText(key);
        if (t.isComputedPropertyName(key) || !propertyOk(text, !t.isIdentifier(key))) out.push(`${label} destructures the property "${text === null ? '(computed)' : text}" (not on the property allowlist; refused)`);
      }
      if (!t.isIdentifier(node.name)) visit(node.name);
      if (node.initializer) visit(node.initializer);
      return;
    }
    if (t.isVariableDeclaration(node)) {
      if (!t.isIdentifier(node.name)) visit(node.name);
      if (node.initializer) visit(node.initializer);
      return;
    }
    if (t.isParameter(node)) {
      if (!t.isIdentifier(node.name)) visit(node.name);
      if (node.initializer) visit(node.initializer);
      return;
    }
    if (t.isFunctionDeclaration(node) || t.isFunctionExpression(node) || t.isArrowFunction(node)) {
      for (const p of node.parameters) visit(p);
      if (node.body) visit(node.body);
      return;
    }
    if (t.isLabeledStatement(node)) return visit(node.statement);
    if (t.isBreakStatement(node) || t.isContinueStatement(node)) return;
    if (t.isAsExpression(node) || t.isNonNullExpression(node) || t.isTypeAssertionExpression(node) || (t.isSatisfiesExpression && t.isSatisfiesExpression(node))) return visit(node.expression);
    if (t.isComputedPropertyName(node)) return void out.push(`${label} uses a computed property name (refused)`);
    if ((t.isStringLiteral(node) || t.isNoSubstitutionTemplateLiteral(node)) && node.text === 'plugins' && !(t.isPropertyAssignment(node.parent) && node.parent.name === node)) {
      return void out.push(`${label} uses the string "plugins" outside an object key (refused)`);
    }
    if (t.isIdentifier(node)) return visitReference(node);
    t.forEachChild(node, visit);
  };

  /** `require('<literal>')` -> the literal; a require call of any other form -> false; not a require call -> null. */
  function requireCallSpec(expr) {
    if (!t.isCallExpression(expr) || !t.isIdentifier(expr.expression) || expr.expression.text !== 'require') return null;
    if (expr.arguments.length !== 1) return false;
    const s = stringValue(expr.arguments[0]);
    return s === null ? false : s;
  }

  function isModuleExportsAssignment(expr) {
    if (!t.isBinaryExpression(expr) || expr.operatorToken.kind !== t.SyntaxKind.EqualsToken) return false;
    const l = expr.left;
    const isME = (e) => t.isPropertyAccessExpression(e) && t.isIdentifier(e.expression) && e.expression.text === 'module' && e.name.text === 'exports';
    if (isME(l)) return true;
    return t.isPropertyAccessExpression(l) && isME(l.expression) && IDENTIFIER_LIKE.test(l.name.text) && !DANGEROUS_KEYS.has(l.name.text);
  }

  function visitRequire(spec, bindingName) {
    requires.push(spec);
    if (isLocalSpecifier(spec)) {
      // A local file is resolved and scanned by the caller; destructured names must be plain, non-dangerous names.
      if (bindingName && !t.isIdentifier(bindingName)) {
        if (!t.isObjectBindingPattern(bindingName)) return void out.push(`${label} destructures require("${spec}") with an array pattern (refused)`);
        for (const el of bindingName.elements) {
          const key = el.propertyName || el.name;
          const text = t.isIdentifier(key) ? key.text : null;
          if (el.dotDotDotToken || !text || DANGEROUS_KEYS.has(text) || !t.isIdentifier(el.name) || el.initializer) out.push(`${label} takes "${text || '(pattern)'}" from "${spec}" (refused)`);
        }
      }
      return;
    }
    if (!PLUGIN_PACKAGES.has(spec)) return void out.push(`${label} requires the package "${spec}" (only @expo/config-plugins mod functions are accepted; refused)`);
    if (!bindingName || !t.isObjectBindingPattern(bindingName)) return void out.push(`${label} requires "${spec}" without destructuring its mod functions (refused)`);
    for (const el of bindingName.elements) {
      const key = el.propertyName || el.name;
      const text = t.isIdentifier(key) ? key.text : null;
      if (text && PLUGIN_LOADING_HELPERS.has(text)) {
        out.push(`${label} takes "${text}" from "${spec}", a helper that loads or runs another plugin or a raw mod (refused)`);
      } else if (el.dotDotDotToken || !text || !ALLOWED_MOD_FUNCTIONS.has(text) || !t.isIdentifier(el.name) || el.initializer) {
        out.push(`${label} takes "${text || '(pattern)'}" from "${spec}" (only the allowlisted mod functions; refused)`);
      }
    }
  }

  function visitImport(node) {
    const spec = stringValue(node.moduleSpecifier);
    const clause = node.importClause;
    if (clause && clause.isTypeOnly) return;
    if (kind !== 'app-config') return void out.push(`${label} uses an import statement (refused in a config plugin)`);
    if (spec === null) return void out.push(`${label} imports a non-literal module (refused)`);
    if (!clause) return void out.push(`${label} imports "${spec}" for its side effects (refused)`);
    // Named imports that are all type-only are fine.
    const named = clause.namedBindings;
    const allTypeOnly = !clause.name && named && t.isNamedImports(named) && named.elements.every((e) => e.isTypeOnly);
    if (allTypeOnly) return;
    if (!isLocalSpecifier(spec) || !/\.json$/i.test(spec)) {
      return void out.push(`${label} imports "${spec}" (only type imports and local .json files are accepted; refused)`);
    }
    const v = jsonImportViolation(spec, fileName, label);
    if (v) out.push(v);
    if (clause.name) jsonBindings.add(clause.name.text);
    if (named && t.isNamespaceImport(named)) jsonBindings.add(named.name.text);
  }

  function checkKey(name) {
    if (t.isComputedPropertyName(name)) return void out.push(`${label} uses a computed property name (refused)`);
    const text = propertyNameText(name);
    if (text !== null && DANGEROUS_KEYS.has(text)) out.push(`${label} uses the object key "${text}" (refused)`);
  }

  function visitPropertyAssignment(node) {
    checkKey(node.name);
    const key = propertyNameText(node.name);
    if (key === 'plugins' && kind === 'app-config') {
      const arr = node.initializer;
      if (!t.isArrayLiteralExpression(arr)) return void out.push(`${label} plugins is not an array literal (refused)`);
      for (const el of arr.elements) {
        let specNode = el;
        if (t.isArrayLiteralExpression(el)) {
          specNode = el.elements[0];
          for (const opt of el.elements.slice(1)) visit(opt);
        }
        const spec = specNode ? stringValue(specNode) : null;
        if (spec === null) {
          out.push(`${label} plugins entry is not a string literal (refused)`);
          continue;
        }
        plugins.push(spec);
      }
      return;
    }
    if (key === 'plugins' && kind !== 'app-config') return void out.push(`${label} sets a plugins key (refused outside the app config)`);
    visit(node.initializer);
  }

  function visitReference(id) {
    const name = id.text;
    if (declared.has(name) && !RESERVED.has(name)) return;
    const p = id.parent;
    if (name === 'process') {
      // Only a plain read process.env.NAME (NAME in upper case), never written, deleted or updated.
      const env = p;
      const read = env && env.parent;
      if (!(t.isPropertyAccessExpression(env) && env.expression === id && env.name.text === 'env' && read && t.isPropertyAccessExpression(read) && read.expression === env)) {
        return void out.push(`${label} uses process other than a plain process.env.NAME read (refused)`);
      }
      if (!ENV_NAME.test(read.name.text)) return void out.push(`${label} reads process.env.${read.name.text} (only upper-case variable names; refused)`);
      if (isWriteTarget(read) || t.isParenthesizedExpression(read.parent) || t.isArrayLiteralExpression(read.parent) || t.isObjectLiteralExpression(read.parent) || t.isSpreadElement(read.parent) || t.isPropertyAssignment(read.parent) || t.isShorthandPropertyAssignment(read.parent)) {
        return void out.push(`${label} uses process.env.${read.name.text} other than as a plain read (write, delete, update or destructuring refused)`);
      }
      return;
    }
    if (VALUE_GLOBALS.has(name)) return;
    if (CALLABLE_GLOBALS.has(name) && p && (t.isCallExpression(p) || t.isNewExpression(p)) && (p.expression === id || (p.arguments || []).includes(id))) return;
    if (MEMBER_GLOBALS[name] && p && t.isPropertyAccessExpression(p) && p.expression === id && MEMBER_GLOBALS[name].has(p.name.text)) {
      if (isWriteTarget(p)) return void out.push(`${label} assigns to ${name}.${p.name.text} (refused)`);
      return;
    }
    if (NAMED_FORBIDDEN.has(name)) return void out.push(`${label} uses ${name} (refused)`);
    if (CALLABLE_GLOBALS.has(name) || MEMBER_GLOBALS[name]) return void out.push(`${label} uses ${name} other than in an accepted form (refused)`);
    out.push(`${label} uses the undeclared name "${name}" (not on the global allowlist; refused)`);
  }

  function visitPropertyAccess(node) {
    const root = chainRoot(node.expression);
    // process.env.NAME and Object.entries etc. are checked from the root identifier.
    if (t.isIdentifier(node.expression) && (node.expression.text === 'process' || MEMBER_GLOBALS[node.expression.text]) && !declared.has(node.expression.text)) {
      return visit(node.expression);
    }
    if (t.isPropertyAccessExpression(node.expression) && t.isIdentifier(node.expression.expression) && node.expression.expression.text === 'process' && !declared.has('process')) {
      visit(node.expression);
      return; // the env variable name was checked by visitReference
    }
    if (!propertyOk(node.name.text, false)) out.push(`${label} uses the property ".${node.name.text}" (not on the property allowlist; refused)`);
    if (isWriteTarget(node) && !(t.isIdentifier(root) && declared.has(root.text) && !RESERVED.has(root.text))) {
      out.push(`${label} assigns to a property of something that is not a local name (refused)`);
    }
    visit(node.expression);
  }

  function visitElementAccess(node) {
    const key = node.argumentExpression;
    const text = stringValue(key) ?? (t.isNumericLiteral(key) ? key.text : null);
    if (text === null) out.push(`${label} uses a computed member access with a non-literal key (refused)`);
    else if (!propertyOk(text, !IDENTIFIER_LIKE.test(text) || t.isNumericLiteral(key))) out.push(`${label} uses the key ['${text}'] (not on the property allowlist; refused)`);
    const root = chainRoot(node.expression);
    if (isWriteTarget(node) && !(t.isIdentifier(root) && declared.has(root.text) && !RESERVED.has(root.text))) {
      out.push(`${label} assigns to a property of something that is not a local name (refused)`);
    }
    visit(node.expression);
  }

  function visitCall(node) {
    const callee = node.expression;
    const okCallee = t.isIdentifier(callee) || t.isPropertyAccessExpression(callee);
    if (!okCallee) out.push(`${label} calls an expression that is not a name or an allowlisted member (refused)`);
    if (t.isIdentifier(callee) && (callee.text === 'require' || callee.text === 'module')) {
      out.push(`${label} uses ${callee.text} other than in an accepted top-level form (refused)`);
    } else {
      visit(callee);
    }
    for (const a of node.arguments || []) visit(a);
  }

  function visitAssignment(node) {
    const l = node.left;
    if (t.isIdentifier(l)) {
      if (!declared.has(l.text) || RESERVED.has(l.text)) out.push(`${label} assigns to "${l.text}", which is not a local name (refused)`);
    } else if (t.isPropertyAccessExpression(l) || t.isElementAccessExpression(l)) {
      visit(l);
    } else {
      out.push(`${label} uses a destructuring or parenthesized assignment target (refused)`);
      visit(l);
    }
    visit(node.right);
  }

  visit(sf);
  return { violations: out, plugins, requires };
}

/** Resolve a local plugin or required file the way Node does, from `fromFile`. */
function resolveLocal(spec, fromFile) {
  return nodeResolve(spec, fromFile);
}

/**
 * Scan a local module file (a config plugin or a file it requires) and, recursively, every local file it requires.
 * `seen` prevents cycles.
 */
function scanModuleFile(file, root, seen, out, labelSpec) {
  if (seen.has(file)) return;
  seen.add(file);
  let realRoot = root;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    realRoot = root;
  }
  const label = `config plugin ${labelSpec} (${path.relative(realRoot, file) || file})`;
  const ext = path.extname(file).toLowerCase();
  if (ext === '.json') {
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      out.push(`${label} is not valid JSON (refused)`);
    }
    return;
  }
  if (!CODE_EXTENSIONS.has(ext)) return void out.push(`${label} resolves to a ${ext || 'extension-less'} file, which the scan cannot accept (refused)`);
  let st;
  try {
    st = fs.lstatSync(file);
  } catch {
    return void out.push(`${label} cannot be read (refused)`);
  }
  if (!st.isFile()) return void out.push(`${label} is not a regular file (refused)`);
  const r = scanSource(fs.readFileSync(file, 'utf8'), { fileName: file, kind: 'module', label });
  out.push(...r.violations);
  for (const spec of r.requires) {
    if (!isLocalSpecifier(spec)) continue;
    if (/\.json$/i.test(spec)) {
      const v = jsonImportViolation(spec, file, label);
      if (v) out.push(v);
      continue;
    }
    const resolved = resolveLocal(spec, file);
    if (!resolved) {
      out.push(`${label} requires "${spec}", which does not resolve (refused)`);
      continue;
    }
    scanModuleFile(resolved, root, seen, out, `${labelSpec} -> ${spec}`);
  }
}

/** Plugins named in the app config: resolve each like Expo/Node and scan every one that is not a node_modules package. */
function scanPluginSpecs(specs, root, out, seen) {
  const from = path.join(root, 'app.config.ts');
  const nodeModules = (() => {
    try {
      return fs.realpathSync(path.join(root, 'node_modules')) + path.sep;
    } catch {
      return path.join(root, 'node_modules') + path.sep;
    }
  })();
  for (const spec of specs) {
    if (isLocalSpecifier(spec)) {
      const resolved = resolveLocal(spec, from);
      if (!resolved) {
        out.push(`config plugin "${spec}" does not resolve to a file (refused)`);
        continue;
      }
      scanModuleFile(resolved, root, seen, out, `"${spec}"`);
      // Expo also looks for app.plugin.js in a plugin directory.
      const dirPlugin = path.join(path.resolve(root, spec), 'app.plugin.js');
      if (fs.existsSync(dirPlugin)) scanModuleFile(fs.realpathSync(dirPlugin), root, seen, out, `"${spec}/app.plugin.js"`);
      continue;
    }
    // A package name: trusted only when it resolves inside node_modules (or not at all, then Expo itself fails).
    for (const candidate of [`${spec}/app.plugin.js`, spec]) {
      const resolved = resolveLocal(candidate, from);
      if (resolved && !resolved.startsWith(nodeModules)) {
        scanModuleFile(resolved, root, seen, out, `"${candidate}"`);
        break;
      }
      if (resolved) break;
    }
  }
}

/**
 * The scan of an app config source (and of every local plugin it names, resolved from `root`).
 * fileName is used to resolve JSON imports and as the parse mode (.ts or .js).
 */
function scanAppConfig(src, { root, fileName = path.join(root, 'app.config.ts'), pluginSeen = new Set() } = {}) {
  const out = [];
  if (!String(src).trim()) return out;
  const r = scanSource(src, { fileName, kind: 'app-config', label: 'app config' });
  out.push(...r.violations);
  scanPluginSpecs(r.plugins, root, out, pluginSeen);
  return out;
}

/** The scan of a plugin given as source (the findChannelViolations pluginSources API). */
function scanPluginSource(content, { root, name }) {
  const out = [];
  const fileName = path.join(root, `${String(name).replace(/^\.\//, '')}${/\.(c?js|ts)$/.test(name) ? '' : '.js'}`);
  const label = `config plugin ${name}`;
  const r = scanSource(String(content), { fileName, kind: 'module', label });
  out.push(...r.violations);
  const seen = new Set();
  for (const spec of r.requires) {
    if (!isLocalSpecifier(spec)) continue;
    if (/\.json$/i.test(spec)) {
      const v = jsonImportViolation(spec, fileName, label);
      if (v) out.push(v);
      continue;
    }
    const resolved = resolveLocal(spec, fileName);
    if (!resolved) out.push(`${label} requires "${spec}", which does not resolve (refused)`);
    else scanModuleFile(resolved, root, seen, out, `${name} -> ${spec}`);
  }
  return out;
}

/** app.json: plugins listed there are scanned too. */
function scanAppJson(raw, root, seen) {
  const out = [];
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return [`app.json is not valid JSON (${e.message}) (refused)`];
  }
  const lists = [data && data.plugins, data && data.expo && data.expo.plugins].filter((x) => x !== undefined);
  const specs = [];
  for (const list of lists) {
    if (!Array.isArray(list)) {
      out.push('app.json plugins is not an array (refused)');
      continue;
    }
    for (const el of list) {
      const spec = Array.isArray(el) ? el[0] : el;
      if (typeof spec !== 'string') out.push('app.json plugins entry is not a string (refused)');
      else specs.push(spec);
    }
  }
  scanPluginSpecs(specs, root, out, seen);
  return out;
}

/**
 * ISL fix r5 (B-R5-D4): babel.config.js is evaluated inside the Metro process. The only form accepted is
 *   module.exports = function (api) { api.cache(true); return { presets: [...], plugins: [...] }; };
 * (or an arrow function), where the returned object is a pure literal (strings, numbers, booleans, null, arrays, objects
 * with plain keys; no computed key, spread, call, name or template with substitutions) with only the keys presets,
 * plugins, ignore, only, compact, comments, sourceMaps (env and overrides are refused: nested presets and plugins are not
 * scanned); and no preset or plugin is a local file (a local Babel plugin would run unscanned code in Metro). Anything
 * else is refused.
 */
const BABEL_KEYS = new Set(['presets', 'plugins', 'env', 'overrides', 'ignore', 'only', 'compact', 'comments', 'sourceMaps']);
function scanBabelConfig(src, label = 'babel.config.js') {
  const t = ts();
  const out = [];
  let sf;
  try {
    sf = t.createSourceFile('babel.config.js', String(src), t.ScriptTarget.Latest, true, t.ScriptKind.JS);
  } catch (e) {
    return [`${label} cannot be parsed (${e && e.message}) (refused)`];
  }
  if ((sf.parseDiagnostics || []).length) return [`${label} has a syntax error the scan cannot accept (refused)`];
  const stmts = sf.statements;
  const isME = (e) => t.isPropertyAccessExpression(e) && t.isIdentifier(e.expression) && e.expression.text === 'module' && e.name.text === 'exports';
  if (stmts.length !== 1 || !t.isExpressionStatement(stmts[0]) || !t.isBinaryExpression(stmts[0].expression) ||
      stmts[0].expression.operatorToken.kind !== t.SyntaxKind.EqualsToken || !isME(stmts[0].expression.left)) {
    return [`${label} must be exactly one statement, module.exports = function (api) { ... } (refused)`];
  }
  const fn = stmts[0].expression.right;
  if (!(t.isFunctionExpression(fn) || t.isArrowFunction(fn)) || fn.parameters.length > 1 || (fn.parameters[0] && !t.isIdentifier(fn.parameters[0].name)) ||
      fn.asteriskToken || (fn.modifiers && fn.modifiers.length)) {
    return [`${label} must export a plain function of one parameter (refused)`];
  }
  const api = fn.parameters[0] ? fn.parameters[0].name.text : null;
  let ret = null;
  if (t.isBlock(fn.body)) {
    const body = fn.body.statements;
    let i = 0;
    const isCacheCall = (st) => api && t.isExpressionStatement(st) && t.isCallExpression(st.expression) && t.isPropertyAccessExpression(st.expression.expression) &&
      t.isIdentifier(st.expression.expression.expression) && st.expression.expression.expression.text === api && st.expression.expression.name.text === 'cache' &&
      st.expression.arguments.length === 1 && (st.expression.arguments[0].kind === t.SyntaxKind.TrueKeyword || st.expression.arguments[0].kind === t.SyntaxKind.FalseKeyword);
    if (body[i] && isCacheCall(body[i])) i++;
    if (!(body.length === i + 1 && t.isReturnStatement(body[i]) && body[i].expression)) return [`${label}: the function may only call ${api || 'api'}.cache(true|false) and return an object literal (refused)`];
    ret = body[i].expression;
  } else {
    ret = fn.body;
  }
  while (t.isParenthesizedExpression(ret)) ret = ret.expression;
  if (!t.isObjectLiteralExpression(ret)) return [`${label} must return an object literal (refused)`];
  const literal = (n, where) => {
    if (t.isStringLiteral(n) || t.isNoSubstitutionTemplateLiteral(n) || t.isNumericLiteral(n) || n.kind === t.SyntaxKind.TrueKeyword || n.kind === t.SyntaxKind.FalseKeyword || n.kind === t.SyntaxKind.NullKeyword) return;
    if (t.isPrefixUnaryExpression(n) && n.operator === t.SyntaxKind.MinusToken && t.isNumericLiteral(n.operand)) return;
    if (t.isArrayLiteralExpression(n)) return n.elements.forEach((e) => literal(e, where));
    if (t.isObjectLiteralExpression(n)) {
      for (const p of n.properties) {
        if (!t.isPropertyAssignment(p) || t.isComputedPropertyName(p.name)) {
          out.push(`${label}: ${where} has a computed, shorthand, spread or method property (refused)`);
          continue;
        }
        const key = propertyNameText(p.name);
        if (key === null || DANGEROUS_KEYS.has(key)) out.push(`${label}: ${where} uses the key ${JSON.stringify(key)} (refused)`);
        literal(p.initializer, where);
      }
      return;
    }
    out.push(`${label}: ${where} contains code, not a literal (refused)`);
  };
  const entries = (n, key) => {
    if (!t.isArrayLiteralExpression(n)) return void out.push(`${label}: ${key} is not an array literal (refused)`);
    for (const el of n.elements) {
      const spec = t.isArrayLiteralExpression(el) ? el.elements[0] : el;
      const name = spec ? stringValue(spec) : null;
      if (name === null) out.push(`${label}: a ${key} entry is not a string literal (refused)`);
      else if (isLocalSpecifier(name) || path.isAbsolute(name)) out.push(`${label}: ${key} entry "${name}" is a local file, which would run unscanned code in Metro (refused)`);
      if (t.isArrayLiteralExpression(el)) el.elements.slice(1).forEach((o) => literal(o, `${key} options`));
    }
  };
  for (const p of ret.properties) {
    if (!t.isPropertyAssignment(p) || t.isComputedPropertyName(p.name)) {
      out.push(`${label}: the returned object has a computed, shorthand, spread or method property (refused)`);
      continue;
    }
    const key = propertyNameText(p.name);
    if (!BABEL_KEYS.has(key)) {
      out.push(`${label}: the key ${JSON.stringify(key)} is not accepted (refused)`);
      continue;
    }
    if (key === 'presets' || key === 'plugins') entries(p.initializer, key);
    else if (key === 'env' || key === 'overrides') out.push(`${label}: ${key} is not accepted (refused: nested presets and plugins are not scanned)`);
    else literal(p.initializer, key);
  }
  return out;
}

module.exports = {
  scanBabelConfig,
  scanSource,
  scanAppConfig,
  scanPluginSource,
  scanAppJson,
  scanPluginSpecs,
  jsonImportViolation,
  PROPERTY_ALLOWLIST,
};
