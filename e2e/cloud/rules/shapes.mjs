// The shape of every answer the app reads, taken from the app's own types: each `http.get<T>(url)`,
// `http.post<T>(url)` and `safeHttpResource<T>(() => url)` in `src/app` says what comes back from which address. A new endpoint has a shape from its
// first day, and nobody keeps a table by hand.
import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const ts = createRequire(import.meta.url)('typescript');
const READERS = { get: 'GET', httpResource: 'GET', safeHttpResource: 'GET', post: 'POST', put: 'PUT', patch: 'PATCH', delete: 'DELETE' };
const DEPTH = 9;

/** `{ reads: [{ method: 'GET', pattern: '/api/families/*', at, shape }], defs }`. Kept in the file `cache` until a source file changes. */
export function readShapes(root, cache) {
  // With `/` everywhere: TypeScript names its files that way on Windows too.
  const files = globSync('src/app/**/*.ts', { cwd: root }).filter((f) => !f.endsWith('.spec.ts')).map((f) => join(root, f).replaceAll('\\', '/')).sort();
  const hash = createHash('sha256').update(readFileSync(new URL(import.meta.url)));
  for (const f of files) hash.update(f).update(readFileSync(f));
  const key = hash.digest('hex');
  if (existsSync(cache)) {
    const kept = JSON.parse(readFileSync(cache, 'utf8'));
    if (kept.key === key) return kept;
  }
  const found = { key, ...collect(root.replaceAll('\\', '/'), files), dates: datesIn(root) };
  mkdirSync(join(cache, '..'), { recursive: true });
  writeFileSync(cache, JSON.stringify(found));
  return found;
}

/** The names of the fields the app shows as dates: the types only say `string`. */
function datesIn(root) {
  const names = new Set();
  const shown = /(?:formatDateOnly|formatInstantCairo|formatMonth|formatDayMonth|cairoDateOf|daysAgo)\(([^()]{1,60})|<ams-date [^>]*?\[value\]="([^"]+)"/g;
  for (const f of globSync('src/app/**/*.{ts,html}', { cwd: root })) {
    for (const [, called, bound] of readFileSync(join(root, f), 'utf8').matchAll(shown)) {
      const field = (called ?? bound).split(',')[0].match(/\.(\w+)$/)?.[1];
      if (field && !/^(value|number|text|label)$/.test(field)) names.add(field);
    }
  }
  return [...names];
}

