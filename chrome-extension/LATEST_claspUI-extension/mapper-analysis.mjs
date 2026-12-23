import { Language, Parser } from './mapper-vendor/tree-sitter.mjs';

const vendor = new URL('./mapper-vendor/', import.meta.url);
const grammars = {
  '.js':'javascript', '.mjs':'javascript', '.cjs':'javascript', '.jsx':'javascript', '.gs':'javascript',
  '.ts':'typescript', '.mts':'typescript', '.cts':'typescript', '.tsx':'tsx', '.html':'html', '.htm':'html',
  '.css':'css', '.py':'python', '.go':'go', '.java':'java', '.c':'c', '.h':'c', '.cc':'cpp', '.cpp':'cpp',
  '.cxx':'cpp', '.hpp':'cpp', '.rs':'rust', '.cs':'c_sharp', '.rb':'ruby', '.php':'php', '.kt':'kotlin',
  '.kts':'kotlin', '.swift':'swift', '.sh':'bash', '.bash':'bash', '.sql':'sql', '.lua':'lua', '.dart':'dart',
  '.json':'json'
};

const callable = new Set([
  'function_declaration','generator_function_declaration','function_definition','function_item','method_definition',
  'method_declaration','constructor_declaration','local_function_statement','function_statement','method',
  'singleton_method','function_definition_statement','function_signature','function_declaration_statement',
  'method_signature','getter_declaration','setter_declaration'
]);
const typeNodes = new Set([
  'class_declaration','class_definition','class_specifier','class','interface_declaration','type_alias_declaration',
  'struct_item','struct_specifier','struct_declaration','record_declaration','enum_item','enum_declaration',
  'protocol_declaration','trait_item','type_spec','object_declaration','mixin_declaration'
]);
const declarations = new Set(['variable_declarator','const_item','static_item','property_declaration','lexical_declaration',
  'var_spec','const_spec','assignment','local_variable_declaration','rule_set','create_table','create_view']);
const calls = new Set(['call_expression','call','invocation_expression','method_invocation','function_call',
  'function_call_expression','member_call_expression','scoped_call_expression','call_suffix','command','method_call']);
const imports = new Set(['import_statement','import_declaration','import_from_statement','import_header',
  'using_directive','use_declaration','namespace_use_declaration','import_directive','preproc_include','import_rule','import_spec']);
const googleServices = new Set([
  'SpreadsheetApp','DocumentApp','DriveApp','GmailApp','MailApp','CalendarApp','UrlFetchApp','PropertiesService',
  'ScriptApp','HtmlService','ContentService','Utilities','LockService','CacheService','FormApp','SlidesApp',
  'Jdbc','AdminDirectory','Analytics','BigQuery','Drive','Sheets'
]);
const gasEntries = new Set(['doGet','doPost','onOpen','onEdit','onInstall','onSelectionChange']);
const codeExtensions = ['.ts','.tsx','.js','.jsx','.mjs','.cjs','.json','.py','.rb','.php'];
const LIMIT = 4000;
const MAX_RELATIONS = 12000;
const MAX_UNRESOLVED = 2500;

let ready;
const languages = new Map();