function collect(root, files) {
  const config = ts.parseConfigFileTextToJson('tsconfig.json', readFileSync(join(root, 'tsconfig.json'), 'utf8')).config.compilerOptions;
  const { options } = ts.convertCompilerOptionsFromJson({ ...config, strict: true, noEmit: true, types: [] }, root);
  const program = ts.createProgram(files, options);
  const checker = program.getTypeChecker();
  const own = new Set(files);
  const reads = [];
  const noAddress = [];
  const defs = {};
  const callee = (node) => (ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression);

  /** What a function's parameters were given at the call being read: a parameter's symbol -> the caller's expression. */
  const given = new Map();

  /** The addresses an expression can give; the part that is known only when the app runs is `*`. */
  const addresses = (node, seen = 0) => {
    if (!node || seen > 12) return [];
    const next = (n) => addresses(n, seen + 1);
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isTemplateExpression(node)) {
      return node.templateSpans.reduce(
        (heads, span) => heads.flatMap((h) => pieces(span.expression, seen + 1).map((p) => h + p + span.literal.text)),
        [node.head.text],
      );
    }
    if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return [...next(node.left), ...next(node.right)];
      return next(node.left).flatMap((l) => pieces(node.right, seen + 1).map((r) => l + r));
    }
    if (ts.isConditionalExpression(node)) return [...next(node.whenTrue), ...next(node.whenFalse)];
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return next(node.expression);
    if (ts.isFunctionLike(node)) return returned(node, seen);
    if (ts.isObjectLiteralExpression(node)) {
      const url = node.properties.find((p) => p.name?.getText() === 'url');
      if (!url) return [];
      return ts.isShorthandPropertyAssignment(url) ? declared(checker.getShorthandAssignmentValueSymbol(url), seen) : next(url.initializer);
    }
    if (ts.isCallExpression(node)) {
      const fn = declaration(checker.getSymbolAtLocation(callee(node)));
      return fn && ts.isFunctionLike(fn) ? calledWith(fn, node, () => returned(fn, seen)) : declared(checker.getSymbolAtLocation(callee(node)), seen);
    }
    if (ts.isElementAccessExpression(node)) {
      const table = declaration(checker.getSymbolAtLocation(node.expression))?.initializer;
      return table && ts.isObjectLiteralExpression(table) ? table.properties.flatMap((p) => next(p.initializer)) : [];
    }
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) return declared(checker.getSymbolAtLocation(node), seen);
    return [];
  };

  const returned = (fn, seen) => {
    if (!fn.body) return [];
    if (!ts.isBlock(fn.body)) return addresses(fn.body, seen + 1);
    const out = [];
    const look = (n) => {
      if (ts.isReturnStatement(n)) out.push(...addresses(n.expression, seen + 1));
      else if (!ts.isFunctionLike(n)) ts.forEachChild(n, look);
    };
    ts.forEachChild(fn.body, look);
    return out;
  };

  /** The app's own declaration of a symbol. */
  const declaration = (symbol) => {
    const real = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    const d = real?.valueDeclaration;
    return d && own.has(d.getSourceFile().fileName) ? d : null;
  };

  /** Runs `read` inside `fn` as this call gives it its parameters. */
  const calledWith = (fn, call, read) => {
    const mine = fn.parameters.map((p, i) => [checker.getSymbolAtLocation(p.name), call.arguments[i]]).filter(([s, a]) => s && a && !given.has(s));
    for (const [s, a] of mine) given.set(s, a);
    const out = read();
    for (const [s] of mine) given.delete(s);
    return out;
  };

  const declared = (symbol, seen) => {
    if (given.has(symbol)) return addresses(given.get(symbol), seen + 1);
    const d = declaration(symbol);
    if (!d) return [];
    if (ts.isFunctionLike(d)) return returned(d, seen);
    const init = d.initializer;
    if (init && ts.isCallExpression(init) && /^(computed|signal)$/.test(init.expression.getText())) return addresses(init.arguments[0], seen + 1);
    return init ? addresses(init, seen + 1) : [];
  };

  const pieces = (node, seen) => {
    const known = addresses(node, seen).filter(Boolean);
    if (known.length) return known;
    const t = checker.getTypeAtLocation(node);
    if (t.isStringLiteral()) return [t.value];
    return t.isUnion() && t.types.every((x) => x.isStringLiteral()) ? t.types.map((x) => x.value) : ['*'];
  };

  const EMPTY = ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void | ts.TypeFlags.Never;
  const shape = (type, depth, place) => {
    const f = type.flags;
    if (f & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter) || depth > DEPTH) return { k: 'any' };
    if (type.isStringLiteral() || type.isNumberLiteral()) return { k: 'one', of: [type.value] };
    if (f & ts.TypeFlags.StringLike) return { k: 'string' };
    if (f & ts.TypeFlags.NumberLike) return { k: 'number' };
    if (f & ts.TypeFlags.BooleanLiteral) return { k: 'one', of: [checker.typeToString(type) === 'true'] };
    if (f & ts.TypeFlags.Boolean) return { k: 'boolean' };
    if (f & EMPTY) return { k: 'null' };
    if (type.isUnion()) {
      const some = type.types.filter((t) => !(t.flags & EMPTY));
      const empty = some.length < type.types.length ? { empty: true } : {};
      if (some.every((t) => t.isStringLiteral() || t.isNumberLiteral())) return { k: 'one', of: some.map((t) => t.value), ...empty };
      if (some.every((t) => t.flags & ts.TypeFlags.BooleanLiteral)) return { k: 'boolean', ...empty };
      return { ...shape(some[0], depth, place), ...empty };
    }
    if (checker.isTupleType(type)) return { k: 'tuple', of: checker.getTypeArguments(type).map((t) => shape(t, depth + 1, place)) };
    if (checker.isArrayType(type)) return { k: 'list', of: shape(checker.getTypeArguments(type)[0], depth, place) };
    const id = String(type.id);
    if (id in defs) return { k: 'ref', id };
    defs[id] = { name: type.aliasSymbol?.name ?? type.symbol?.name ?? '', props: {} };
    for (const p of checker.getPropertiesOfType(type)) {
      const t = checker.getTypeOfSymbolAtLocation(p, place);
      if (p.name.startsWith('__@') || t.getCallSignatures().length) continue;
      const s = shape(t, depth + 1, place);
      defs[id].props[p.name] = p.flags & ts.SymbolFlags.Optional ? { ...s, empty: true } : s;
    }
    const index = type.getStringIndexType();
    if (index) defs[id].map = shape(index, depth + 1, place);
    return { k: 'ref', id };
  };

  const place = (node) => {
    const source = node.getSourceFile();
    return `${source.fileName.slice(root.length + 1)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  };
  const apiOnly = (list) => [...new Set(list.map((a) => a.split('?')[0]))].filter((a) => a.startsWith('/api/'));
  const calls = [];
  for (const file of files) {
    const visit = (node) => {
      if (ts.isCallExpression(node)) calls.push(node);
      ts.forEachChild(node, visit);
    };
    visit(program.getSourceFile(file));
  }

  // A generic function of the app that reads for its callers (`page<T>(url)`): each call to it is a read.
  const helpers = new Map();
  for (const call of calls) {
    if (!call.typeArguments?.length || !(callee(call).getText() in READERS)) continue;
    const answer = call.typeArguments[0];
    const fn = ts.findAncestor(call, (n) => ts.isFunctionLike(n) && n.typeParameters?.length === 1 && new RegExp(`\\b${n.typeParameters[0].name.text}\\b`).test(answer.getText()));
    if (fn) helpers.set(fn, call);
    const urls = apiOnly(addresses(call.arguments[0]));
    if (!fn && !urls.length) noAddress.push(place(call));
    if (fn || !urls.length) continue;
    const s = shape(checker.getTypeFromTypeNode(answer), 0, call);
    for (const pattern of urls) reads.push({ method: READERS[callee(call).getText()], pattern, at: place(call), shape: s });
  }
  for (const call of calls) {
    const fn = declaration(checker.getSymbolAtLocation(callee(call)));
    const read = fn && helpers.get(fn);
    if (!read) continue;
    const urls = apiOnly(calledWith(fn, call, () => addresses(read.arguments[0])));
    if (!urls.length) noAddress.push(place(call));
    const s = urls.length ? answerOf(call, read) : null;
    for (const pattern of urls) reads.push({ method: READERS[callee(read).getText()], pattern, at: place(call), shape: s });
  }

  // The reports of the kitchen and of the finance are read as `unknown`; the registry of each says what comes: a report of rows (`columns`) in the type
  // its columns take, any other in the type its functions read `data as`.
  for (const [file, route, base] of [['features/kitchen/reports/report-registry.ts', 'route', '/api/kitchen/reports/'], ['features/finance/reports/finance-report-registry.ts', 'path', '/api/finance/reports/']]) {
    const at = files.find((f) => f.endsWith(file));
    if (!at) throw new Error(`the registry of the reports is gone: ${file} (rules/shapes.mjs)`);
    const property = (node, name) => node.properties.find((p) => p.name?.getText() === name)?.initializer;
    const first = (node, is) => { let found = null; const look = (n) => { found ??= is(n); if (!found) ts.forEachChild(n, look); }; look(node); return found; };
    const visit = (node) => {
      const path = ts.isObjectLiteralExpression(node) && property(node, 'key') && property(node, route);
      if (!path || !ts.isStringLiteralLike(path)) return ts.forEachChild(node, visit);
      const columns = property(node, 'columns');
      const row = columns && first(columns, (n) => (ts.isParameter(n) && n.type ? n.type : null));
      const whole = !columns && first(node, (n) => (ts.isAsExpression(n) && n.expression.getText() === 'data' ? n.type : null));
      if (row || whole) reads.push({ method: 'GET', pattern: base + path.text, at: place(node), shape: row ? { k: 'list', of: shape(checker.getTypeFromTypeNode(row), 0, node) } : shape(checker.getTypeFromTypeNode(whole), 0, node) });
    };
    visit(program.getSourceFile(at));
  }

  /** What a helper's call reads: its own type argument, or the `items` of the page it returns. */
  function answerOf(call, read) {
    const list = /\[\]$|ReadonlyArray/.test(read.typeArguments[0].getText());
    const wrap = (s) => (list ? { k: 'list', of: s } : s);
    if (call.typeArguments?.length) return wrap(shape(checker.getTypeFromTypeNode(call.typeArguments[0]), 0, call));
    const page = checker.getTypeArguments(checker.getTypeAtLocation(call))[0];
    const items = page && checker.getPropertyOfType(page, 'items');
    return items ? shape(checker.getTypeOfSymbolAtLocation(items, call), 0, call) : { k: 'any' };
  }
  return { reads, defs, noAddress };
}