function loadGrammar(name) {
  ready ??= Parser.init({ locateFile: filename => new URL(filename, vendor).href });
  if (!languages.has(name)) {
    const url = new URL('tree-sitter-' + name + '.wasm.gz', vendor);
    languages.set(name, ready.then(async () => {
      let stream;
      if (url.protocol === 'file:' && typeof process !== 'undefined') {
        const { readFile } = await import('node:fs/promises');
        stream = new Blob([await readFile(url)]).stream();
      } else {
        const response = await fetch(url);
        if (!response.ok || !response.body) throw new Error('Could not load grammar ' + name);
        stream = response.body;
      }
      const bytes = await new Response(stream.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      return Language.load(new Uint8Array(bytes));
    }));
  }
  return languages.get(name);
}

const field = (node, name) => node.childForFieldName(name);
const lineOf = node => node.startPosition.row + 1;
const clean = text => text?.trim().replace(/\s+/g, ' ').slice(0, 100);
const lastPart = name => name.split(/[./:\\]/).pop();
const kindIsCallable = symbol => symbol.kind === 'function' || symbol.kind === 'method';
const jsLike = name => ['javascript','typescript','tsx'].includes(name);
const quoted = text => text?.match(/['"]([^'"\r\n]+)['"]/)?.[1];

function declName(node) {
  let name = field(node,'name') || field(node,'left');
  let declarator = field(node,'declarator');
  while (!name && declarator) {
    if (['identifier','field_identifier','type_identifier'].includes(declarator.type)) name = declarator;
    else declarator = field(declarator,'declarator');
  }
  return name || node.namedChildren.find(child => ['identifier','field_identifier','type_identifier',
    'simple_identifier','constant','property_identifier','name','word'].includes(child.type));
}

function containsNamingChoice(node) {
  return ['identifier','field_identifier','type_identifier','simple_identifier','constant','property_identifier','name','word','variable_name'].includes(node?.type);
}

function externalKey(kind, name) { return kind + ':' + name; }
function asUrl(text) {
  try {
    const url = new URL(text.startsWith('//') ? 'https:' + text : text);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    // Display source targets without copying query credentials or URL userinfo.
    return url.origin + (url.pathname === '/' ? '' : url.pathname);
  } catch { return null; }
}

function fileRecord(file) {
  return { id: 'file:' + file.path, path: file.path, name: file.path.split('/').pop(), kind:'file', file: file.path,
    line: 1, url: file.url, omitted: file.omitted, symbols: [], coverage: 'inventory' };
}

function pathOfImport(from, target, byPath) {
  if (!target?.startsWith('.')) return null;
  const parts = from.split('/').slice(0,-1);
  for (const segment of target.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(segment);
  }
  const location = parts.join('/');
  const translated = /\.(?:jsx?|mjs|cjs)$/.test(location) ?
    ['.ts','.tsx','.mts','.cts'].map(extension => location.replace(/\.[^.]+$/,extension)) : [];
  const possibilities = [location, ...translated, ...codeExtensions.map(ext => location + ext),
    ...codeExtensions.map(ext => location + '/index' + ext)];
  return possibilities.find(candidate => byPath.has(candidate)) || null;
}

function pickCallable(node, parent) {
  const name = clean(declName(node)?.text);
  if (!name) return null;
  return { name, kind: node.type.includes('method') || node.type.includes('constructor') ||
    parent?.kind === 'class' ? 'method' : 'function' };
}

function buildSymbol(node, parent, grammar) {
  if (callable.has(node.type)) return pickCallable(node,parent);
  if (typeNodes.has(node.type)) {
    const name = clean(declName(node)?.text);
    return name && { name, kind: 'class' };
  }
  if (node.type === 'rule_set') {
    const name = clean(node.namedChildren.find(child => child.type === 'selectors')?.text);
    return name && { name, kind:'selector' };
  }
  if (!declarations.has(node.type) || node.type === 'lexical_declaration') return null;
  const object = node.namedChildren.find(child => child.type === 'object_reference');
  const nameNode = declName(node) || (object ? field(object,'name') : null);
  if (!containsNamingChoice(nameNode)) return null;
  const name = clean(nameNode.text);
  const value = field(node,'value') || field(node,'right');
  const closure = value && ['arrow_function','function_expression','function','lambda'].includes(value.type);
  if (grammar === 'python' && node.type === 'assignment' && parent) return null;
  return name && { name, kind: closure ? 'function' : node.type.startsWith('create_') ? 'declaration' : 'variable',
    body: closure ? value : undefined };
}

function leadingComment(node) {
  const previous = node.previousNamedSibling || node.parent?.previousNamedSibling;
  if (!previous?.type.includes('comment') || node.startPosition.row - previous.endPosition.row > 1) return '';
  return clean(previous.text.replace(/^\s*(?:\/\*+|\/+|#)\s*/, '').replace(/\*+\/\s*$/, '').replace(/\s+\*\s+/g,' '));
}

function parameterNames(parameters) {
  if (!parameters) return [];
  const result = [];
  const add = node => {
    if (!node) return;
    if (['identifier','shorthand_property_identifier_pattern'].includes(node.type)) {result.push(node.text);return;}
    const pattern = field(node,'pattern') || field(node,'left') || field(node,'value');
    if (pattern) add(pattern);
    else if (['formal_parameters','array_pattern','object_pattern','rest_pattern'].includes(node.type)) {
      for (const child of node.namedChildren) add(child);
    }
  };
  add(parameters);
  return result;
}

function htmlAttribute(tag,name) {
  const attribute = tag?.namedChildren.find(child => child.type === 'attribute' && child.namedChildren[0]?.text.toLowerCase() === name);
  return attribute?.text.split('=').slice(1).join('=').trim().replace(/^['"]|['"]$/g,'');
}

function collect(root, grammar, file, state, options = {}) {
  const stack = [{ node: root, parent: null }];
  let visited = 0;
  const lineOffset = options.lineOffset || 0;
  while (stack.length && visited++ < 120000) {
    const { node, parent } = stack.pop();
    if (node.isError || node.type.includes('comment')) continue;
    const line = lineOf(node) + lineOffset;
    const declaration = buildSymbol(node, parent, grammar);
    let owner = parent;
    if (grammar === 'dart' && node.type === 'function_body' && node.previousNamedSibling?.type === 'function_signature') {
      const previous = state.symbols[Number(file.symbols.at(-1)?.split(':')[1])];
      if (previous?.name === declName(node.previousNamedSibling)?.text) owner = previous;
    }
    if (declaration && state.symbols.length < LIMIT) {
      const { name, kind, body = node } = declaration;
      const exported = Boolean(node.parent?.type === 'export_statement' || node.parent?.parent?.type === 'export_statement');
      const entry = (kind === 'function' || kind === 'method') && (['main','Main'].includes(name) || ((state.isAppsScript || file.path.endsWith('.gs')) && gasEntries.has(name)) ||
        (exported && /^[A-Z]/.test(name) && jsLike(grammar)));
      const parameterNode = field(body,'parameters') || field(body,'parameter');
      const parameters = clean(parameterNode?.text);
      const returns = clean((field(body,'return_type') || field(body,'return_type_annotation'))?.text);
      const endLine = Math.max(line, node.endPosition.row + lineOffset + (node.endPosition.column > 0 ? 1 : 0));
      const symbol = { id: 'symbol:' + state.symbols.length, file: file.path, name, kind, line, endLine,
        parent: parent?.id, parameters, returns, note: leadingComment(node), entry, exported,
        parameterNames: jsLike(grammar) ? parameterNames(parameterNode) : [],
        routeFactory: jsLike(grammar) && /^(?:express(?:\.Router)?|Router|fastify)\s*\(/.test(field(node,'value')?.text || ''),
        defaultExport: exported && /^export\s+default\b/.test(node.parent?.type === 'export_statement' ? node.parent.text : node.parent?.parent?.text || '') };
      file.symbols.push(symbol.id);
      state.symbols.push(symbol);
      if (kind === 'function' || kind === 'method' || kind === 'class') owner = symbol;
    }
    if (state.evidence.length >= MAX_RELATIONS) {
      file.coverage = 'partial';
    } else if (imports.has(node.type)) {
      const target = field(node,'source')?.text || (node.type === 'import_spec' ? field(node,'path')?.text :
        grammar === 'go' && node.type === 'import_declaration' ? null : quoted(node.text));
      if (target && target.length <= 250) state.evidence.push({ kind:'import', file: file.path, from: owner?.id || file.id,
        line, target: target.replace(/^['"]|['"]$/g,''), statement: node.text.slice(0,1000), relativeInclude: node.type === 'preproc_include' && /["']/.test(node.text), grammar });
      else if (node.type === 'import_statement' || node.type === 'using_directive' || node.type === 'use_declaration') {
        const targetName = clean(field(node,'name')?.text || node.namedChildren[0]?.text);
        if (targetName) state.evidence.push({ kind:'import', file:file.path, from:owner?.id || file.id, line, target:targetName, grammar });
      }
    } else if (grammar === 'sql' && node.type === 'relation') {
      const relation = node.namedChildren.find(child => child.type === 'object_reference');
      const target = relation && field(relation,'name')?.text;
      if (target) state.evidence.push({ kind:'sql-read', file:file.path, from:owner?.id || file.id,line,target,grammar });
    } else if (grammar === 'dart' && node.type === 'expression_statement' &&
        node.namedChildren[0]?.type === 'identifier' && node.namedChildren[1]?.namedChildren[0]?.type === 'argument_part') {
      state.evidence.push({ kind:'call', file:file.path, from:owner?.id || file.id,line,target:node.namedChildren[0].text,grammar });
    } else if (calls.has(node.type)) {
      const callee = field(node,'function') || field(node,'method') || field(node,'name') ||
        field(node,'callee') || node.namedChildren[0];
      const name = clean(callee?.text);
      const args = field(node,'arguments') || node.namedChildren.find(child => child.type.endsWith('arguments'));
      if (name && /^[\w$][\w$.:]*(?:\s*->\s*[\w$]+)?$/u.test(name)) {
        const qualifier = field(node,'object') || field(node,'receiver');
        state.evidence.push({ kind:'call', file:file.path, from:owner?.id || file.id, line,
          target:qualifier && !name.includes('.') ? clean(qualifier.text) + '.' + name : name,
          column:node.startPosition.column + 1,args:args?.text.slice(0,750),
          literal: args?.namedChildren[0]?.type === 'string' ? quoted(args.namedChildren[0].text) : undefined, grammar });
      } else if (name) {
        state.evidence.push({ kind:'dynamic',file:file.path,from:owner?.id || file.id,line,target:name,grammar });
      }
    } else if (grammar === 'html' && ['script_element','style_element','start_tag','self_closing_tag'].includes(node.type)) {
      if (node.type === 'script_element') {
        const content = node.namedChildren.find(child => child.type === 'raw_text');
        const tag = node.namedChildren.find(child => child.type === 'start_tag');
        const scriptType = htmlAttribute(tag,'type')?.toLowerCase().split(';')[0].trim();
        if (content && (!scriptType || /^(?:module|(?:text|application)\/(?:javascript|ecmascript|x-javascript))$/.test(scriptType))) {
          file.inline.push({ source:content.text, line:lineOf(content)-1+lineOffset });
        }
      }
      if (['start_tag','self_closing_tag'].includes(node.type)) {
        const tag = node.namedChildren.find(child => child.type === 'tag_name')?.text.toLowerCase();
        const relevant = tag === 'script' ? 'src' : tag === 'link' ? 'href' : null;
        if (relevant) {
          const target = htmlAttribute(node,relevant);
          if (target && target.length <= 250) state.evidence.push({ kind:'asset', file:file.path, from:file.id, line, target, grammar });
        }
      }
    }
    if (jsLike(grammar) && node.type === 'identifier' && state.references.length < 3500) {
      const container = node.parent;
      const candidate = container && !['formal_parameters','import_specifier','namespace_import','import_clause',
        'export_specifier','function_declaration','class_declaration','method_definition','type_annotation'].includes(container.type) &&
        !(container.type === 'variable_declarator' && field(container,'name')?.id === node.id) &&
        !(container.type === 'arrow_function' && field(container,'parameter')?.id === node.id) &&
        !(container.type === 'pair' && field(container,'key')?.id === node.id);
      if (candidate && field(container,'function')?.id !== node.id) {
        const write = /assignment_expression/.test(container.type) && field(container,'left')?.id === node.id;
        state.references.push({ kind:write ? 'writes' : 'reads', file:file.path, from:owner?.id || file.id,line,target:node.text });
      }
    }
    const children = node.namedChildren;
    for (let index = children.length - 1; index >= 0; index--) stack.push({ node: children[index], parent: owner });
  }
  if (stack.length || state.symbols.length >= LIMIT) file.coverage = 'partial';
}

async function parseFile(parser, file, input, state) {
  const ext = input.path.match(/\.[^./]+$/)?.[0]?.toLowerCase();
  const grammar = grammars[ext];
  if (!grammar || typeof input.source !== 'string' || input.omitted) return;
  file.language = ext === '.gs' ? 'Apps Script' : grammar;
  file.coverage = 'parsed';
  file.inline = [];
  let tree;
  try {
    parser.setLanguage(await loadGrammar(grammar));
    tree = parser.parse(input.source);
    if (!tree) { file.coverage = 'partial'; return; }
    if (tree.rootNode.hasError) file.coverage = 'partial';
    collect(tree.rootNode, grammar, file, state);
    for (const block of file.inline) {
      let inlineTree;
      try {
        parser.setLanguage(await loadGrammar('javascript'));
        inlineTree = parser.parse(block.source);
        if (inlineTree) collect(inlineTree.rootNode,'javascript',file,state,{lineOffset:block.line});
        if (!inlineTree || inlineTree.rootNode.hasError) file.coverage = 'partial';
      } finally {
        inlineTree?.delete();
      }
    }
  } catch {
    file.coverage = 'partial';
  } finally {
    tree?.delete();
    delete file.inline;
  }
}

function declarationsByName(symbols) {
  const index = new Map();
  for (const symbol of symbols.filter(kindIsCallable)) {
    if (!index.has(symbol.name)) index.set(symbol.name, []);
    index.get(symbol.name).push(symbol);
  }
  return index;
}

function jsBindings(statement) {
  if (!statement || !/^\s*import\s/.test(statement)) return [];
  const prefix = statement.split(/\sfrom\s/)[0].replace(/^\s*import\s+(?:type\s+)?/, '');
  const defaultName = prefix.match(/^([A-Za-z_$][\w$]*)\s*(?:,|$)/)?.[1];
  const namespace = prefix.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/)?.[1];
  const named = prefix.match(/\{([^}]+)\}/)?.[1]?.split(',').map(item => {
    const [original, local] = item.trim().replace(/^type\s+/, '').split(/\s+as\s+/);
    return [local || original, original];
  }).filter(([local]) => local) || [];
  if (defaultName) named.push([defaultName, 'default']);
  if (namespace) named.push([namespace, '*']);
  return named;
}

function resolve(state) {
  const byPath = new Map(state.files.map(file => [file.path,file]));
  const byId = new Map([...state.files,...state.symbols].map(node => [node.id,node]));
  const byName = declarationsByName(state.symbols);
  const dependencies = new Map();
  const bindings = new Map();
  const externals = new Map();
  const edges = [];
  let edgeLimit = false;
  const unresolved = [];
  let unresolvedCount = 0;
  const external = (kind,name) => {
    const id = externalKey(kind,name);
    if (!externals.has(id)) externals.set(id,{ id, kind, name });
    return id;
  };
  const link = (item, to, label, confidence = 'explicit') => {
    if (edges.length >= MAX_RELATIONS) {
      edgeLimit = true;
      const file = byPath.get(item.file);
      if (file) file.coverage = 'partial';
      return;
    }
    edges.push({ from:item.from, to, file:item.file, line:item.line, label, confidence });
  };
  const unknown = (item) => {
    unresolvedCount++;
    if (unresolved.length < MAX_UNRESOLVED) unresolved.push({ from:item.from, file:item.file, line:item.line, target:item.target });
  };
  const variables = new Map();
  for (const symbol of state.symbols.filter(symbol => symbol.kind === 'variable' || symbol.kind === 'declaration')) {
    if (!variables.has(symbol.name)) variables.set(symbol.name,[]);
    variables.get(symbol.name).push(symbol);
  }
  for (const item of state.references) {
    const candidates = variables.get(item.target) || [];
    const local = candidates.filter(symbol => symbol.file === item.file && symbol.parent === item.from);
    const global = candidates.filter(symbol => symbol.file === item.file && !symbol.parent);
    const matches = local.length ? local : global;
    if (matches.length === 1) link(item,matches[0].id,item.kind,'inferred');
  }
  for (const item of state.evidence.filter(item => item.kind !== 'call')) {
    if (item.kind === 'dynamic') { unknown(item); continue; }
    if (item.kind === 'sql-read') {
      const matches = (variables.get(item.target) || []).filter(symbol => symbol.kind === 'declaration');
      if (matches.length === 1) link(item,matches[0].id,'reads','inferred');
      else unknown(item);
      continue;
    }
    const targetUrl = asUrl(item.target);
    const local = pathOfImport(item.file,item.target,byPath) ||
      ((item.kind === 'asset' || item.relativeInclude) && pathOfImport(item.file,'./' + item.target,byPath));
    if (local) {
      link(item,byPath.get(local).id,item.kind);
      if (!dependencies.has(item.file)) dependencies.set(item.file,new Set());
      dependencies.get(item.file).add(local);
      const pairs = jsLike(item.grammar) ? jsBindings(item.statement) : [];
      if (pairs.length && !bindings.has(item.file)) bindings.set(item.file,new Map());
      for (const [alias,name] of pairs) bindings.get(item.file).set(alias,{ file:local,name });
    } else if (targetUrl) link(item,external('external asset',targetUrl),item.kind);
    else if (item.target.startsWith('.') || item.kind === 'asset' || item.relativeInclude) unknown(item);
    else link(item,external('package',item.target),item.kind);
  }

  for (const item of state.evidence.filter(item => item.kind === 'call')) {
    const memberParts = item.target.replace(/\s*->\s*/g,'.').split('.');
    const head = memberParts[0];
    const name = lastPart(memberParts.at(-1));
    const isMember = memberParts.length > 1;
    const owner = byId.get(item.from);
    const candidates = byName.get(name) || [];
    const importBinding = bindings.get(item.file)?.get(head);
    let allowHostHeuristics = !importBinding;
    let allowRoute = !importBinding;
    if (jsLike(item.grammar)) {
      const parents = new Set();
      let scope = owner;
      let parameterShadow = false;
      while (scope && !parents.has(scope.id)) {
        parents.add(scope.id);
        parameterShadow ||= scope.parameterNames?.includes(head) || false;
        scope = byId.get(scope.parent);
      }
      const declarations = (variables.get(head) || []).filter(symbol => symbol.file === item.file &&
        (!symbol.parent || parents.has(symbol.parent)));
      const callableShadow = (byName.get(head) || []).some(symbol => symbol.file === item.file &&
        (!symbol.parent || parents.has(symbol.parent)));
      allowHostHeuristics &&= !parameterShadow && !declarations.length && !callableShadow;
      allowRoute &&= !parameterShadow && !callableShadow && (!declarations.length || declarations.every(symbol => symbol.routeFactory));
      if (parameterShadow || (declarations.length && !(allowRoute && /^(?:app|router)\.(?:get|post|put|patch|delete|use|all)$/.test(item.target)))) {
        unknown(item);continue;
      }
      if (!isMember) {
        const local = candidates.filter(symbol => symbol.file === item.file && symbol.parent && parents.has(symbol.parent));
        if (local.length === 1) {link(item,local[0].id,'calls','inferred');continue;}
        if (local.length > 1) {unknown(item);continue;}
      }
    }
    const argsTarget = item.literal;
    const url = asUrl(argsTarget || '');
    if (allowHostHeuristics && googleServices.has(head) && isMember && (item.file.endsWith('.gs') || state.isAppsScript)) {
      link(item,external('Google service',head),'calls');
      if (head === 'UrlFetchApp' && url) link(item,external('external API',url),'requests');
      continue;
    }
    if (allowHostHeuristics && url && /^(?:fetch|axios(?:\.\w+)?|https?\.(?:get|request))$/.test(item.target)) {
      link(item,external('external API',url),'requests');
      continue;
    }
    if (allowRoute && argsTarget && /^(?:app|router)\.(?:get|post|put|patch|delete|use|all)$/.test(item.target)) {
      const id = ['route',item.file,item.line,item.column].join(':');
      externals.set(id,{id,kind:'route',name:name.toUpperCase() + ' ' + argsTarget.split('?')[0],file:item.file,line:item.line,entry:true});
      const handler = item.args.match(/,\s*([A-Za-z_$][\w$]*)\s*\)$/)?.[1];
      const possible = byName.get(handler)?.filter(symbol => symbol.file === item.file && !symbol.parent) || [];
      if (possible.length === 1) link({ ...item, from:id },possible[0].id,'route handler','inferred');
      else {
        link({ ...item, from:id },item.from,'registration site','inferred');
        unknown({ ...item, from:id,target:handler || 'inline or indirect handler' });
      }
      continue;
    }
    if (importBinding) {
      const supported = importBinding.name === '*' ? memberParts.length === 2 : !isMember;
      if (!supported) {unknown(item);continue;}
      const bindingCandidates = importBinding.name === 'default' ?
        state.symbols.filter(symbol => symbol.file === importBinding.file && !symbol.parent && symbol.defaultExport && kindIsCallable(symbol)) :
        (byName.get(importBinding.name === '*' ? name : importBinding.name) || []).filter(symbol => symbol.file === importBinding.file && !symbol.parent && symbol.exported);
      if (bindingCandidates.length === 1) { link(item,bindingCandidates[0].id,'calls','inferred'); continue; }
      unknown(item);
      continue;
    }
    if (isMember) {
      if (memberParts.length === 2 && (head === 'this' || head === 'self')) {
        const nearest = owner?.kind === 'class' ? owner : byId.get(owner?.parent);
        const matching = candidates.filter(symbol => symbol.parent && symbol.parent === nearest?.id && symbol.file === item.file);
        if (matching.length === 1) { link(item,matching[0].id,'calls','inferred'); continue; }
      }
      unknown(item);
      continue;
    }
    const sameFile = candidates.filter(symbol => symbol.file === item.file && (!symbol.parent || symbol.parent === owner?.id || symbol.parent === owner?.parent));
    const gasGlobal = (state.isAppsScript || item.file.endsWith('.gs')) ?
      candidates.filter(symbol => (symbol.file.endsWith('.gs') || (state.isAppsScript && /\.js$/i.test(symbol.file))) && !symbol.parent) : [];
    const imported = jsLike(item.grammar) ? [] :
      candidates.filter(symbol => dependencies.get(item.file)?.has(symbol.file) && !symbol.parent);
    const matches = sameFile.length ? sameFile : gasGlobal.length ? gasGlobal : imported;
    if (matches.length === 1) link(item,matches[0].id,'calls','inferred');
    else unknown(item);
  }
  return { edges, edgeLimit, unresolved, unresolvedCount, externals:[...externals.values()] };
}

export async function analyze(snapshot) {
  const state = { files:[], symbols:[], evidence:[], references:[], isAppsScript:snapshot.kind === 'apps' };
  await loadGrammar('javascript');
  const parser = new Parser();
  try {
    for (const input of snapshot.files) {
      const file = fileRecord(input);
      state.files.push(file);
      await parseFile(parser,file,input,state);
    }
  } finally {
    parser.delete();
  }
  const { edges, edgeLimit, unresolved, unresolvedCount, externals } = resolve(state);
  return { files:state.files, symbols:state.symbols, edges, unresolved, unresolvedCount, externals,
    limited:edgeLimit || state.symbols.length >= LIMIT || state.evidence.length >= MAX_RELATIONS || state.references.length >= 3500 };
}

